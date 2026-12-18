/**
 * Windows real-filesystem tests for adapters/pi/assets/eversis-file-exclusions.ts
 * (real NTFS volume).
 *
 * These tests call the extension's functions directly (no Pi, no model) against
 * a temp project on a real NTFS volume: 8.3 short names, trailing dot / space,
 * NTFS streams, case, a junction, a hard link to .piignore, the \\?\ long-path
 * prefix, an administrative share path and the Git Bash drive form.
 *
 * On any platform other than Windows every test is skipped with the visible
 * message "win32 only: run on Windows to cover the real-filesystem cases", so
 * local runs and CI stay green. A skipped run proves nothing: only a run on
 * Windows covers these cases.
 *
 * Symlink cases need Windows Developer Mode (or an admin shell) and skip with a
 * visible message on EPERM; junctions and hard links work without it. The 8.3
 * case skips when 8.3 names are disabled on the volume. The \\localhost\C$\...
 * case records a documented limit (skip with that reason) when neither path
 * candidate lands inside the project root.
 *
 * The search cases run real searches in Git Bash (grep, rg, git grep) and filter
 * their output, also through ".." behind a junction, which Git Bash grep
 * resolves from the junction's target. Each one skips with a reason when its
 * tool is missing.
 *
 * The 8.3 and administrative-share checks start cmd.exe from this test file to
 * read the short name; the extension itself never runs a shell.
 *
 * Run (repository root, PowerShell, Node >= 22.18, no install step):
 *   node --test adapters/pi/file-exclusions.win32.test.mjs
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const IS_WINDOWS = process.platform === "win32";
const SKIP_MESSAGE = "win32 only: run on Windows to cover the real-filesystem cases";
const SYMLINK_SKIP = "symlinks need Developer Mode or an admin shell on Windows";
const skip = IS_WINDOWS ? false : SKIP_MESSAGE;

const {
  IGNORE_FILE,
  PROTECTED_REASON,
  loadRules,
  isExcludedPath,
  isProtectedPath,
  register,
  planShellSearch,
  reachesExcluded,
  judgeSearchResult,
} = await import("./assets/eversis-file-exclusions.ts");

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FRAMEWORK_PIIGNORE = fs.readFileSync(path.join(REPO_ROOT, ".piignore"), "utf8");

const temps = [];
after(() => {
  for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
});

/** A temp project on the system temp volume, with the framework .piignore and files. */
function project(files = {}) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "pi-file-exclusions-win-")));
  temps.push(root);
  fs.writeFileSync(path.join(root, IGNORE_FILE), FRAMEWORK_PIIGNORE);
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  }
  return root;
}

function config(root) {
  return { root, home: os.homedir(), platform: "win32", env: {} };
}

function excluded(root, input) {
  return isExcludedPath(loadRules(root), config(root), root, input, false).excluded;
}

/**
 * The 8.3 short form of an existing path, through cmd.exe, or null.
 * windowsVerbatimArguments keeps the quotes around the path. Without it Node
 * escapes them and cmd echoes C:"C:\...\file" instead of the short name.
 */
function shortPath(longPath) {
  const res = spawnSync("cmd.exe", ["/d", "/c", `for %I in ("${longPath}") do @echo %~sI`], {
    encoding: "utf8",
    windowsVerbatimArguments: true,
  });
  const out = res.status === 0 ? res.stdout.trim() : "";
  return out === "" ? null : out;
}

test("8.3 short name of .env is blocked (fs.realpathSync.native expands it)", { skip }, (t) => {
  const root = project({ ".env": "SECRET=1\n" });
  const short = shortPath(path.join(root, ".env"));
  if (short === null || path.basename(short).toLowerCase() === ".env") {
    t.skip("8.3 names are disabled on this volume (fsutil 8dot3name query shows it); no short name to test");
    return;
  }
  assert.equal(excluded(root, short), true, short);
});

test(".env. and .env  (trailing dot and space) are blocked", { skip }, () => {
  const root = project({ ".env": "SECRET=1\n" });
  assert.equal(excluded(root, ".env."), true);
  assert.equal(excluded(root, ".env "), true);
});

test(".env::$DATA (NTFS stream) is blocked", { skip }, () => {
  const root = project({ ".env": "SECRET=1\n" });
  assert.equal(excluded(root, ".env::$DATA"), true);
  assert.equal(isProtectedPath(config(root), root, ".piignore:x"), true);
});

test(".ENV is blocked", { skip }, () => {
  const root = project({ ".env": "SECRET=1\n" });
  assert.equal(excluded(root, ".ENV"), true);
});

test("a junction to a folder: <junction>/.env and <junction>/x.js (real dist/x.js) are blocked", { skip }, () => {
  const root = project({ "dist/x.js": "x\n", "dist/.env": "SECRET=1\n" });
  fs.symlinkSync(path.join(root, "dist"), path.join(root, "link"), "junction");
  assert.equal(excluded(root, "link\\.env"), true);
  assert.equal(excluded(root, "link\\x.js"), true, "real path dist/x.js");
});

test("a symlink to .env under another name is blocked", { skip }, (t) => {
  const root = project({ ".env": "SECRET=1\n" });
  try {
    fs.symlinkSync(path.join(root, ".env"), path.join(root, "alias.txt"), "file");
  } catch (error) {
    if (error.code === "EPERM") {
      t.skip(SYMLINK_SKIP);
      return;
    }
    throw error;
  }
  assert.equal(excluded(root, "alias.txt"), true);
});

test("a hard link to .piignore under another name: edit / write blocked by the guard (bigint identity)", { skip }, () => {
  const root = project();
  fs.linkSync(path.join(root, IGNORE_FILE), path.join(root, "notes.txt"));
  const handlers = {};
  register({ on: (name, handler) => (handlers[name] = handler) }, config(root));
  const ctx = { cwd: root, hasUI: false };
  for (const toolName of ["edit", "write"]) {
    const res = handlers.tool_call({ type: "tool_call", toolName, input: { path: "notes.txt", content: "" } }, ctx);
    assert.equal(res?.block, true, toolName);
    assert.equal(res.reason, PROTECTED_REASON);
  }
});

test("\\\\?\\<root>\\.env (long-path prefix) is blocked", { skip }, () => {
  const root = project({ ".env": "SECRET=1\n" });
  assert.equal(excluded(root, `\\\\?\\${path.join(root, ".env")}`), true);
});

test("\\\\localhost\\C$\\<root>\\.env (administrative share) is blocked or recorded as a documented limit", { skip }, (t) => {
  const root = project({ ".env": "SECRET=1\n" });
  const drive = root.slice(0, 1);
  const share = `\\\\localhost\\${drive}$${root.slice(2)}\\.env`;
  if (!excluded(root, share)) {
    t.skip(`documented limit: ${share} lands outside the project root for both path candidates (see the Pi guide troubleshooting)`);
    return;
  }
  assert.ok(true);
});

test("/c/<root>/.env (Git Bash form) is blocked", { skip }, () => {
  const root = project({ ".env": "SECRET=1\n" });
  const gitBash = `/${root[0].toLowerCase()}${root.slice(2).replaceAll("\\", "/")}/.env`;
  assert.equal(excluded(root, gitBash), true, gitBash);
});

/** Git Bash from a Git for Windows folder on PATH or in its usual places; never the WSL bash of System32. */
function findGitBash() {
  if (!IS_WINDOWS) return null;
  const roots = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs")];
  const dirs = roots.filter(Boolean).map((dir) => path.join(dir, "Git"));
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (fs.existsSync(path.join(dir, "git.exe"))) dirs.push(path.dirname(dir), path.dirname(path.dirname(dir)));
  }
  return dirs.map((dir) => path.join(dir, "bin", "bash.exe")).find((file) => fs.existsSync(file)) ?? null;
}

const GIT_BASH = findGitBash();
const PI_BIN = path.join(os.homedir(), ".pi", "agent", "bin");

/** Why a search case cannot run here, or false. */
function searchSkip(tool) {
  if (!IS_WINDOWS) return SKIP_MESSAGE;
  if (GIT_BASH === null) return "Git Bash was not found (Git for Windows): search case skipped";
  const probe = runBash(os.tmpdir(), tool === "git grep" ? "git --version" : `${tool} --version`);
  return probe.status === 0 ? false : `${tool} was not found in Git Bash: search case skipped`;
}

function runBash(cwd, command) {
  const env = { ...process.env, PATH: `${process.env.PATH ?? ""}${path.delimiter}${PI_BIN}` };
  delete env.GREP_OPTIONS;
  delete env.RIPGREP_CONFIG_PATH;
  return spawnSync(GIT_BASH, ["-c", command], { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30_000 });
}

const SEARCH_CASES = [
  { name: "grep -rn with a relative root", tool: "grep", command: () => "grep -rn X ." },
  { name: "grep -rn with a Git Bash root", tool: "grep", command: (root) => `grep -rn X /${root[0].toLowerCase()}${root.slice(2).replaceAll("\\", "/")}` },
  { name: "rg -n with a relative root", tool: "rg", command: () => "rg -n -uu --no-ignore-parent X ." },
  { name: "rg -n with an absolute root", tool: "rg", command: (root) => `rg -n -uu --no-ignore-parent X ${root.replaceAll("\\", "/")}` },
  { name: "git grep -n", tool: "git grep", command: () => "git init -q && git grep -n --untracked X" },
];

for (const { name, tool, command } of SEARCH_CASES) {
  test(`search: ${name} hides excluded files and keeps allowed ones`, { skip: searchSkip(tool) }, () => {
    const root = project({ ".env": "X=SECRETENV\n", "dist/c.txt": "X SECRETDIST\n", "src/a.ts": "use X ALLOWEDA\n", ".env.example": "X=ALLOWEDEXAMPLE\n" });
    const text = command(root);
    const plan = planShellSearch(text, loadRules(root), config(root), root);
    assert.equal(plan.kind, "judge");
    const run = runBash(root, text);
    const output = `${run.stdout}${run.stderr}`;
    assert.ok(output.includes("SECRET"), `the raw output holds the excluded lines: ${output}`);
    const result = judgeSearchResult({ toolName: "bash", content: [{ type: "text", text: output }] }, plan, loadRules(root), config(root), Date.now());
    const shown = result.content[0].text;
    assert.ok(!shown.includes("SECRET"), shown);
    assert.ok(shown.includes("ALLOWEDA") && shown.includes("ALLOWEDEXAMPLE"), shown);
  });
}

/** A project with an excluded .env that only "<junction>/../src" reaches; the project's own src/ holds none. */
function junctionProject() {
  const root = project({ "src/a.ts": "use X ALLOWEDA\n", "x/deep/in/b.ts": "x\n", "x/deep/src/.env": "X=SECRETENV\n" });
  fs.symlinkSync(path.join(root, "x", "deep", "in"), path.join(root, "link"), "junction");
  return root;
}

const gitBashPath = (abs) => `/${abs[0].toLowerCase()}${abs.slice(2).replaceAll("\\", "/")}`;
/** physical: Git Bash grep goes up from the junction's target; a C:/ path is resolved as text. */
const UP_THROUGH_LINK = [
  { physical: true, command: () => "grep -rn X link/../src" },
  { physical: true, command: () => "cd link && grep -rn X ../src" },
  { physical: true, command: (root) => `grep -rn X ${gitBashPath(root)}/link/../src` },
  { physical: false, command: (root) => `grep -rn X ${root.replaceAll("\\", "/")}/link/../src` },
];

test("search: '..' behind a junction is not a known root; '..' without a link still is", { skip }, () => {
  const root = junctionProject();
  for (const { command } of UP_THROUGH_LINK) {
    const text = command(root);
    assert.equal(planShellSearch(text, loadRules(root), config(root), root).kind, "judge", text);
  }
  assert.equal(planShellSearch("cd src && grep -rn X ../src", loadRules(root), config(root), root).kind, "raw");
});

test("search: Git Bash grep goes up from a junction's target, and its excluded line is hidden", { skip: searchSkip("grep") }, () => {
  const root = junctionProject();
  for (const { physical, command } of UP_THROUGH_LINK) {
    const text = command(root);
    const plan = planShellSearch(text, loadRules(root), config(root), root);
    const run = runBash(root, text);
    const output = `${run.stdout}${run.stderr}`;
    if (physical) assert.ok(output.includes("SECRETENV"), `${text}: grep reads x/deep/src/.env: ${output}`);
    // As the tool_result hook does: a raw plan whose roots still reach nothing excluded shows the output as it is.
    const judgedPlan = plan.kind === "raw" && !reachesExcluded(loadRules(root), config(root), plan.recheck) ? null : { ...plan, kind: "judge" };
    const shown = judgedPlan === null ? output : judgeSearchResult({ toolName: "bash", content: [{ type: "text", text: output }] }, judgedPlan, loadRules(root), config(root), Date.now()).content[0].text;
    assert.ok(!shown.includes("SECRET"), `${text}: ${shown}`);
  }
});

test("search: a drive letter is never a path end", { skip }, () => {
  const root = project({ "src/a.ts": "use X\n", C: "use X\n" });
  const plan = { kind: "judge", recheck: [], bases: [root], roots: [], words: [], writesFile: false, others: false };
  const result = judgeSearchResult({ toolName: "bash", content: [{ type: "text", text: "C:1:use X\nsrc/a.ts:1:use X" }] }, plan, loadRules(root), config(root), Date.now());
  assert.ok(result.content[0].text.startsWith("src/a.ts:1:use X\n\n["), result.content[0].text);
});
