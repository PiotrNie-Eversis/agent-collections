/**
 * Tests for adapters/pi/assets/eversis-file-exclusions.ts.
 * Imports the .ts asset directly via Node's native type stripping
 * (Node >= 22.18; dev-only). No Pi, no model: a fake `pi` records the
 * pi.on handlers, and fixtures live in temp folders removed in after().
 * Windows rules run here with an injected platform "win32" (path.win32,
 * Windows-form file URLs); the real NTFS checks are in
 * file-exclusions.win32.test.mjs. The real-tool cases (grep, rg, git grep)
 * run in bash; on Windows in Git Bash, with its own grep, git and coreutils,
 * and they skip with a reason when Git for Windows is not found.
 *
 * Run: node --test 'adapters/pi/*.test.mjs'
 */

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const {
  default: eversisFileExclusions,
  MODE_ENV,
  IGNORE_FILE,
  PROTECTED_REASON,
  parseIgnore,
  matchPath,
  loadRules,
  normalizePiPath,
  projectPaths,
  isExcludedPath,
  resolvePiReadPath,
  normalizeForPlatform,
  isProtectedPath,
  fileIdentity,
  sameIdentity,
  blockReason,
  findShellRead,
  filterResult,
  register,
  READER_TOOLS,
  createMcpToolName,
  mcpToolPrefix,
  readerServers,
  classifyMcpTool,
  stringArgs,
  isPdfClassOnly,
  pdfRedirectReason,
  checkMcpCall,
  SEARCH_TOOLS,
  searchToolsToAdd,
  findSearches,
  SEARCH_WALK_LIMIT,
  reachesExcluded,
  planShellSearch,
  judgeSearchText,
  judgeSearchResult,
} = await import("./assets/eversis-file-exclusions.ts");

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FRAMEWORK_PIIGNORE = fs.readFileSync(path.join(REPO_ROOT, ".piignore"), "utf8");
const FRAMEWORK_RULES = parseIgnore(FRAMEWORK_PIIGNORE);
const SYMLINK_SKIP = "symlinks need Developer Mode or an admin shell on Windows";

const temps = [];
after(() => {
  for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix = "pi-file-exclusions-") {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  temps.push(dir);
  return dir;
}

/** A temp project with the framework .piignore (or `ignore`) and the given files. */
function project(files = {}, ignore = FRAMEWORK_PIIGNORE) {
  const root = tempDir();
  if (ignore !== null) fs.writeFileSync(path.join(root, IGNORE_FILE), ignore);
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  }
  return root;
}

function config(root, overrides = {}) {
  return { root, home: os.homedir(), platform: process.platform, env: {}, ...overrides };
}

const WIN_ROOT = "C:\\proj";
const WIN = { root: WIN_ROOT, home: "C:\\Users\\me", platform: "win32", env: {} };
const LINUX_FAKE = { root: "/proj", home: "/home/me", platform: "linux", env: {} };
const DARWIN_FAKE = { ...LINUX_FAKE, platform: "darwin" };

/** Creates a symlink, or skips the test with a visible reason on EPERM. */
function symlinkOrSkip(t, target, link, type) {
  try {
    fs.symlinkSync(target, link, type);
    return true;
  } catch (error) {
    if (error.code === "EPERM") {
      t.skip(SYMLINK_SKIP);
      return false;
    }
    throw error;
  }
}

/** Registers the extension with a fake Pi and returns the handlers and a ctx. */
function setup(root, overrides = {}) {
  const handlers = {};
  const notices = [];
  register({ on: (name, handler) => (handlers[name] = handler) }, config(root, overrides));
  const ctx = { cwd: root, hasUI: true, ui: { notify: (message, type) => notices.push({ message, type }) } };
  const call = (toolName, input) => handlers.tool_call({ type: "tool_call", toolName, input, toolCallId: "1" }, ctx);
  const result = (toolName, input, text, extra = {}) =>
    handlers.tool_result(
      { type: "tool_result", toolName, input, content: [{ type: "text", text }], isError: false, toolCallId: "1", ...extra },
      ctx,
    );
  return { handlers, notices, call, result, ctx };
}

function excluded(root, input, overrides = {}) {
  const cfg = config(root, overrides);
  return isExcludedPath(loadRules(root), cfg, root, input, false).excluded;
}

// ---------------------------------------------------------------------------

test("matcher: dir/, *, ?, **, leading /, internal /, negation, last match wins, no re-include inside an excluded folder, area patterns", () => {
  const rules = parseIgnore(
    [
      "# comment",
      "",
      "build/",
      "*.log",
      "file?.txt",
      "docs/**/*.png",
      "/root-only.txt",
      "config/local.json",
      ".env.*",
      "!.env.example",
      "keep.log",
      "!keep.log",
      "secret/",
      "!secret/open.txt",
      "apps/web/**",
      "**/node_modules/**",
    ].join("\n"),
  );
  const m = (p, dir = false) => matchPath(rules, p, dir, false).excluded;
  assert.equal(m("build", true), true);
  assert.equal(m("build", false), false, "a dir-only rule does not match a file");
  assert.equal(m("build/out/a.js"), true);
  assert.equal(m("pkg/build/a.js"), true, "unanchored dir rule at any depth");
  assert.equal(m("a.log"), true);
  assert.equal(m("deep/x/a.log"), true);
  assert.equal(m("file1.txt"), true);
  assert.equal(m("file12.txt"), false);
  assert.equal(m("docs/a.png"), true);
  assert.equal(m("docs/x/y/a.png"), true);
  assert.equal(m("other/a.png"), false);
  assert.equal(m("root-only.txt"), true);
  assert.equal(m("sub/root-only.txt"), false, "leading / anchors to the root");
  assert.equal(m("config/local.json"), true);
  assert.equal(m("x/config/local.json"), false, "internal / anchors to the root");
  assert.equal(m(".env.local"), true);
  assert.equal(m(".env.example"), false, "negation after .env.*");
  assert.equal(m("keep.log"), false, "last match wins");
  assert.equal(m("secret/open.txt"), true, "a negation cannot re-include a file inside an excluded folder");
  assert.equal(m("apps/web/src/a.ts"), true);
  assert.equal(m("apps/web", true), false, "apps/web/** matches inside, not the folder itself");
  assert.equal(m("apps/api/src/a.ts"), false);
  assert.equal(m("node_modules/x/index.js"), true);
  assert.equal(m("packages/a/node_modules/x/index.js"), true);
  const ruleOf = matchPath(rules, "deep/a.log", false, false);
  assert.equal(ruleOf.rule, "*.log");
  const area = parseIgnore("apps/api/**\n");
  assert.equal(matchPath(area, "apps/api/x.ts", false, false).excluded, true);
  assert.equal(matchPath(area, "apps/web/x.ts", false, false).excluded, false);
});

test("matcher: framework list excludes the shared classes and keeps .env.example, source and images readable", () => {
  const m = (p, dir = false) => matchPath(FRAMEWORK_RULES, p, dir, false).excluded;
  for (const p of ["package-lock.json", "dist/x.js", ".env", ".env.local", "logs/a.txt", "a.log", "a.zip", "docs/a.pdf", "x.min.js", "a.js.map", "id_rsa.pub", "certs/k.pem", ".cursor/rules/a.mdc", "node_modules/x/i.js"]) {
    assert.equal(m(p), true, p);
  }
  // Images are not in the shared list: readable (Pi's read shows them to the model).
  for (const p of [".env.example", "src/index.ts", "README.md", "package.json", "CLAUDE.md", "img.png", "docs/shot.jpg"]) {
    assert.equal(m(p), false, p);
  }
});

test("paths: @, ./, sub/.., ~/, file:// (also an anchored rule), and a symlink inside the root are blocked; a path outside the root is allowed", (t) => {
  const root = project({ ".env": "SECRET=1\n", "apps/api/x.ts": "x\n", "sub/keep.txt": "k\n" });
  fs.appendFileSync(path.join(root, IGNORE_FILE), "\napps/api/**\n");
  const home = path.dirname(root);
  const cfg = { home };
  for (const input of ["@.env", "./.env", "sub/../.env", `~/${path.basename(root)}/.env`, pathToFileURL(path.join(root, ".env")).href]) {
    assert.equal(excluded(root, input, cfg), true, input);
  }
  assert.equal(excluded(root, pathToFileURL(path.join(root, "apps/api/x.ts")).href, cfg), true, "anchored rule through file://");
  const outside = tempDir();
  fs.writeFileSync(path.join(outside, ".env"), "OUT=1\n");
  assert.equal(excluded(root, path.join(outside, ".env"), cfg), false, "outside the root (lexical and real)");
  if (!symlinkOrSkip(t, path.join(root, ".env"), path.join(root, "alias.txt"))) return;
  assert.equal(excluded(root, "alias.txt", cfg), true, "symlink inside the root to .env (real path)");
});

test("symlink out of the root: .env pointing to a file outside the root is still blocked as .env", (t) => {
  const root = project();
  const outside = tempDir();
  fs.writeFileSync(path.join(outside, "app.env"), "SECRET=1\n");
  if (!symlinkOrSkip(t, path.join(outside, "app.env"), path.join(root, ".env"))) return;
  const s = setup(root);
  const res = s.call("read", { path: ".env" });
  assert.equal(res?.block, true);
  assert.deepEqual(projectPaths(config(root), root, ".env"), [".env"], "real path is outside, lexical stays");
});

test("new nested targets resolve through the nearest existing ancestor", () => {
  const root = project({ "src/a.ts": "a\n" });
  const s = setup(root);
  assert.equal(s.call("write", { path: "logs/2026/app.log", content: "x" })?.block, true);
  assert.equal(s.call("write", { path: "dist/new/file.js", content: "x" })?.block, true);
  assert.equal(s.call("write", { path: "src/new/a.ts", content: "x" }), undefined);
  assert.ok(projectPaths(config(root), root, "dist/new/file.js").includes("dist/new/file.js"));
});

test("case folding: darwin and win32 fold rule and path; linux does not", () => {
  assert.equal(matchPath(FRAMEWORK_RULES, ".ENV", false, true).excluded, true);
  for (const cfg of [DARWIN_FAKE, WIN]) {
    for (const p of [".ENV", "Package-Lock.json", "DIST/x.js"]) {
      assert.equal(isExcludedPath(FRAMEWORK_RULES, cfg, cfg.root, p, false).excluded, true, `${cfg.platform} ${p}`);
    }
  }
  const upper = parseIgnore("PACKAGE-LOCK.JSON\n");
  assert.equal(matchPath(upper, "package-lock.json", false, true).excluded, true, "rule is folded too");
  for (const p of [".ENV", "Package-Lock.json", "DIST/x.js"]) {
    assert.equal(isExcludedPath(FRAMEWORK_RULES, LINUX_FAKE, "/proj", p, false).excluded, false, `linux ${p}`);
  }
});

test("read: lockfile, build output and .env blocked with a reason naming the rule; .env.example and source allowed", () => {
  const root = project({ ".env": "S=1\n", ".env.example": "S=\n", "package-lock.json": "{}\n", "dist/x.js": "x\n", "src/index.ts": "i\n" });
  const s = setup(root);
  const lock = s.call("read", { path: "package-lock.json" });
  assert.equal(lock.block, true);
  assert.match(lock.reason, /rule `package-lock\.json`/);
  assert.match(lock.reason, /npm ls <pkg>/);
  const dist = s.call("read", { path: "dist/x.js" });
  assert.match(dist.reason, /rule `dist\/`/);
  assert.match(dist.reason, /source file/);
  const env = s.call("read", { path: ".env" });
  assert.match(env.reason, /rule `\.env`/);
  assert.match(env.reason, /ask the person for the specific value/i);
  assert.ok(!env.reason.includes("S=1"), "no file content in a reason");
  assert.equal(s.call("read", { path: ".env.example" }), undefined);
  assert.equal(s.call("read", { path: "src/index.ts" }), undefined);
  assert.match(blockReason(".cursor/rules/a.mdc", ".cursor/"), /Cursor packaging; Pi uses \.pi\//);
});

test("Pi's Windows shell paths (win32): /c/, /mnt/c/, /cygdrive/c/ and ~\\ are blocked; linux does not rewrite them", () => {
  for (const input of ["/c/proj/.env", "/mnt/c/proj/.env", "/cygdrive/c/proj/.env"]) {
    assert.equal(normalizePiPath(input, WIN, WIN_ROOT), "C:\\proj\\.env", input);
    assert.equal(isExcludedPath(FRAMEWORK_RULES, WIN, WIN_ROOT, input, false).excluded, true, input);
  }
  const winHome = { ...WIN, root: "C:\\Users\\me\\proj" };
  assert.equal(isExcludedPath(FRAMEWORK_RULES, winHome, winHome.root, "~\\proj\\.env", false).excluded, true);
  assert.equal(normalizePiPath("/c/proj/.env", LINUX_FAKE, "/proj"), "/c/proj/.env");
  assert.equal(normalizePiPath("~\\x", LINUX_FAKE, "/proj"), "/proj/~\\x");
});

test("win32 injection uses path.win32 and Windows file URLs (fails with the default posix path)", () => {
  assert.equal(normalizePiPath("sub\\..\\.env", WIN, WIN_ROOT), "C:\\proj\\.env");
  assert.equal(normalizePiPath("file:///C:/proj/.env", WIN, WIN_ROOT), "C:\\proj\\.env");
  assert.equal(normalizePiPath("D:\\other\\.env", WIN, WIN_ROOT), "D:\\other\\.env");
  assert.equal(isExcludedPath(FRAMEWORK_RULES, WIN, WIN_ROOT, "D:\\other\\.env", false).excluded, false, "other drive is outside the root");
});

test("Windows text rules (win32): \\\\?\\, dist.\\, \\ separators, sub\\..\\, trailing dot/space, NTFS streams, case; linux does not rewrite", () => {
  const blocked = ["\\\\?\\C:\\proj\\.env", "dist.\\x.js", "dist\\x.js", "sub\\..\\.env", ".env.", ".env ", ".env::$DATA", ".ENV"];
  for (const input of blocked) {
    assert.equal(isExcludedPath(FRAMEWORK_RULES, WIN, WIN_ROOT, input, false).excluded, true, input);
  }
  assert.equal(isProtectedPath(WIN, WIN_ROOT, ".piignore:x"), true, ".piignore:x stream");
  assert.equal(normalizeForPlatform("C:\\proj\\dist.\\x.js", "win32"), "C:/proj/dist/x.js");
  assert.equal(normalizeForPlatform("C:\\proj\\.env::$DATA", "win32"), "C:/proj/.env");
  assert.equal(normalizeForPlatform("\\\\?\\C:\\proj\\.env", "win32"), "C:/proj/.env");
  assert.equal(normalizeForPlatform("/proj/.env.", "linux"), "/proj/.env.");
  assert.equal(normalizeForPlatform("/proj/.env::$DATA", "linux"), "/proj/.env::$DATA");
  assert.equal(isExcludedPath(FRAMEWORK_RULES, LINUX_FAKE, "/proj", ".env.", false).excluded, true, ".env. matches .env.* on linux, unchanged");
  assert.equal(isExcludedPath(parseIgnore(".env\n"), LINUX_FAKE, "/proj", ".env.", false).excluded, false, "linux keeps the trailing dot");
  assert.equal(isExcludedPath(parseIgnore(".env\n"), LINUX_FAKE, "/proj", ".env::$DATA", false).excluded, false, "linux keeps the stream suffix");
});

test("Pi read variants: NFD and curly-quote names are judged on the file Pi would open", () => {
  const nfd = "cafe\u0301.env";
  const root = project(
    { [nfd]: "x\n", "cafe\u0301.txt": "x\n", "it\u2019s-secret.txt": "s\n", "it\u2019s-notes.txt": "n\n", "it's-plain.txt": "p\n", "it\u2019s-plain.txt": "c\n" },
    "caf\u00e9.env\nit\u2019s-secret.txt\nit\u2019s-plain.txt\n",
  );
  assert.equal(excluded(root, "caf\u00e9.env"), true, "NFC request, NFD on disk");
  assert.equal(excluded(root, "caf\u00e9.txt"), false);
  assert.equal(path.basename(resolvePiReadPath(path.join(root, "it's-secret.txt"))), "it\u2019s-secret.txt");
  assert.equal(excluded(root, "it's-secret.txt"), true, "Pi opens the curly-quote file");
  assert.equal(excluded(root, "it's-notes.txt"), false);
  assert.equal(excluded(root, "it's-plain.txt"), false, "straight-quote file exists, so Pi opens it, not the excluded curly one");
});

test("edit/write: .env blocked; .piignore and framework extensions blocked even without .piignore and in warn mode", () => {
  const root = project({ ".env": "S=1\n" });
  const s = setup(root);
  assert.equal(s.call("edit", { path: ".env", edits: [] })?.block, true);
  assert.equal(s.call("write", { path: ".env", content: "" })?.block, true);
  const bare = project({ ".pi/extensions/eversis-file-exclusions.ts": "// x\n" }, null);
  for (const env of [{}, { [MODE_ENV]: "warn" }]) {
    const b = setup(bare, { env });
    for (const tool of ["edit", "write"]) {
      for (const p of [".piignore", ".pi/extensions/eversis-file-exclusions.ts"]) {
        const res = b.call(tool, { path: p, content: "" });
        assert.equal(res?.block, true, `${tool} ${p} ${JSON.stringify(env)}`);
        assert.equal(res.reason, PROTECTED_REASON);
      }
    }
  }
});

test("identity: dev + ino compared as bigint", () => {
  const root = project();
  const id = fileIdentity(path.join(root, IGNORE_FILE));
  assert.equal(typeof id.dev, "bigint");
  assert.equal(typeof id.ino, "bigint");
  fs.linkSync(path.join(root, IGNORE_FILE), path.join(root, "hard.txt"));
  assert.equal(sameIdentity(id, fileIdentity(path.join(root, "hard.txt"))), true);
  assert.equal(sameIdentity(id, { dev: id.dev, ino: id.ino + 1n }), false);
  assert.equal(sameIdentity(id, null), false);
});

test("guard uses the full path rule: .PIIGNORE (darwin, win32), a symlink and a hard link to .piignore", (t) => {
  const root = project();
  assert.equal(isProtectedPath(DARWIN_FAKE, DARWIN_FAKE.root, ".PIIGNORE"), true);
  assert.equal(isProtectedPath(WIN, WIN_ROOT, ".PIIGNORE"), true);
  assert.equal(isProtectedPath(WIN, WIN_ROOT, ".pi\\extensions\\EVERSIS-review.ts"), true);
  fs.linkSync(path.join(root, IGNORE_FILE), path.join(root, "hard-link.txt"));
  const s = setup(root);
  assert.equal(s.call("write", { path: "hard-link.txt", content: "" })?.block, true, "hard link (identity)");
  assert.equal(s.call("write", { path: "src/other.txt", content: "" }), undefined);
  if (!symlinkOrSkip(t, path.join(root, IGNORE_FILE), path.join(root, "alias.txt"))) return;
  assert.equal(s.call("edit", { path: "alias.txt", edits: [] })?.block, true, "symlink (real path)");
});

test("shell tokens: Git Bash /c/ path and PowerShell C:\\ path (win32) are blocked like read", () => {
  assert.equal(findShellRead("bash", "cat /c/proj/.env", FRAMEWORK_RULES, WIN, WIN_ROOT).excluded, true);
  assert.equal(findShellRead("powershell", "Get-Content C:\\proj\\.env", FRAMEWORK_RULES, WIN, WIN_ROOT).excluded, true);
  assert.equal(findShellRead("powershell", "Get-Content C:\\proj\\src\\a.ts", FRAMEWORK_RULES, WIN, WIN_ROOT).excluded, false);
});

test("results: grep / find / ls use the same path rule as read; notice kept; hidden count appended", () => {
  const root = project({ ".env": "A=1\nS=x\nB=2\n", "src/a.ts": "foo\n", "dist/x.js": "foo\n", "dist/sub/y.js": "y\n", ".env.example": "S=\n" });
  const cfg = config(root);
  const grepText = [
    ".env-1- A=1",
    ".env:2: S=x",
    ".env-3- B=2",
    "src/a.ts:1: foo",
    "dist/x.js:1: foo",
    "",
    "",
    "[100 matches limit reached. Use limit=200 for more, or refine pattern]",
  ].join("\n");
  const g = filterResult("grep", grepText, FRAMEWORK_RULES, cfg, root, { pattern: "x", context: 2 });
  assert.equal(g.hidden, 2);
  assert.equal(
    g.text,
    "src/a.ts:1: foo\n\n[100 matches limit reached. Use limit=200 for more, or refine pattern]\n\n[2 results hidden by .piignore]",
  );
  const single = filterResult("grep", "x.js:1: foo", FRAMEWORK_RULES, cfg, root, { pattern: "foo", path: "dist/x.js" });
  assert.equal(single.hidden, 1, "single-file basename mapped to input.path");
  const kept = filterResult("grep", "a.ts:1: foo", FRAMEWORK_RULES, cfg, root, { pattern: "foo", path: "src/a.ts" });
  assert.deepEqual(kept, { text: "a.ts:1: foo", hidden: 0 });

  const f = filterResult("find", "src/a.ts\ndist/x.js\n.env\n.env.example\nlogs/2026/app.log", FRAMEWORK_RULES, cfg, root, { pattern: "*" });
  assert.equal(f.hidden, 3);
  assert.equal(f.text, "src/a.ts\n.env.example\n\n[3 results hidden by .piignore]");

  const lsRoot = filterResult("ls", ".env\n.env.example\ndist/\nnode_modules/\nsrc/", FRAMEWORK_RULES, cfg, root, {});
  assert.equal(lsRoot.text, ".env.example\nsrc/\n\n[3 results hidden by .piignore]");
  const lsDist = filterResult("ls", "sub/\nx.js", FRAMEWORK_RULES, cfg, root, { path: "dist" });
  assert.equal(lsDist.hidden, 2, "ls names are joined with the requested folder (dist/x.js)");

  const s = setup(root);
  assert.equal(s.call("grep", { pattern: "S", path: ".env" })?.block, true, "explicit excluded grep path");
  assert.equal(s.call("ls", { path: "dist" })?.block, true, "explicit excluded ls path");
  assert.equal(s.call("grep", { pattern: "S", path: "src" }), undefined);
  const res = s.result("grep", { pattern: "x" }, grepText, { details: { truncation: { content: grepText.split("\n\n")[0] } } });
  assert.equal(res.content[0].text, g.text);
  assert.ok(!res.details.truncation.content.includes(".env:2:"), "details.truncation.content filtered too");
  assert.equal(s.result("grep", { pattern: "foo", path: "src" }, "a.ts:1: foo"), undefined, "nothing hidden -> unchanged");
});

test("grep lines: a file name containing ':' or '-' plus digits is split where the path exists", {
  skip: process.platform === "win32" ? "':' is not allowed in Windows file names" : false,
}, () => {
  const root = project({ "notes-1- x.txt": "n\n", "dist/a:2: b.js": "d\n" });
  const cfg = config(root);
  const text = "notes-1- x.txt:3: hello\ndist/a:2: b.js:1: hi";
  const r = filterResult("grep", text, FRAMEWORK_RULES, cfg, root, { pattern: "h" });
  assert.equal(r.text, "notes-1- x.txt:3: hello\n\n[1 results hidden by .piignore]");
});

test("bash: common reads of excluded paths blocked; source, .env.example, package managers and git allowed", () => {
  const root = project({ ".env": "S=1\n", "dist/a.js": "a\n", "package-lock.json": "{}\n", "src/a.ts": "a\n" });
  const cfg = config(root);
  const rules = loadRules(root);
  for (const cmd of ["cat .env", "cat ./.env", 'cat "dist/a.js"', "head -n 5 package-lock.json", "sed -n 1p dist/a.js", "rg foo .env", "echo hi && cat .env", "cat < .env", "grep -e foo .env", "sed 's/a/b/' dist/a.js", "sed '' .env", "sed p .env", "sed 's/x/y/' .env", "sed -f s.sed .env"]) {
    assert.equal(findShellRead("bash", cmd, rules, cfg, root).excluded, true, cmd);
  }
  for (const cmd of ["cat .env.example", "cat ./src/a.ts", "cat README.md", "npm install", "git status", "git diff package-lock.json", "rg dist src", "cat src/a.ts > out.log", "echo .env", "sed -i 's/a/b/' dist/a.js", "sed -i.bak 's/a/b/' .env", "sed -i '' 's/a/b/' .env", "sed --in-place 's/a/b/' .env", "sed -Ei 's/a/b/' .env"]) {
    assert.equal(findShellRead("bash", cmd, rules, cfg, root).excluded, false, cmd);
  }
  // -f / -e are pattern options only for pattern-first commands.
  fs.mkdirSync(path.join(root, "logs"), { recursive: true });
  for (const cmd of ["tail -f logs/app.log", "tail -F .env", "cat -e .env", "less -f .env", "sed -n -f s.sed .env", "sed -n -e 1p .env"]) {
    assert.equal(findShellRead("bash", cmd, rules, cfg, root).excluded, true, cmd);
  }
  for (const cmd of ["grep -f patterns.txt src/a.ts", "tail -f src/a.ts", "cat -e src/a.ts"]) {
    assert.equal(findShellRead("bash", cmd, rules, cfg, root).excluded, false, cmd);
  }
  const s = setup(root);
  const res = s.call("bash", { command: "cat .env" });
  assert.equal(res.block, true);
  assert.match(res.reason, /rule `\.env`/);
});

test("findShellRead never blocks npm, pnpm, yarn, bun, npx, node, git, make or tsc", () => {
  const root = project({ ".env": "S=1\n", "package-lock.json": "{}\n" });
  const rules = loadRules(root);
  for (const tool of ["npm", "pnpm", "yarn", "bun", "npx", "node", "git", "make", "tsc"]) {
    for (const shell of ["bash", "powershell"]) {
      const m = findShellRead(shell, `${tool} cat .env package-lock.json dist/x.js`, rules, config(root), root);
      assert.equal(m.excluded, false, `${shell}: ${tool}`);
    }
  }
});

test("powershell: Get-Content, gc, type, Select-String of .env blocked; npm test allowed", () => {
  const root = project({ ".env": "S=1\n" });
  const rules = loadRules(root);
  for (const cmd of ["Get-Content .env", "gc .env", "type .env", "Select-String foo .env", "Select-String -Path .env -Pattern foo", "Format-Hex .env"]) {
    assert.equal(findShellRead("powershell", cmd, rules, config(root), root).excluded, true, cmd);
  }
  // -Path / -LiteralPath values are files, before or after the pattern, any case.
  for (const cmd of ["Select-String -Path .env foo", "Select-String foo -Path .env", "select-string -path:.env foo", "Select-String -LiteralPath .env -Pattern foo", "Get-Content -Path .env"]) {
    assert.equal(findShellRead("powershell", cmd, rules, config(root), root).excluded, true, cmd);
  }
  assert.equal(findShellRead("powershell", "Select-String -Path src/a.ts .env", rules, config(root), root).excluded, false, ".env is the pattern here");
  // Parameter aliases and comma lists.
  for (const cmd of ["Get-Content -LP .env", "Get-Content -lp:.env", "Get-Content -PSPath .env", "Select-String foo -pspath:.env", "Get-Content -Path src/a.ts,.env", "Get-Content src/a.ts,.env", "Select-String foo -LiteralPath:src/a.ts,.env"]) {
    assert.equal(findShellRead("powershell", cmd, rules, config(root), root).excluded, true, cmd);
  }
  assert.equal(findShellRead("powershell", "Get-Content -Path src/a.ts,README.md", rules, config(root), root).excluded, false);
  assert.equal(findShellRead("powershell", "npm test", rules, config(root), root).excluded, false);
  const s = setup(root);
  assert.equal(s.call("powershell", { command: "Get-Content .env" })?.block, true);
});

test(`${MODE_ENV}=warn: the shell check notifies instead of blocking; file tools and guard stay on`, () => {
  const root = project({ ".env": "S=1\n" });
  const s = setup(root, { env: { [MODE_ENV]: "warn" } });
  assert.equal(s.call("bash", { command: "cat .env" }), undefined);
  assert.equal(s.notices.length, 1);
  assert.match(s.notices[0].message, /warn mode/);
  assert.equal(s.call("read", { path: ".env" })?.block, true);
  assert.equal(s.call("write", { path: ".piignore", content: "" })?.block, true);
});

test("no .piignore: only the guard; a person's own entry is honoured; an edit on disk takes effect without reload", () => {
  const bare = project({ ".env": "S=1\n" }, null);
  const b = setup(bare);
  assert.equal(b.call("read", { path: ".env" }), undefined);
  assert.equal(b.call("bash", { command: "cat .env" }), undefined);
  assert.equal(b.call("edit", { path: ".piignore", edits: [] })?.block, true);
  assert.equal(b.result("ls", {}, ".env"), undefined);

  const root = project({ "notes/private.md": "p\n", "a.txt": "a\n", "bb.txt": "b\n" }, `${FRAMEWORK_PIIGNORE}\n# person\nnotes/private.md\n`);
  const s = setup(root);
  assert.equal(s.call("read", { path: "notes/private.md" })?.block, true, "person's own entry");

  fs.writeFileSync(path.join(root, IGNORE_FILE), "a.txt\n");
  assert.equal(s.call("read", { path: "a.txt" })?.block, true);
  fs.writeFileSync(path.join(root, IGNORE_FILE), "bb.txt\n# changed\n");
  assert.equal(s.call("read", { path: "a.txt" }), undefined, "new rules without reload");
  assert.equal(s.call("read", { path: "bb.txt" })?.block, true);
});

test("default export registers session_start, tool_call and tool_result only (user_bash untouched)", () => {
  const names = [];
  eversisFileExclusions({ on: (name) => names.push(name) });
  assert.deepEqual(names.sort(), ["session_start", "tool_call", "tool_result"]);
});

// ---------------------------------------------------------------------------
// MCP file readers (pdf-reader) and the PDF redirect
// ---------------------------------------------------------------------------

const PDF = (tool) => createMcpToolName("pdf-reader", tool);

/** A project with the framework .piignore, PDFs, a .env and a temp home with no Pi config. */
function readerProject(extra = {}) {
  const root = project({ ".env": "SECRET=1\n", "docs/a.pdf": "%PDF\n", "docs/x.pdf": "%PDF\n", "dist/x.pdf": "%PDF\n", "docs/shot.png": "png\n", ...extra });
  const home = tempDir("pi-home-");
  return { root, home };
}

function writeMcp(file, servers) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ mcpServers: servers }));
}

const PDF_READER_ENTRY = { command: "npx", args: ["@sylphx/pdf-reader-mcp"], type: "stdio" };

test("mcp naming: Pi's createMcpToolName rule, the 55-character prefix and tool classification", () => {
  assert.equal(PDF("read"), "mcp__pdf_reader__read");
  assert.deepEqual([...READER_TOOLS], ["outline", "read", "search", "inspect"]);
  assert.equal(mcpToolPrefix("pdf-reader"), "mcp__pdf_reader__");
  assert.equal(mcpToolPrefix("x".repeat(80)).length, 55);
  assert.deepEqual(classifyMcpTool("mcp__pdf_reader__read", []), { server: "pdf-reader", tool: "read" });
  assert.deepEqual(classifyMcpTool("mcp__pdf_reader__convert_all", []), { server: "pdf-reader", tool: null });
  assert.deepEqual(classifyMcpTool("mcp__pdf_reader__read_1a2b3c4d", []), { server: "pdf-reader", tool: null });
  assert.equal(classifyMcpTool("mcp__pdf-reader__read", []), null, "Pi never emits the unsanitized name");
  assert.equal(classifyMcpTool("mcp__context7__query_docs", []), null);
  assert.deepEqual(classifyMcpTool("mcp__anymd__read", ["anymd"]), { server: "anymd", tool: "read" });
  assert.deepEqual(stringArgs({ source: "a.pdf", query: "q", pages: "1-2", sources: ["b.pdf", { path: "c.pdf" }], n: 3 }), ["a.pdf", "b.pdf", "c.pdf"]);
});

test("mcp read: .env as source is blocked directly and nested from codemode; the literal unsanitized name is not a reader tool", () => {
  const { root, home } = readerProject();
  const s = setup(root, { home });
  const direct = s.call(PDF("read"), { source: ".env" });
  assert.equal(direct?.block, true);
  assert.match(direct.reason, /\.env/);
  const nested = s.handlers.tool_call({ type: "tool_call", toolName: PDF("read"), input: { source: ".env" }, toolCallId: "2", parentToolCallId: "1" }, s.ctx);
  assert.equal(nested?.block, true, "nested codemode call");
  assert.equal(s.call("mcp__pdf-reader__read", { source: ".env" }), undefined, "not a name Pi produces");
  assert.equal(s.call("mcp__context7__query_docs", { libraryId: ".env" }), undefined, "other MCP tools untouched");
});

test("mcp read: docs/x.pdf allowed, dist/x.pdf blocked by the build rule, Docs/X.PDF allowed on darwin", () => {
  const { root, home } = readerProject();
  const s = setup(root, { home });
  assert.equal(s.call(PDF("read"), { source: "docs/x.pdf", pages: "1-3" }), undefined);
  assert.equal(s.call(PDF("outline"), { source: "docs/x.pdf" }), undefined);
  const dist = s.call(PDF("read"), { source: "dist/x.pdf" });
  assert.equal(dist?.block, true);
  assert.match(dist.reason, /dist/);
  const rules = parseIgnore(FRAMEWORK_PIIGNORE);
  assert.equal(checkMcpCall(PDF("read"), { source: "Docs/X.PDF" }, rules, DARWIN_FAKE, DARWIN_FAKE.root, []), undefined);
  assert.equal(isPdfClassOnly(rules, DARWIN_FAKE, DARWIN_FAKE.root, "Docs/X.PDF"), true);
  assert.equal(isPdfClassOnly(rules, LINUX_FAKE, LINUX_FAKE.root, "dist/x.pdf"), false);
  assert.equal(isPdfClassOnly(rules, LINUX_FAKE, LINUX_FAKE.root, "docs/x.txt"), false);
});

test("mcp search: sources must be given and every source checked; a folder is blocked", () => {
  const { root, home } = readerProject();
  const s = setup(root, { home });
  assert.equal(s.call(PDF("search"), { query: "x", sources: ["docs/a.pdf", ".env"] })?.block, true);
  assert.equal(s.call(PDF("search"), { query: "x", sources: ["docs/a.pdf"] }), undefined);
  assert.match(s.call(PDF("search"), { query: "x", sources: ["docs/"] })?.reason ?? "", /folder/);
  assert.match(s.call(PDF("search"), { query: "x" })?.reason ?? "", /sources/);
  assert.equal(s.call(PDF("search"), { query: "x", sources: [] })?.block, true);
  // An empty path is blocked, not skipped.
  assert.match(s.call(PDF("read"), { source: "" })?.reason ?? "", /empty path/);
  assert.match(s.call(PDF("search"), { query: "x", sources: [""] })?.reason ?? "", /empty path/);
  // Free-text fields are not paths, so an empty one is fine.
  assert.equal(s.call(PDF("read"), { source: "docs/a.pdf", node: "" }), undefined);
  assert.equal(s.call(PDF("inspect"), { operation: "cite_check", source: "docs/a.pdf", quote: "what? [1]" }), undefined);
  assert.equal(s.call(PDF("read"), { source: "docs/a.pdf", download_asr_model: "" }), undefined);
  assert.match(s.call(PDF("read"), { source: "", node: "x" })?.reason ?? "", /empty path/);
});

test("mcp inspect, URLs and glob characters: every path-like value is checked", () => {
  const { root, home } = readerProject();
  const s = setup(root, { home });
  assert.equal(s.call(PDF("inspect"), { operation: "compare", source: "docs/a.pdf", other: ".env" })?.block, true);
  assert.equal(s.call(PDF("inspect"), { operation: "compare", source: "docs/a.pdf", other: "https://example.com/b.pdf" }), undefined);
  assert.equal(s.call(PDF("read"), { source: "https://example.com/a.pdf" }), undefined);
  assert.equal(s.call(PDF("read"), { source: pathToFileURL(path.join(root, ".env")).href })?.block, true, "file:// URL");
  for (const source of ["docs/*.pdf", "docs/a?.pdf", "docs/[ab].pdf"]) {
    assert.match(s.call(PDF("read"), { source })?.reason ?? "", /glob/, source);
  }
  assert.match(s.call(PDF("search"), { query: "x", sources: ["docs/*.pdf"] })?.reason ?? "", /glob/);
});

test("mcp unknown tools: unknown and hash-suffixed reader tools are blocked", () => {
  const { root, home } = readerProject();
  const s = setup(root, { home });
  assert.match(s.call("mcp__pdf_reader__convert_all", { source: "docs/a.pdf" })?.reason ?? "", /not a known tool/);
  assert.equal(s.call("mcp__pdf_reader__read_1a2b3c4d", { source: "docs/a.pdf" })?.block, true);
});

test("mcp config: anymd in the project .pi/mcp.json and pdf-reader only in the user-level mcp.json count as readers", () => {
  const { root, home } = readerProject();
  writeMcp(path.join(root, ".pi", "mcp.json"), { anymd: { command: "npx", args: ["@sylphx/anymd"] }, context7: { command: "npx", args: ["x"] } });
  assert.deepEqual(readerServers(config(root, { home }), root), ["anymd"]);
  const s = setup(root, { home });
  assert.equal(s.call("mcp__anymd__read", { source: ".env" })?.block, true);
  assert.equal(s.call("mcp__anymd__read", { source: "docs/a.pdf" }), undefined);

  const other = readerProject();
  writeMcp(path.join(other.home, ".pi", "agent", "mcp.json"), { "pdf-reader": PDF_READER_ENTRY });
  assert.deepEqual(readerServers(config(other.root, { home: other.home }), other.root), ["pdf-reader"]);
  const agentDir = tempDir("pi-agent-");
  writeMcp(path.join(agentDir, "mcp.json"), { docs: PDF_READER_ENTRY });
  assert.deepEqual(readerServers(config(other.root, { home: other.home, env: { PI_CODING_AGENT_DIR: agentDir } }), other.root), ["docs"]);
  const sub = path.join(other.root, "pkg");
  writeMcp(path.join(sub, ".pi", "mcp.json"), { cwdreader: PDF_READER_ENTRY });
  assert.ok(readerServers(config(other.root, { home: other.home }), sub).includes("cwdreader"), "<cwd>/.pi/mcp.json");
});

test("mcp resources: reader resources are blocked, other servers untouched", () => {
  const { root, home } = readerProject();
  const s = setup(root, { home });
  assert.equal(s.call("read_mcp_resource", { server: "pdf-reader", uri: "file:///x" })?.block, true);
  assert.equal(s.call("list_mcp_resources", { server: "pdf-reader" })?.block, true);
  assert.equal(s.call("list_mcp_resource_templates", { server: "pdf-reader" })?.block, true);
  assert.equal(s.call("read_mcp_resource", { server: "context7", uri: "x" }), undefined);
  assert.equal(s.call("list_mcp_resources", { server: "context7" }), undefined);
});

test("pdf redirect: built-in read of a PDF names the reader tools; asks to enable it only when no reader is configured", () => {
  const none = readerProject();
  const s1 = setup(none.root, { home: none.home });
  const r1 = s1.call("read", { path: "docs/x.pdf" });
  assert.equal(r1?.block, true);
  assert.match(r1.reason, /pdf-reader/);
  assert.match(r1.reason, /--mcp-servers/, "asks to enable the reader");

  const user = readerProject();
  writeMcp(path.join(user.home, ".pi", "agent", "mcp.json"), { "pdf-reader": PDF_READER_ENTRY });
  const s2 = setup(user.root, { home: user.home });
  for (const tool of ["read", "grep", "ls"]) {
    const r = s2.call(tool, { path: "docs/x.pdf" });
    assert.equal(r?.block, true, tool);
    assert.ok(r.reason.includes("mcp__pdf_reader__outline"), tool);
    assert.ok(r.reason.includes("codemode") && r.reason.includes("searchTools()"), tool);
    assert.doesNotMatch(r.reason, /--mcp-servers/, "reader already configured");
  }
  const build = s2.call("read", { path: "dist/x.pdf" });
  assert.equal(build?.block, true);
  assert.doesNotMatch(build.reason, /mcp__pdf_reader__/, "build output gets the normal reason");
  assert.equal(s2.call("read", { path: "docs/shot.png" }), undefined, "images are readable");
  assert.match(pdfRedirectReason("a.pdf", ["anymd"]), /mcp__anymd__read/);
});

// ---------------------------------------------------------------------------
// Search tools on
// ---------------------------------------------------------------------------

const FRESH = { reason: "startup", hasMessages: false, settings: {}, argv: ["node", "pi"], active: ["read", "bash", "edit", "write"], hasRules: true };

test("search tools: a fresh or new session gets grep, find and ls", () => {
  assert.deepEqual([...SEARCH_TOOLS], ["grep", "find", "ls"]);
  assert.deepEqual(searchToolsToAdd(FRESH), ["grep", "find", "ls"]);
  assert.deepEqual(searchToolsToAdd({ ...FRESH, reason: "new" }), ["grep", "find", "ls"]);
  assert.deepEqual(searchToolsToAdd({ ...FRESH, active: ["mcp__x__y", ...FRESH.active, "codemode", "eversis_todo"] }), ["grep", "find", "ls"]);
});

test("search tools: bash, edit and write are never added", () => {
  for (const active of [FRESH.active, [], ["read"], ["read", "bash", "edit", "write", "codemode"]]) {
    for (const name of searchToolsToAdd({ ...FRESH, active })) assert.ok(SEARCH_TOOLS.includes(name), name);
  }
});

test("search tools: resume, fork, reload and a branch with messages are left alone", () => {
  for (const reason of ["resume", "fork", "reload", "other"]) assert.deepEqual(searchToolsToAdd({ ...FRESH, reason }), [], reason);
  assert.deepEqual(searchToolsToAdd({ ...FRESH, hasMessages: true }), []);
});

test("search tools: any defaultTools setting is a choice, and unreadable settings count as one", () => {
  for (const defaultTools of [[], ["-bash"], ["-grep"], ["read"], ["+codemode"], null]) {
    assert.deepEqual(searchToolsToAdd({ ...FRESH, settings: { defaultTools } }), [], JSON.stringify(defaultTools));
  }
  for (const settings of [undefined, null, "x"]) assert.deepEqual(searchToolsToAdd({ ...FRESH, settings }), []);
});

test("search tools: every tool option on the command line is a choice", () => {
  for (const option of ["--tools", "-t", "--exclude-tools", "-xt", "--no-tools", "-nt", "--no-builtin-tools", "-nbt", "--tools=read"]) {
    assert.deepEqual(searchToolsToAdd({ ...FRESH, argv: ["node", "pi", option, "x"] }), [], option);
  }
  assert.deepEqual(searchToolsToAdd({ ...FRESH, argv: ["node", "pi", "--model", "x", "-p", "hi"] }), ["grep", "find", "ls"]);
});

test("search tools: another active list, or no .piignore, is left alone", () => {
  for (const active of [["read", "edit", "write"], [...FRESH.active, "grep"], [...FRESH.active, "powershell"], []]) {
    assert.deepEqual(searchToolsToAdd({ ...FRESH, active }), [], active.join());
  }
  assert.deepEqual(searchToolsToAdd({ ...FRESH, hasRules: false }), []);
});

/** Registers with a fake Pi that has settings, active tools and a session branch. */
function piSetup(root, overrides = {}, pi = {}) {
  const handlers = {};
  let active = pi.active ?? ["read", "bash", "edit", "write", "mcp__x__y"];
  register(
    {
      on: (name, handler) => (handlers[name] = handler),
      getSettings: pi.getSettings ?? (() => pi.settings ?? {}),
      getActiveTools: () => active,
      setActiveTools: (names) => (active = names),
    },
    config(root, { argv: ["node", "pi"], ...overrides }),
  );
  const ctx = { cwd: pi.cwd ?? root, hasUI: false, sessionManager: { getBranch: () => pi.branch ?? [{ type: "model_change" }] } };
  let id = 0;
  return {
    handlers,
    ctx,
    start: (reason = "startup") => {
      handlers.session_start({ type: "session_start", reason }, ctx);
      return active;
    },
    call: (command, toolCallId = `c${++id}`, toolName = "bash") =>
      handlers.tool_call({ type: "tool_call", toolName, input: { command }, toolCallId }, ctx),
    result: (command, text, extra = {}, toolCallId = `c${id}`, toolName = "bash") =>
      handlers.tool_result(
        { type: "tool_result", toolName, input: { command }, content: [{ type: "text", text }], isError: false, toolCallId, ...extra },
        ctx,
      ),
  };
}

test("search tools: session_start keeps every active name, adds the three, and an error leaves the tools alone", () => {
  const root = project({ "a.txt": "a\n" });
  assert.deepEqual(piSetup(root).start(), ["read", "bash", "edit", "write", "mcp__x__y", "grep", "find", "ls"]);
  assert.equal(piSetup(root).start("resume").length, 5);
  assert.equal(piSetup(root, {}, { branch: [{ type: "message" }] }).start().length, 5);
  assert.equal(piSetup(root, {}, { settings: { defaultTools: [] } }).start().length, 5);
  assert.equal(piSetup(root, { argv: undefined }).start().length, 5, "unknown command line");
  assert.equal(piSetup(root, { argv: ["node", "pi", "-xt", "bash"] }).start().length, 5);
  assert.equal(piSetup(project({}, null)).start().length, 5, "no .piignore");
  const broken = piSetup(root, {}, { getSettings: () => { throw new Error("not bound"); } });
  assert.equal(broken.start().length, 5);
});

// ---------------------------------------------------------------------------
// Option values in searches
// ---------------------------------------------------------------------------

test("a search that leaves out an excluded folder is not a read of it", () => {
  const root = project({ ".env": "S=1\n", "dist/a.js": "a\n", "package-lock.json": "{}\n" });
  for (const cmd of [
    "grep -rn foo . --exclude-dir dist", "grep -rn foo . --exclude package-lock.json", "grep -rn foo . --include .env",
    "grep -rn --exclude-dir dist foo .", "grep -rn -A 2 -B 2 -C 2 -m 5 foo src", "rg foo -g dist", "rg foo --glob dist",
    "rg foo --iglob dist", "rg -t js foo", "rg -T js foo", "rg --type js --type-not css foo", "rg -A 1 -B 1 -C 1 -m 1 foo src",
  ]) {
    assert.equal(findShellRead("bash", cmd, loadRules(root), config(root), root).excluded, false, cmd);
  }
});

test("a file operand beside option values is still blocked", () => {
  const root = project({ ".env": "S=1\n", "dist/a.js": "a\n" });
  for (const cmd of [
    "grep foo -T .env", "grep foo .env --exclude-dir dist", "grep --exclude-dir dist foo .env", "rg foo -g dist .env",
    "rg -t js foo .env", "grep -A 3 foo .env", "grep foo -- --exclude .env", "rg foo -- -g .env",
  ]) {
    assert.equal(findShellRead("bash", cmd, loadRules(root), config(root), root).excluded, true, cmd);
  }
});

// ---------------------------------------------------------------------------
// Recognised searches
// ---------------------------------------------------------------------------

/** The only search of a command. */
function one(command, env = {}) {
  const { searches } = findSearches(command, env);
  assert.equal(searches.length, 1, `${command}: ${JSON.stringify(searches)}`);
  return searches[0];
}

const PLAIN_LINES = [
  "grep -rn X .", "grep -rnI X .", "grep -r X", "grep -Rn X . --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.pi",
  "grep -rn X . --exclude-dir dist", "grep -rnC 3 X .", "grep -rn -e X -- .", "LC_ALL=C grep -rn X .", "rg X", "rg -uu --hidden X .",
  "rg -Tjs X", "rg -M 200 X", "rg X -g '*.ts'", "git grep -n X", "git --no-pager grep X -- src", "grep -rn X . 2>&1 | head -50",
  "grep -rn X . 2>/dev/null", "(grep -rn X .)", "/usr/bin/grep -rn X .", "npm test && grep -rn X .",
];
const GENEROUS = [
  "grep X -rn .", "grep --recurs X .", "grep --dereference-rec X .", "grep -d recurse X .", "grep --directories=recurse X .",
  "grep --directories recurse X .", "! grep -rn X .", "\\grep -rn X .", "'grep' -rn X .", "rgrep X .", "echo x | rg -n X .", "rg --files", "echo x | rg --files",
];
/** Not plain: [command, environment]. */
const NOT_PLAIN = [
  "grep -rn X . | grep T p.txt", "grep -rn X . | grep T p.txt | wc -l", "grep -rn X . | ./wc -l", "grep -rn X . | ./head", "rg --json X", "rg --pre cat X", "rg --hostname-bin x X", "rg -q -f p.txt .", "rg -f p.txt . | wc -l", "rg --ignore-file i -q X",
  "grep -rqE -f p.txt .", "git grep -q -f p.txt", "grep -rn --foo X .", "git grep -l -Ocat X", "git grep --cached X", "git grep X main2 --",
  "git -C dir grep X", "git -c a=b grep X", "GIT_DIR=x git grep X", "A=b grep -rn X .", "timeout 30 grep -rn X .", "env -C dir grep -rn X .",
  "sudo -u bob grep -rn X .", "nice -n 10 rg X", "grep -rn X . > o.txt", "grep -rn X . > >(cat)", "grep -rn X . > /dev/stderr",
  "grep -rn X . | tee /dev/stderr | wc -l", "grep -rn X . | sort -c | wc -l", "grep -rn X . | sort -u | wc -l",
  "grep -rn X . | head -n 5 f.txt | wc -l", "grep -rn X $DIR", "grep -rn X . | awk '{print $2}'", "grep -rn X . | cut -c1-200",
  "grep -rn X . | sed -n '1,40p'", ["rg X", { RIPGREP_CONFIG_PATH: "c" }], ["grep -r X", { GREP_OPTIONS: "-h" }], ["grep -rn X .", { BASH_ENV: "e" }],
  ["rg X", { BASH_ENV: "e" }], "export RIPGREP_CONFIG_PATH=c; rg X . | wc -l", "PATH=./b; grep -rq X .", "wc() { cat; }; grep -rn X . | wc -l",
  "function wc { cat; }; grep -rn X . | wc -l", "alias wc=cat; grep -rn X . | wc -l", "hash -p /bin/cat wc; grep -rhn X . | wc -l",
  "enable -n test; grep -rq X .",
  // Further forms whose meaning is not known from the text.
  ["grep -rn X src --include dist", { POSIXLY_CORRECT: "1" }], "POSIXLY_CORRECT=1 grep -rn X src --include dist", "./grep -rn X .",
  "grep -rn {X,dist} src", "grep -rn * src", "rg X -g *.ts", "(grep -rn X .) | cat", "{ grep -rn X .; } > o.txt", "grep -rn X . | (cat)",
  "grep -rn X . | while read f; do cat $f; done", "for d in a; do grep -rn X .; done | wc -l", ". ./x.sh; grep -rn X . | wc -l",
  "source x; grep -rn X . | wc -l", "eval \"$F\"; grep -rn X . | wc -l", "builtin alias wc=cat; grep -rn X . | wc -l",
  "grep -rn X . | grep -f p.txt | wc -l", "grep -rn X . | grep -c y", "grep -rn X . | wc -l f.txt", "grep -rn X /dev/stdin", "grep -rn X . <<< x",
];

test("searches: recognised, plain, prints lines", () => {
  for (const command of PLAIN_LINES) {
    const search = one(command);
    assert.equal(search.plain, true, command);
    assert.equal(search.prints, "lines", command);
  }
  assert.deepEqual(one("grep -rn X . --exclude-dir dist").roots, ["."]);
  assert.deepEqual(one("grep -rn -e X -- a b").roots, ["a", "b"]);
  assert.deepEqual(one("rg X").roots, []);
  assert.equal(one("git grep -n X").tool, "git-grep");
  assert.equal(one("rg X").tool, "rg");
  assert.equal(one("grep -r X").tool, "grep");
});

test("searches: recognition is generous", () => {
  for (const command of GENEROUS) one(command);
  one("grep X .", { GREP_OPTIONS: "--color=auto -r" });
  one("GREP_OPTIONS=-r grep X .");
  one("GREP -rn X .");
});

test("searches: recognised and not plain", () => {
  for (const entry of NOT_PLAIN) {
    const [command, env] = Array.isArray(entry) ? entry : [entry, {}];
    assert.equal(one(command, env).plain, false, command);
  }
});

test("searches: an option missing from the table keeps the search recognised and makes it not plain", () => {
  for (const command of ["grep -r --foo X", "grep -rJ X", "rg --foo X", "rg -8 X", "git grep --foo X", "git grep -J X", "rg --count=3 X"]) {
    assert.equal(one(command).plain, false, command);
  }
});

test("searches: recognised inside other constructs", () => {
  for (const command of [
    "OUT=$(grep -rn X .)", 'echo "$(rg X)"', "echo `rg X`", "diff <(grep -r X a) b", "for d in a b; do grep -rn X $d; done",
    "if grep -rq X .; then echo yes; fi", 'echo "${A:-$(rg X)}"', "cat <<EOF\n$(rg X)\nEOF", "echo $((1<<2))\ngrep -rn X .", "((a<<2))\ngrep -rn X .",
    'echo "$(case x in (a) rg X;; esac)"', 'echo "$(case x in a) rg X;; esac)"', "echo a # c\ngrep -rn X .", "cat <<EOF\nno end\ngrep -rn X .",
    "echo \"`echo \\`rg X\\``\"", "tee >(rg X) < a", "coproc grep -rn X .", "f() { grep -rn X .; }", "gr\\\nep -rn X .",
  ]) {
    one(command);
  }
  assert.throws(() => findSearches("echo 'a", {}), /end/);
  assert.throws(() => findSearches("echo $(a", {}), /end/);
});

test("searches: prints nothing or a count", () => {
  for (const command of ["grep -rq X .", "rg -q X", "git grep -q X", "grep -rn X . >/dev/null", "grep -rn X . > /dev/null 2>&1"]) {
    assert.deepEqual([one(command).plain, one(command).prints], [true, "nothing"], command);
  }
  for (const command of ["rg -rq X .", "grep -req X ."]) assert.equal(one(command).prints, "lines", command);
  assert.equal(one("git grep -q -Ocat X").plain, false);
  for (const command of ["grep -rn X . | wc -l", "COUNT=$(grep -rn TODO . 2>/dev/null | grep -v test | wc -l)", "git grep X | wc -l"]) {
    assert.deepEqual([one(command).plain, one(command).prints], [true, "count"], command);
  }
  for (const command of ["grep -rl X .", "rg -l foo", "grep -rc X ."]) assert.deepEqual([one(command).plain, one(command).prints], [true, "lines"], command);
});

test("searches: rg and git grep messages can quote ignore and attributes files, unless they are hidden or not read", () => {
  for (const command of ["rg -q X", "rg X | wc -l", "git grep -q X", "git grep X | wc -l", "rg -q X 2>/dev/null 2>&1", "rg -q X 2>&1 >/dev/null"]) {
    assert.equal(one(command).silent, false, command);
  }
  for (const command of [
    "grep -rq X .", "rg -q X 2>/dev/null", "rg X 2>/dev/null | wc -l", "rg X 2>&1 | wc -l", "rg X |& wc -l", "git grep -q X 2>/dev/null",
    "rg -q X >/dev/null 2>&1", "rg -uu -q X", "rg --no-ignore X | wc -l",
  ]) {
    assert.equal(one(command).silent, true, command);
  }
});

test("searches: no search", () => {
  for (const command of [
    "npm test", "npx tsc --noEmit", "npm test 2>&1 | grep -i fail", "docker logs app | rg error", "docker logs app | rg -M 200 error",
    "git status", "git diff", "git log -p", "git log --grep=X", "git commit -m grep", "grep X src/a.ts", "brew install ripgrep",
    'echo "grep -rn X ."', "echo a # grep -rn X .", "# rg X", "cat <<EOF\nrg X\nEOF", "cat <<'EOF'\n$(rg X)\nEOF", "cat <<-EOF\n\trg X\n\tEOF",
    "npm test | rg fail", "cargo test", "npm run 'rg'",
  ]) {
    assert.deepEqual(findSearches(command, {}).searches, [], command);
  }
});

test("searches: the folder is known only behind a leading literal cd", () => {
  for (const command of ["cd src && grep -rn X .", "cd src; grep -rn X .", "cd src\ngrep -rn X ."]) {
    assert.deepEqual(findSearches(command, {}).cd, ["src"], command);
  }
  for (const command of [
    "(cd src && ls); grep -rn X .", "cd src & grep -rn X .", "cd src | grep -rn X .", "cd src || grep -rn X .", "cd $X; grep -rn X .",
    "cd - && grep -rn X .", "cd -P src && grep -rn X .", "pushd src; grep -rn X .", "popd; grep -rn X .", "grep -rn X .; cd src",
    "ls; cd src; grep -rn X .", "cd a; cd b; grep -rn X .", ". ./x.sh; grep -rn X .", "source x; grep -rn X .", "eval 'cd x'; grep -rn X .",
    "builtin cd x; grep -rn X .", "command cd x; grep -rn X .", "export A=b; grep -rn X .", "alias a=b; grep -rn X .", "f() { cd x; }; f; grep -rn X .",
    "time cd src; grep -rn X .", "\\cd src; grep -rn X .", "$C src; grep -rn X .", "cd src && ls & grep -rn X .", "cd 'src' && grep -rn X .",
    "CDPATH=/x; cd src; grep -rn X .", "cd; grep -rn X .", "{ cd src; }; grep -rn X .", "if cd src; then grep -rn X .; fi",
  ]) {
    assert.equal(findSearches(command, {}).cd, null, command);
  }
  assert.equal(findSearches("cd src && grep -rn X .", { CDPATH: "/x" }).cd, null);
  for (const command of ["echo a; grep -rn X .", "printf a; grep -rn X .", "true; grep -rn X .", "test -f a; grep -rn X .", "pwd; grep -rn X .", "npm test; grep -rn X ."]) {
    assert.deepEqual(findSearches(command, {}).cd, [], command);
  }
  assert.deepEqual(findSearches("cd a; cd b; cd $C; grep -rn X .", {}).cds, ["a", "b"]);
});

test("searches: other commands in the call", () => {
  for (const command of [
    "npm test; grep -rn x .", "npm test && grep -rn x .", "grep -rn x . ; npm test", "npx eslint $(rg -l foo)", "rg -l foo | xargs prettier --write",
    "npm test | rg -n x .", "sed -n 1,20p a.ts; grep -rn x .", "sudo apt install rg", "timeout 60 npm test -- grep",
  ]) {
    assert.equal(findSearches(command, {}).others, true, command);
  }
  for (const command of [
    "grep -rn x .", "cd src && grep -rn x . 2>&1 | head", "echo a; grep -rn x . | sort | uniq -c", "timeout 30 grep -rn x .", "COUNT=$(grep -rn x . | wc -l)",
    "if grep -rq x .; then echo yes; fi",
  ]) {
    assert.equal(findSearches(command, {}).others, false, command);
  }
});

test("searches: commands that write a file", () => {
  for (const command of [
    "grep -rn x . > o.txt", "grep -rn x . >> o.txt", "grep -rn x . &> o.txt", "grep -rn x . | tee o.txt", "grep -rn x . | sort -o o.txt",
    "dd if=a of=b; grep -rn x .", "cp a b; grep -rn x .", "mv a b && grep -rn x .", "ln a b; grep -rn x .", "grep -rn x . >| o.txt",
  ]) {
    assert.equal(findSearches(command, {}).writesFile, true, command);
  }
  for (const command of ["grep -rn x . 2>&1 | head", "grep -rn x . >/dev/null 2>&1", "grep -rn x . &>/dev/null", "npm test; grep -rn x . 2>/dev/null"]) {
    assert.equal(findSearches(command, {}).writesFile, false, command);
  }
});

// ---------------------------------------------------------------------------
// Reach and the plan
// ---------------------------------------------------------------------------

const SEARCH_FILES = {
  ".env": "T=x\n", ".env.example": "T=e\n", "dist/c.txt": "T canary\nb\n", "src/a.ts": "use T\nsecond line\nsee dist/x.js\n", "src/sub/b.ts": "T b\n",
};
const kindOf = (root, command, extra = {}) =>
  planShellSearch(command, loadRules(root), config(root, extra.config), extra.cwd ?? root, extra.prefix).kind;

test("plan: plain searches in a folder without excluded files are raw, others are judged", () => {
  const root = project(SEARCH_FILES);
  for (const command of ["grep -rn T src", "rg T src", "grep -rhn T src", "cd src && grep -rn T .", "cd src; rg T", "grep -rn T src/a.ts", "rg T src | wc -l", "grep -rn T ./src/sub/../sub"]) {
    assert.equal(kindOf(root, command), "raw", command);
  }
  for (const command of ["grep -rn T src | cut -c1-9", "grep -rn T src | sort", "timeout 30 grep -rn T src", "grep -rn T $DIR", "rg --json T src", "grep -rn T \"src\""]) {
    assert.equal(kindOf(root, command), "judge", command);
  }
});

test("plan: a search that reaches .env is judged", () => {
  const root = project(SEARCH_FILES);
  for (const command of ["grep -rn T .", "grep -rn T", "rg T", "cd src && grep -rn T ..", "grep -rn T src .", "grep -rn T .."]) {
    assert.equal(kindOf(root, command), "judge", command);
  }
});

test("plan: nothing and count are raw, names are judged", () => {
  const root = project(SEARCH_FILES);
  for (const command of [
    "grep -rq T .", "grep -rn T . | wc -l", "COUNT=$(grep -rn T . 2>/dev/null | grep -v test | wc -l)", "if grep -rq T .; then npm run build; fi",
    "rg -q T 2>/dev/null", "git grep -q T 2>/dev/null", "git grep T 2>/dev/null | wc -l",
  ]) {
    assert.equal(kindOf(root, command), "raw", command);
  }
  for (const command of [
    "grep -rl T . | xargs cat", "git grep -l T | xargs perl -ne print", "npx eslint $(rg -l foo)", "grep -rl T .", "rg -q T", "git grep T | wc -l", "rg T | wc -l",
  ]) {
    assert.equal(kindOf(root, command), "judge", command);
  }
});

test("plan: git grep that prints lines is judged, also in a clean folder", () => {
  const root = project({ "src/a.ts": "T\n" });
  for (const command of ["git grep -n T", "git grep -n T -- src", "cd src && git grep T", "git grep -l T"]) assert.equal(kindOf(root, command), "judge", command);
});

test("plan: revisions, the index, pagers, programs behind a list, sort checks and unknown folders are judged", () => {
  const root = project({ ...SEARCH_FILES, main2: "x\n" });
  for (const command of [
    "git grep -n T main2 --", "git grep --cached -n T", "git grep -l -Ocat T", "git grep -l T | xargs perl -ne print", "grep -rh . src | sort -c | wc -l",
    "grep -rhn . . | sort -c | wc -l", "(cd src && ls); grep -rn T .", "cd src & grep -rn T .", "GIT_DIR=x git grep -q T", "rg -q --pre cat T",
  ]) {
    assert.equal(kindOf(root, command), "judge", command);
  }
});

test("plan: one judged search makes the command judged; a shellCommandPrefix too", () => {
  const root = project(SEARCH_FILES);
  assert.equal(kindOf(root, "grep -rn T src; grep -rn T ."), "judge");
  assert.equal(kindOf(root, "grep -rn T src; grep -rn T src/sub"), "raw");
  for (const command of ["grep -rn T src", "grep -rq T .", "grep -rn T . | wc -l"]) assert.equal(kindOf(root, command, { prefix: "cd dist" }), "judge", command);
});

test("plan: roots that are not plain literals, or missing, are judged", () => {
  const root = project(SEARCH_FILES);
  for (const r of ["./{dist,src}", "~", "~/proj", "$'a'", "src/*", "nope", "'src'", "//src", "/dev/fd/0", "src/[a]"]) {
    assert.equal(kindOf(root, `grep -rn T ${r}`), "judge", r);
  }
  for (const name of ["~", "{src,dist}", "[s]rc"]) {
    fs.mkdirSync(path.join(root, name));
    assert.equal(kindOf(root, `grep -rn T ${name}`), "judge", `a folder that is really named ${name}`);
  }
});

test("plan: ggrep, busybox and eval searches are recognised", () => {
  const root = project(SEARCH_FILES);
  assert.equal(kindOf(root, "ggrep -rn T src"), "raw");
  for (const command of [
    "ggrep -rn T .", "busybox grep -rn T .", "busybox grep -rn T src", "eval grep -rn T .", "eval 'grep -rn T .'", 'eval "rg T"', "eval git grep -n T",
    "eval grep -rn T src",
  ]) {
    assert.equal(kindOf(root, command), "judge", command);
  }
  for (const command of ["eval echo hi", "busybox ls"]) assert.equal(kindOf(root, command), "none", command);
});

test("plan: an unknown folder is judged, also when the start folder is clean", () => {
  const root = project(SEARCH_FILES);
  assert.equal(planShellSearch("grep -rn T .", loadRules(root), config(root), path.join(root, "src")).kind, "raw");
  assert.equal(planShellSearch("pushd ..; grep -rn T .", loadRules(root), config(root), path.join(root, "src")).kind, "judge");
});

test("plan: a cd target that is a file or a device folder is judged", { skip: process.platform === "win32" ? "POSIX paths" : false }, () => {
  const root = project({ "src/run.sh": "T\n" });
  fs.chmodSync(path.join(root, "src", "run.sh"), 0o755);
  assert.equal(kindOf(root, "cd src/run.sh; rg T"), "judge");
  assert.equal(kindOf(root, "cd /dev; rg T"), "judge");
});

test("plan: a parent of a clean project is judged", () => {
  const root = path.join(tempDir(), "app");
  fs.mkdirSync(path.join(root, "src"), { recursive: true });
  fs.writeFileSync(path.join(root, IGNORE_FILE), FRAMEWORK_PIIGNORE);
  fs.writeFileSync(path.join(root, "src", "a.ts"), "T\n");
  assert.equal(kindOf(root, "grep -rn T ."), "raw");
  assert.equal(kindOf(root, "grep -rn T .."), "judge");
});

test("plan: cd to an unknown or missing folder is judged", () => {
  const root = project(SEARCH_FILES);
  for (const command of ["cd $X && grep -rn T .", "cd nope; grep -rn T .", "cd nope; grep -rn T src"]) assert.equal(kindOf(root, command), "judge", command);
});

test("plan: a link outside the project that points into it is judged by its real path", (t) => {
  const root = project(SEARCH_FILES);
  const outside = tempDir();
  if (!symlinkOrSkip(t, path.join(root, "dist"), path.join(outside, "in"), "dir")) return;
  assert.equal(kindOf(root, `grep -rn T ${outside}/in`), "judge");
  assert.equal(kindOf(root, `grep -Rn T ${outside}`), "judge", "a link below a folder outside");
});

test("plan: a linked folder that leaves the project is walked by its name in the project", (t) => {
  const root = project({ "src/a.ts": "T\n" }, "*.secret\n");
  const outside = tempDir();
  fs.mkdirSync(path.join(outside, "pkg"));
  fs.writeFileSync(path.join(outside, "pkg", "a.secret"), "T\n");
  assert.equal(kindOf(root, "rg -L T src"), "raw");
  if (!symlinkOrSkip(t, path.join(outside, "pkg"), path.join(root, "src", "ext"), "dir")) return;
  assert.equal(kindOf(root, "rg -L T src"), "judge");
  assert.equal(kindOf(root, "grep -rn T src/ext/"), "judge");
  assert.equal(reachesExcluded(loadRules(root), config(root), [path.join(root, "src", "ext")]), true);
});

test("plan: '..' behind a link is not a known root", (t) => {
  const root = project({ "src/a.ts": "T\n", "x/deep/in/b.ts": "T\n", "x/deep/dist/c.txt": "T\n" });
  if (!symlinkOrSkip(t, path.join(root, "x", "deep", "in"), path.join(root, "link"), "dir")) return;
  fs.mkdirSync(path.join(root, "distx"));
  assert.equal(kindOf(root, "cd link && grep -rn T ../dist"), "judge");
  assert.equal(kindOf(root, "grep -rn T link/../src"), "judge");
});

test("reach: a parent reaches, a folder outside by both paths does not, a missing root does", () => {
  const root = project(SEARCH_FILES);
  const reach = (r) => reachesExcluded(loadRules(root), config(root), [r]);
  assert.equal(reach(path.dirname(root)), true);
  const outside = tempDir();
  fs.writeFileSync(path.join(outside, ".env"), "T\n");
  assert.equal(reach(outside), false);
  assert.equal(reach(path.join(root, "nope")), true);
  assert.equal(reach(path.join(root, "src")), false);
  assert.equal(reach(path.join(root, "dist")), true);
  assert.equal(reach(path.join(root, "dist", "c.txt")), true);
});

test("reach: the same real folder behind two links, with a rule for the second name", (t) => {
  const root = project({ "real/a.ts": "T\n", "s/k.ts": "k\n" }, "/s/two/a.ts\n");
  if (!symlinkOrSkip(t, path.join(root, "real"), path.join(root, "s", "one"), "dir")) return;
  assert.equal(reachesExcluded(loadRules(root), config(root), [path.join(root, "s")]), false);
  fs.symlinkSync(path.join(root, "real"), path.join(root, "s", "two"), "dir");
  assert.equal(reachesExcluded(loadRules(root), config(root), [path.join(root, "s")]), true);
});

test("reach: a file link to .env; link loops end", (t) => {
  const root = project({ ".env": "T\n", "src/a.ts": "a\n", "loop/a.ts": "a\n", "two/a.ts": "a\n" });
  const reach = (r) => reachesExcluded(loadRules(root), config(root), [path.join(root, r)]);
  if (!symlinkOrSkip(t, path.join(root, ".env"), path.join(root, "src", "alias.txt"))) return;
  assert.equal(reach("src"), true);
  fs.symlinkSync(path.join(root, "loop"), path.join(root, "loop", "self"), "dir");
  assert.equal(reach("loop"), false, "a link to its own parent");
  fs.symlinkSync(path.join(root, "two", "y"), path.join(root, "two", "x"));
  fs.symlinkSync(path.join(root, "two", "x"), path.join(root, "two", "y"));
  assert.equal(reach("two"), false, "two links to each other");
});

test("reach: the entry limit counts as reaching", () => {
  const root = project({ "src/a.ts": "a\n", "src/b.ts": "b\n", "src/c.ts": "c\n" });
  assert.equal(SEARCH_WALK_LIMIT, 20000);
  assert.equal(reachesExcluded(loadRules(root), config(root), [path.join(root, "src")], 2), true);
  assert.equal(reachesExcluded(loadRules(root), config(root), [path.join(root, "src")], 3), false);
});

test("reach: an unreadable folder counts as reaching", { skip: process.platform === "win32" || process.getuid?.() === 0 ? "needs a user who cannot read mode 000" : false }, () => {
  const root = project({ "src/a.ts": "a\n", "src/locked/b.ts": "b\n" });
  fs.chmodSync(path.join(root, "src", "locked"), 0o000);
  try {
    assert.equal(reachesExcluded(loadRules(root), config(root), [path.join(root, "src")]), true);
  } finally {
    fs.chmodSync(path.join(root, "src", "locked"), 0o755);
  }
});

test("reach: an anchored rule, from the root and from another folder", () => {
  const root = project({ "apps/web/a.ts": "a\n", "apps/api/a.ts": "a\n", "apps/api/.git/x.key": "k\n" }, "apps/web/**\n*.key\n");
  const reach = (r) => reachesExcluded(loadRules(root), config(root), [path.join(root, r)]);
  assert.equal(reach("."), true);
  assert.equal(reach("apps/api"), false, ".git is skipped");
});

test("plan: a forced error gives none without a search word and hide-all with one; no .piignore gives none", () => {
  const root = project(SEARCH_FILES);
  const broken = { root, home: "/", platform: process.platform, get env() { throw new Error("broken"); } };
  assert.equal(planShellSearch("npm test", loadRules(root), broken, root).kind, "none");
  assert.equal(planShellSearch("cargo test", loadRules(root), broken, root).kind, "none");
  for (const command of ["grep -rn X .", "egrep -r x", "fgrep x", "rg x", "rgrep x"]) {
    assert.equal(planShellSearch(command, loadRules(root), broken, root).kind, "hide-all", command);
  }
  assert.equal(kindOf(root, "grep -rn X . 'open"), "hide-all");
  const bare = project(SEARCH_FILES, null);
  assert.equal(kindOf(bare, "grep -rn T ."), "none");
  assert.equal(kindOf(root, "npm test"), "none");
});

// ---------------------------------------------------------------------------
// Judging a result
// ---------------------------------------------------------------------------

const NOT_ROOT = process.platform !== "win32" && process.getuid?.() !== 0;
const ROOT_SKIP = NOT_ROOT ? false : "every file is readable for this user (root or Windows)";

const JUDGE_FILES = {
  ".env": "T=x\n", ".env.example": "T=e\n", "dist/c.txt": "T\nb\n", "dist/x.js": "x\n", "dist/src/f45.ts": `${"a\n".repeat(66)}X CANARY 66\n`,
  "src/a.ts": "use T\nsecond\nsee dist/x.js\n5:use T\n\tindented T\n", "src/my-file.ts": "1\n2\nx\n", "src/f45.ts": `${"a\n".repeat(66)}X ok\n`,
  "src/crlf.ts": "one\r\ntwo T\r\n", "src/time.ts": "noon\n12:30:T noon\n", "README.md": "a\nb\n grep: foo\n", main2: "x\n",
  "build-utils/a.ts": "x T\n", "logs-viewer/a.ts": "x\n", "build/o.js": "o\n", "logs/l.txt": "l\n", "src/a b.ts": "T in a spaced name\n",
};

function planOf(root, command, cwd = root) {
  const plan = planShellSearch(command, loadRules(root), config(root), cwd);
  assert.notEqual(plan.kind, "none");
  return { ...plan, kind: "judge" };
}

/** The verdict of one printed line: "kept", "excluded" or "unproven". */
function verdict(root, line, command = "grep -rn T .", startedAt = Date.now() + 60_000) {
  const result = judgeSearchText(line, planOf(root, command), loadRules(root), config(root), startedAt);
  if (result.excluded + result.unproven === 0) return "kept";
  assert.ok(!result.text.includes(line), `hidden line still shown: ${line}`);
  return result.excluded > 0 ? "excluded" : "unproven";
}

test("judge: lines of excluded files are hidden and counted as excluded", (t) => {
  const root = project(JUDGE_FILES);
  for (const line of [
    "./.env:1:T=x", ".env:T=x", "dist/c.txt:T", "dist/c.txt-2-b", "dist/c.txt:1:1:T", "\x1b[35m\x1b[Kdist/c.txt\x1b[m\x1b[K:T",
    `${root}/dist/c.txt:1:T`, "Binary file dist/c.txt matches", "grep: ./dist/x.js: Permission denied", "dist/c.txt", "dist/c.txt:1",
  ]) {
    assert.equal(verdict(root, line), "excluded", line);
  }
  if (process.platform !== "win32") {
    fs.writeFileSync(path.join(root, "a"), "hello\n");
    fs.writeFileSync(path.join(root, "a:1.log"), "T\n");
    assert.equal(verdict(root, "a:1.log:1:T"), "excluded");
  }
  if (!symlinkOrSkip(t, path.join(root, ".env"), path.join(root, "src", "alias.txt"))) return;
  assert.equal(verdict(root, "src/alias.txt:1:T=x"), "excluded");
});

test("judge: lines that cannot be matched to an allowed file are hidden", () => {
  const root = project(JUDGE_FILES);
  for (const line of [
    "T=x", "6:X line 106", "2:.env:T", ".#.env:T", ".env=AAA=1", "src/f45.ts:67:X CANARY 66", "main2:.env:1:T=x", "src/a.ts:./.env:1:T=x",
    "src/a.ts:1:48213377:", "48213377", "rg: ./dist/z1: ./dist/src/f87.ts:1:X CANARY", "rg: CANARY T", "grep: CANARY: Permission denied",
    "rg: ./dist/z1./dist/f87.ts:1:X sec: Permission denied (os error 13)", "rg: regex parse error:", "label", "src/a.ts:48213",
    "src/gone.ts:1:T", '"src/\\305\\274.ts":1:T', "./src/grep: ./dist/q: Permission denied", "src/a.ts:use T and more", "src/a.ts:0048:", "src/a.ts:9:use T",
    "SECRET/../src/a.ts", "SECRET./../src/a.ts:1:use T", "src/a.ts:1:99:use T", "rg: a: IO error for operation on b: No such file or directory (os error 2)",
    "rg: CANARY: IO error for operation on src/a.ts: No such file or directory (os error 2)",
    "Command exited with code 1", "[1 lines hidden by .piignore]", "src", "src/", "src/a.ts:1:T\x00", "Binary file nope matches",
  ]) {
    assert.equal(verdict(root, `${line}\nsrc/a.ts:1:use T`), "unproven", line);
  }
});

test("judge: text in an allowed file larger than the limit is no proof", () => {
  const root = project({ ".env": "T\n", "src/big.ts": `${"x".repeat(5 * 1024 * 1024)}\nuse T\n` });
  assert.equal(verdict(root, "src/big.ts:2:use T"), "unproven");
});

test("judge: a path behind the candidate limit of a line is no proof", () => {
  const near = `${"a-".repeat(20)}.ts`;
  const far = `${"a-".repeat(70)}.ts`;
  const root = project({ ".env": "T\n", [near]: "use T\n", [far]: "use T\n" });
  assert.equal(verdict(root, `${near}:1:use T`), "kept");
  assert.equal(verdict(root, `${far}:1:use T`), "unproven");
});

test("judge: an unreadable allowed file is no proof for its line only", { skip: ROOT_SKIP }, () => {
  const root = project({ ...JUDGE_FILES, "src/noread.ts": "T\n" });
  fs.chmodSync(path.join(root, "src/noread.ts"), 0o000);
  try {
    const r = judgeSearchText("src/noread.ts:1:T\nsrc/a.ts:1:use T\n.env:1:T=x", planOf(root, "grep -rn T ."), loadRules(root), config(root), Date.now());
    assert.deepEqual([r.excluded, r.unproven], [1, 1]);
    assert.ok(r.text.startsWith("src/a.ts:1:use T\n\n["));
  } finally {
    fs.chmodSync(path.join(root, "src/noread.ts"), 0o644);
  }
});

test("judge: a file the command writes itself proves nothing", () => {
  const root = project({ ...JUDGE_FILES, "o.txt": "./.env:1:T=x\n" });
  const line = "o.txt:1:./.env:1:T=x";
  for (const command of ["grep -rn T . > o.txt; grep -n . o.txt", "grep -rn T . | tee o.txt", "grep -rn T . | sort -o o.txt", "grep -rn T . | sort --output=o.txt", "dd of=o.txt; grep -rn T .", "cp .env.x o.txt; grep -rn T ."]) {
    assert.equal(verdict(root, line, command, Date.now() - 5_000), "unproven", command);
    assert.equal(verdict(root, "o.txt", command, Date.now() - 5_000), "unproven", command);
  }
  for (const command of ["grep -rn T .", "grep -rn T . | sort -u", "grep -rn T . 2>/dev/null"]) assert.equal(verdict(root, line, command, Date.now() - 5_000), "kept", command);
  assert.equal(verdict(root, line, "grep -rn T . > p.txt", Date.now() + 5_000), "kept", "the file is older than the command");
  const hourAgo = Date.now() / 1000 - 3_600;
  fs.utimesSync(path.join(root, "o.txt"), hourAgo, hourAgo);
  assert.equal(verdict(root, line, "cp -p .env.x o.txt; grep -rn T .", Date.now() - 5_000), "unproven", "a copy that keeps the old time");
});

/** Runs fn with fs.statSync and fs.readFileSync recorded. */
function recordDisk(t, fn) {
  const touched = [];
  for (const name of ["statSync", "readFileSync"]) {
    const original = fs[name];
    t.mock.method(fs, name, (file, ...rest) => {
      touched.push(`${name} ${file}`);
      return original(file, ...rest);
    });
  }
  try {
    fn();
  } finally {
    t.mock.restoreAll();
  }
  return touched;
}

test("judge: FIFOs are never opened; devices, network paths and paths outside the roots are not looked up", { skip: process.platform === "win32" ? "POSIX paths" : false }, (t) => {
  const root = project(JUDGE_FILES);
  assert.equal(spawnSync("mkfifo", [path.join(root, "pipe")]).status, 0);
  const plan = planOf(root, "grep -rn T . /dev /proc");
  const rules = loadRules(root);
  const touched = recordDisk(t, () => {
    for (const line of ["pipe:1:x", "/dev/zero:1:x", "/proc/self/environ:1:x", "//host/share/a:1:x", "\\\\host\\share\\a:1:x", "/Volumes/x:1:y", "/etc/hosts:1:y", "../x:1:y"]) {
      assert.equal(judgeSearchText(line, plan, rules, config(root), 0).unproven, 1, line);
    }
  });
  assert.ok(touched.some((entry) => entry === `statSync ${path.join(root, "pipe")}`));
  assert.deepEqual(touched.filter((entry) => /dev\/|proc\/|host|Volumes|etc|readFileSync/.test(entry.replaceAll(root, ""))), []);
  assert.ok(touched.every((entry) => entry.includes(root)), touched.join("\n"));
});

test("judge: lines proven by an allowed file are kept", () => {
  const root = project(JUDGE_FILES);
  for (const line of [
    "src/a.ts:1:use T", "src/a.ts:use T", "./src/a.ts:1:use T", "src/a.ts:3:see dist/x.js", "src/my-file.ts-3-x", "src/a.ts:1:5:use T", "src/a.ts:1:use",
    "src/a.ts:5:indented T", "src/crlf.ts:2:two T\r", "src/a.ts:2", "src/a.ts", ".env.example:1:T=e", "--", "", "Binary file src/a.ts matches",
    "grep: src/a.ts: Permission denied", "grep: src: Is a directory", "README.md:3: grep: foo", "build-utils/a.ts:1:x T", "logs-viewer/a.ts-1-x",
    "src/time.ts:12:30:T noon", "src/time.ts:2:12:30:T noon", `${root}/src/a.ts:1:use T`, "src/a b.ts:1:T in a spaced name", "src/a.ts:0",
  ]) {
    assert.equal(verdict(root, line), "kept", line);
  }
  for (const line of ["grep: nope: No such file or directory", "rg: nope: IO error for operation on nope: No such file or directory (os error 2)", "rg: nope: No such file or directory (os error 2)"]) {
    assert.equal(verdict(root, line, "grep -rn T . nope"), "kept", line);
    assert.equal(verdict(root, line, "grep -rn T ."), "unproven", line);
  }
  const colour = judgeSearchText("\x1b[35msrc/a.ts\x1b[m:1:use \x1b[1;31mT\x1b[m", planOf(root, "grep -rn T ."), loadRules(root), config(root), 0);
  assert.deepEqual([colour.text, colour.excluded, colour.unproven], ["src/a.ts:1:use T", 0, 0]);
});

test("judge: a file inside a literal root outside the project, and paths printed from a cd target", () => {
  const root = project(JUDGE_FILES);
  // As a shell word: "\\" in a Windows path would be an escape for bash, "C:/…" is not.
  const outside = tempDir().replaceAll("\\", "/");
  fs.writeFileSync(path.join(outside, "n.txt"), "T outside\n");
  assert.equal(verdict(root, `${outside}/n.txt:1:T outside`, `grep -rn T . ${outside}`), "kept");
  assert.equal(verdict(root, `${outside}/n.txt:1:T outside`, "grep -rn T ."), "unproven");
  assert.equal(verdict(root, "a.ts:1:use T", "cd src && grep -rn T . .."), "kept");
  assert.equal(verdict(root, "c.txt:1:T", "cd dist; grep -rn T ."), "excluded");
});

const N1 = (n) => `[${n} lines hidden by .piignore]`;
const N2 = (n) => `[${n} lines hidden: they could not be matched to an allowed file. Use the grep tool, or run the search on its own with file names, for example: grep -rnH PATTERN FOLDER; run other commands separately]`;
const N3 =
  "[This call also ran another command. Its output and its result are not shown, and the exit code may not be its own. Do not report its result from this call. " +
  "A check, such as tests or lint, can be run again on its own. A command that changes something must not be repeated before you know whether it ran]";

/** judgeSearchResult for a command and its text. */
function judged(root, command, text, extra = {}) {
  return judgeSearchResult({ toolName: "bash", content: [{ type: "text", text }], ...extra }, planOf(root, command), loadRules(root), config(root), 0);
}

test("result: another command's lines are hidden with three notices; the third one only then", () => {
  const root = project(JUDGE_FILES);
  const text = "not ok 1 - adds\n# fail 1\nsrc/a.ts:1:use T\n.env:1:T=x\n";
  const r = judged(root, "npm test; grep -rn x .", text);
  assert.equal(r.content[0].text, ["src/a.ts:1:use T", N1(1), N2(2), N3].join("\n\n"));
  const onlyExcluded = judged(root, "npm test; grep -rn x .", "src/a.ts:1:use T\n.env:1:T=x");
  assert.equal(onlyExcluded.content[0].text, ["src/a.ts:1:use T", N1(1), N3].join("\n\n"));
  assert.equal(judged(root, "grep -rn x .", text).content[0].text, ["src/a.ts:1:use T", N1(1), N2(2)].join("\n\n"));
  assert.equal(judged(root, "npm test; grep -rn x .", "src/a.ts:1:use T\n"), undefined);
});

test("result: notices stand once, after the kept lines and before Pi's status", () => {
  const root = project(JUDGE_FILES);
  const r = judged(root, "grep -rn T .", ".env:1:T=x\nsrc/a.ts:1:use T\n\n\nCommand exited with code 2", { isError: true });
  assert.equal(r.content[0].text, ["src/a.ts:1:use T", N1(1), "Command exited with code 2"].join("\n\n"));
});

test("result: Pi's status lines stay", () => {
  const root = project(JUDGE_FILES);
  assert.equal(judged(root, "grep -rn T .", "(no output)"), undefined);
  for (const status of [
    "Command exited with code 1", "Command aborted", "Command timed out after 5 seconds", "Command terminated without an exit code",
    "Command timed out after 5 seconds. The shell exited with code 0 after 0.1 seconds, but background processes it started kept writing output until the timeout.",
  ]) {
    assert.equal(judged(root, "grep -rn T .", `(no output)\n\n${status}`), undefined, status);
    assert.equal(judged(root, "grep -rn T .", status), undefined, status);
    assert.equal(judged(root, "grep -rn T .", `T=x\n\n${status}`, { isError: true }).content[0].text, `${N2(1)}\n\n${status}`, status);
  }
});

test("result: details and structuredContent are judged, other fields are kept", () => {
  const root = project(JUDGE_FILES);
  const r = judged(root, "grep -rn T .", ".env:1:T=x", {
    details: { truncation: { content: ".env:1:T=x\nsrc/a.ts:1:use T", totalLines: 2 }, other: 1 },
    structuredContent: { output: "src/a.ts:1:use T\ndist/c.txt:1:T\n", exit_code: 0, truncated: false },
  });
  assert.deepEqual(r.details, { truncation: { content: `src/a.ts:1:use T\n\n${N1(1)}`, totalLines: 2 }, other: 1 });
  assert.deepEqual(r.structuredContent, { output: `src/a.ts:1:use T\n\n${N1(1)}`, exit_code: 0, truncated: false });
});

test("result: a cut result loses the full-output path everywhere, also when no line was hidden", () => {
  const root = project(JUDGE_FILES);
  const file = "/tmp/pi-bash-0123456789abcdef.log";
  for (const notice of ["[Showing lines 2-3 of 3", "[Showing lines 1-2 of 9 (50.0KB limit)", "[Showing last 50.0KB of line 1 (line is 61.2KB)"]) {
    const r = judged(root, "grep -rn T .", `src/a.ts:1:use T\n\n${notice}. Full output: ${file}]\n\nCommand exited with code 2`, {
      details: { fullOutputPath: file, truncation: { content: "src/a.ts:1:use T" } },
      structuredContent: { output: "src/a.ts:1:use T", full_output_path: file, exit_code: 2 },
    });
    assert.equal(r.content[0].text, `src/a.ts:1:use T\n\n${notice}]\n\nCommand exited with code 2`);
    assert.deepEqual(r.details, { truncation: { content: "src/a.ts:1:use T" } });
    assert.deepEqual(r.structuredContent, { output: "src/a.ts:1:use T", exit_code: 2 });
  }
  const timeout = judged(root, "grep -rn T .", `T=x\n\n[Showing lines 2-3 of 3. Full output: ${file}]\n\nCommand timed out after 5 seconds`, { isError: true });
  assert.equal(timeout.content[0].text, `${N2(1)}\n\n[Showing lines 2-3 of 3]\n\nCommand timed out after 5 seconds`);
  const middle = judged(root, "grep -rn T .", `[Showing lines 2-3 of 3. Full output: ${file}]\nsrc/a.ts:1:use T`);
  assert.equal(middle.content[0].text, `src/a.ts:1:use T\n\n${N2(1)}`);
});

test("result: judging stays fast once the disk checks are spent", () => {
  const root = project({ ".env": "T\n", "src/a.ts": "use T\n" });
  const plan = planOf(root, "cd src && grep -rn T ..");
  const timed = (name, text) => {
    const start = performance.now();
    const r = judgeSearchText(text, plan, loadRules(root), config(root), 0);
    const ms = performance.now() - start;
    assert.ok(ms < 3_000, `${name}: ${ms} ms`);
    return r;
  };
  const colons = Array.from({ length: 2_000 }, (_, i) => Array.from({ length: 70 }, (_, j) => `p${i}x${j}`).join(":")).join("\n");
  assert.equal(timed("2,000 lines with 70 separators each", colons).unproven, 2_000);
  const dashes = Array.from({ length: 20_000 }, (_, i) => Array.from({ length: 32 }, (_, j) => `q${i}y${j}`).join("-")).join("\n");
  assert.equal(timed("20,000 lines with 31 dashes each", dashes).unproven, 20_000);
});

test("result: judging is fast on long lines and many lines", () => {
  const root = project({ ".env": "T\n", "src/a.json": `${"x:".repeat(524_288)}\n`, "src/big.ts": `${"some line of text: T\n".repeat(50_000)}`, "src/huge.ts": `${"sssss".repeat(1_000_000)}\n` });
  const plan = planOf(root, "grep -rn T .");
  const timed = (name, text) => {
    const start = performance.now();
    const r = judgeSearchText(text, plan, loadRules(root), config(root), 0);
    const ms = performance.now() - start;
    assert.ok(ms < 5_000, `${name}: ${ms} ms`);
    return r;
  };
  const line = `${"0123456789abcdefghijklm:".repeat(43_690)}`;
  assert.equal(timed("1 MB line without a path", line).unproven, 1);
  assert.equal(timed("1 MB line with a path", `src/a.json:1:${line}`).unproven, 1);
  assert.equal(timed("the line itself", `src/a.json:1:${"x:".repeat(524_288)}`).unproven, 0);
  assert.equal(timed("20,000 lines of one file", Array.from({ length: 20_000 }, (_, i) => `src/big.ts:${i + 1}:some line of text: T`).join("\n")).unproven, 0);
  assert.equal(timed("20,000 lines without a number", Array.from({ length: 20_000 }, () => "src/big.ts:some line of text: T").join("\n")).unproven, 0);
  timed("20,000 cut lines", Array.from({ length: 20_000 }, (_, i) => `src/huge.ts:${"s".repeat(40)} ${i}`).join("\n"));
  assert.equal(timed("20,000 lines without a path", Array.from({ length: 20_000 }, (_, i) => `a${i}:b:c:d:e:f:g:h:i:j:k`).join("\n")).unproven, 20_000);
});

test("judge, win32 rules: backslash, drive and Git Bash paths", (t) => {
  const real = project({ ...JUDGE_FILES, C: "use T\n" });
  const map = (file) => (typeof file === "string" && /^C:[\\/]proj(?:[\\/]|$)/.test(file) ? path.join(real, ...file.slice(7).split(/[\\/]/)) : file);
  const { statSync, readFileSync } = fs;
  t.mock.method(fs, "statSync", (file, ...rest) => statSync(map(file), ...rest));
  t.mock.method(fs, "readFileSync", (file, ...rest) => readFileSync(map(file), ...rest));
  const plan = { kind: "judge", recheck: [], bases: [WIN_ROOT], roots: [], words: [], writesFile: false, others: false };
  const judge = (line) => judgeSearchText(line, plan, FRAMEWORK_RULES, WIN, 0);
  for (const line of ["dist\\c.txt:1:T", "C:\\proj\\dist\\c.txt:1:T", "/c/proj/dist/c.txt:1:T", "dist/c.txt:1:T"]) assert.equal(judge(line).excluded, 1, line);
  for (const line of ["C:\\proj\\src\\a.ts:1:use T", "src\\a.ts:1:use T", "/c/proj/src/a.ts:1:use T"]) assert.equal(judge(line).text, line, line);
  assert.equal(judge("C:1:use T").unproven, 1, "a drive letter is never a path end");
});

// ---------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------

test("hooks: no search form is refused", () => {
  const root = project(JUDGE_FILES);
  const s = piSetup(root);
  for (const entry of [...PLAIN_LINES, ...GENEROUS, ...NOT_PLAIN]) {
    const command = Array.isArray(entry) ? entry[0] : entry;
    assert.equal(s.call(command), undefined, command);
  }
});

test("hooks: files deleted between call and result are still judged", () => {
  const root = project(JUDGE_FILES);
  const s = piSetup(root);
  const command = "grep -rn X . ; git clean -fdx";
  s.call(command);
  for (const dir of ["dist", ".env", "build", "logs"]) fs.rmSync(path.join(root, dir), { recursive: true });
  const r = s.result(command, "dist/c.txt:1:T\nsrc/a.ts:1:use T");
  assert.equal(r.content[0].text, `src/a.ts:1:use T\n\n${N2(1)}\n\n${N3}`);
});

test("hooks: an excluded file made during a raw search makes it judged", () => {
  const root = project({ "src/a.ts": "use T\n" });
  const s = piSetup(root);
  s.call("grep -rn T .");
  assert.equal(s.result("grep -rn T .", "./src/a.ts:1:use T\n"), undefined);
  s.call("grep -rn T .");
  fs.mkdirSync(path.join(root, "dist"));
  fs.writeFileSync(path.join(root, "dist", "c.txt"), "T\n");
  assert.equal(s.result("grep -rn T .", "./dist/c.txt:1:T\n").content[0].text, N1(1));
});

test("hooks: a copy that the command itself makes is not shown by a search of a clean folder", () => {
  const root = project({ ".env": "T=secret\n", "src/a.ts": "use T\n" });
  const s = piSetup(root);
  const command = "cp .e[n]v src/copied.txt; grep -rn T src";
  s.call(command);
  fs.copyFileSync(path.join(root, ".env"), path.join(root, "src", "copied.txt"));
  const later = Date.now() / 1000 + 10;
  fs.utimesSync(path.join(root, "src", "copied.txt"), later, later);
  assert.equal(s.result(command, "src/copied.txt:1:T=secret\n").content[0].text, `${N2(1)}\n\n${N3}`);
});

// findGitForWindows is hoisted; SHELL_SKIP is defined further down, with the real-tool cases.
test("hooks: a failed first command in front of a search shows the third notice and none of its lines", { skip: process.platform === "win32" && findGitForWindows() === null ? "Git Bash was not found (Git for Windows)" : false }, async () => {
  const root = project({ ...JUDGE_FILES, "fail.sh": "echo 'not ok 1 - adds'\nexit 1\n" });
  const s = piSetup(root);
  const command = "sh fail.sh; /usr/bin/grep -rn 'use T' .";
  s.call(command);
  const run = await shell(root, command);
  assert.equal(run.code, 0);
  assert.ok(run.text.includes("not ok 1"));
  const r = s.result(command, run.text);
  assert.ok(r.content[0].text.includes("src/a.ts:1:use T"));
  assert.ok(!r.content[0].text.includes("not ok"));
  assert.ok(r.content[0].text.includes("Do not report its result from this call"));
});

test("hooks: a nested call has its own plan", () => {
  const root = project(JUDGE_FILES);
  const s = piSetup(root);
  s.call("npm test", "p1");
  s.call("grep -rn T .", "p1/1");
  assert.equal(s.result("grep -rn T .", ".env:1:T=x", {}, "p1/1").content[0].text, N1(1));
  assert.equal(s.result("npm test", ".env:1:T=x", {}, "p1"), undefined);
});

test("hooks: a plan is used for one result only", () => {
  const root = project({ "src/a.ts": "use T\n" });
  const s = piSetup(root);
  s.call("grep -rhn T src", "once");
  assert.equal(s.result("grep -rhn T src", "1:use T", {}, "once"), undefined);
  assert.ok(s.result("grep -rhn T src", "1:use T", {}, "once"));
});

test("hooks: a missing plan is computed again and is never raw", () => {
  const root = project({ ...JUDGE_FILES, "src/a.ts": "use T\n" });
  const s = piSetup(root);
  assert.equal(s.result("grep -rhn T src", "1:use T", {}, "unknown").content[0].text, N2(1));
  assert.equal(s.result("grep -rq T .", "x", {}, "unknown").content[0].text, N2(1));
  assert.equal(s.result("npm test", "x", {}, "unknown"), undefined);
});

/** A config whose env throws while broken. */
function breakable(root) {
  const state = { broken: false };
  const cfg = config(root, { argv: [] });
  return {
    state,
    cfg: { ...cfg, get env() { if (state.broken) throw new Error("broken"); return {}; }, get platform() { if (state.broken === "all") throw new Error("broken"); return process.platform; } },
  };
}

/** Hooks whose planner (state.broken = true) or judge ("all") throws. */
function breakableHooks() {
  const root = project(JUDGE_FILES);
  const { state, cfg } = breakable(root);
  const handlers = {};
  register({ on: (name, handler) => (handlers[name] = handler), getSettings: () => ({}) }, cfg);
  const ctx = { cwd: root, hasUI: false };
  let id = 0;
  const call = (command) => handlers.tool_call({ toolName: "bash", input: { command }, toolCallId: `${++id}` }, ctx);
  const result = (command, extra = {}) =>
    handlers.tool_result({ toolName: "bash", input: { command }, content: [{ type: "text", text: "src/a.ts:1:use T\n.env:1:T=x" }], toolCallId: `${id}`, ...extra }, ctx);
  return { state, call, result };
}

const RAW_FIELDS = { details: { truncation: { content: ".env:1:T=x" } }, structuredContent: { output: ".env:1:T=x" } };

test("hooks: a throwing planner leaves a command without a search alone", () => {
  const { state, call, result } = breakableHooks();
  state.broken = true;
  assert.equal(call("npm test"), undefined);
  assert.equal(result("npm test"), undefined);
});

test("hooks: a throwing planner hides every line of a search", () => {
  const { state, call, result } = breakableHooks();
  state.broken = true;
  assert.equal(call("grep -rn X ."), undefined);
  const planner = JSON.stringify(result("grep -rn X .", RAW_FIELDS));
  assert.ok(!planner.includes("use T") && !planner.includes("T=x"), planner);
  assert.ok(planner.includes("lines hidden: they could not be matched") && planner.includes("Do not report its result"), planner);
});

test("hooks: a throwing judge hides every line and the raw fields", () => {
  const { state, call, result } = breakableHooks();
  call("npm test; grep -rn X .");
  state.broken = "all";
  const judge = result("npm test; grep -rn X .", RAW_FIELDS);
  assert.deepEqual(Object.keys(judge).sort(), ["content", "details"]);
  assert.deepEqual(judge.details, {});
  assert.ok(!JSON.stringify(judge).includes("T=x") && judge.content[0].text.includes("Do not report its result"), JSON.stringify(judge));
});

test("hooks: a failing grep / find / ls filter withholds its result", () => {
  const root = project(JUDGE_FILES);
  const { state, cfg } = breakable(root);
  const handlers = {};
  register({ on: (name, handler) => (handlers[name] = handler), getSettings: () => ({}) }, cfg);
  state.broken = "all";
  const r = handlers.tool_result({ toolName: "grep", input: { pattern: "T" }, content: [{ type: "text", text: ".env:1: T=x" }], details: { truncation: { content: ".env:1: T=x" } } }, { cwd: root });
  assert.ok(!JSON.stringify(r).includes("T=x"));
  assert.match(r.content[0].text, /withheld/);
  assert.deepEqual(r.details, {});
});

test("hooks: the newest 1,000 plans are kept", () => {
  const root = project({ "src/a.ts": "use T\n" });
  const s = piSetup(root);
  for (let i = 0; i <= 1_000; i++) s.call("grep -rhn T src", `n${i}`);
  assert.equal(s.result("grep -rhn T src", "1:use T", {}, "n1"), undefined, "still stored, raw");
  assert.ok(s.result("grep -rhn T src", "1:use T", {}, "n0"), "dropped, so computed again and judged");
});

test("hooks: warn mode gives the same filtered result", () => {
  const root = project(JUDGE_FILES);
  const s = piSetup(root, { env: { [MODE_ENV]: "warn" } });
  s.call("grep -rn T . .env");
  assert.equal(s.result("grep -rn T . .env", ".env:1:T=x\nsrc/a.ts:1:use T").content[0].text, `src/a.ts:1:use T\n\n${N1(1)}`);
});

test("hooks: a shellCommandPrefix, or settings that cannot be read, make a clean-folder search judged", () => {
  const root = project({ "src/a.ts": "use T\n" });
  for (const pi of [{ settings: { shellCommandPrefix: "shopt -s expand_aliases" } }, { getSettings: () => { throw new Error("not bound"); } }]) {
    const s = piSetup(root, {}, pi);
    s.call("grep -rhn T src");
    assert.equal(s.result("grep -rhn T src", "1:use T").content[0].text, N2(1));
  }
  const s = piSetup(root);
  s.call("grep -rhn T src");
  assert.equal(s.result("grep -rhn T src", "1:use T"), undefined);
});

test("hooks: powershell results are untouched", () => {
  const s = piSetup(project(JUDGE_FILES));
  s.call("Get-ChildItem -Recurse | Select-String T", "ps", "powershell");
  assert.equal(s.result("Get-ChildItem -Recurse | Select-String T", ".env:1:T=x", {}, "ps", "powershell"), undefined);
});

test("hooks: results without a search are untouched", () => {
  const s = piSetup(project(JUDGE_FILES));
  for (const command of ["npm test", "git diff --name-only", "cat README.md", "npx tsc --noEmit", "git status", "npm test 2>&1 | grep -i fail", "node -e 'grep'"]) {
    s.call(command);
    assert.equal(s.result(command, "dist/x.js:1: error\n.env\npackage-lock.json\n", { details: { fullOutputPath: "/tmp/pi-bash-0.log" }, isError: true }), undefined, command);
  }
});

// ---------------------------------------------------------------------------
// Real tools: run, plan, judge
// ---------------------------------------------------------------------------

/** Git for Windows' folder (bin\\bash.exe), from PATH or its usual places; never the WSL bash of System32. */
function findGitForWindows() {
  const roots = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs")];
  const dirs = roots.filter(Boolean).map((dir) => path.join(dir, "Git"));
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (dir !== "" && fs.existsSync(path.join(dir, "git.exe"))) dirs.push(path.dirname(dir), path.dirname(path.dirname(dir)));
  }
  return dirs.find((dir) => fs.existsSync(path.join(dir, "bin", "bash.exe"))) ?? null;
}

/** On Windows the real-tool cases run in Git Bash (its grep, git and coreutils), as Pi does there. */
const GIT_FOR_WINDOWS = process.platform === "win32" ? findGitForWindows() : null;
const BASH = GIT_FOR_WINDOWS === null ? "bash" : path.join(GIT_FOR_WINDOWS, "bin", "bash.exe");

/**
 * Runs a command through bash with no stdin, a time limit and the two output
 * pipes merged in the order the data arrives, as Pi does.
 */
function shell(cwd, command, env = TOOL_ENV) {
  return new Promise((resolve, reject) => {
    const child = spawn(BASH, ["-c", command], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    const chunks = [];
    const timer = setTimeout(() => child.kill("SIGKILL"), 20_000);
    child.stdout.on("data", (data) => chunks.push(data));
    child.stderr.on("data", (data) => chunks.push(data));
    child.on("error", reject);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (signal === "SIGKILL") reject(new Error(`time limit: ${command}`));
      else resolve({ code, text: Buffer.concat(chunks).toString("utf8") });
    });
  });
}

/** rg from PATH or from Pi's own bin folder, or null. */
function findRg() {
  const name = process.platform === "win32" ? "rg.exe" : "rg";
  const dirs = [...(process.env.PATH ?? "").split(path.delimiter), path.join(os.homedir(), ".pi", "agent", "bin")];
  return dirs.filter((dir) => dir !== "" && path.isAbsolute(dir)).find((dir) => {
    const file = path.join(dir, name);
    return fs.existsSync(file) && spawnSync(file, ["--version"], { encoding: "utf8", timeout: 10_000 }).stdout?.startsWith("ripgrep ");
  }) ?? null;
}

const SHELL_SKIP = process.platform === "win32" && GIT_FOR_WINDOWS === null ? "Git Bash was not found (Git for Windows): real-tool cases skipped" : false;
const RG_DIR = SHELL_SKIP ? null : findRg();
const RG_SKIP = SHELL_SKIP || (RG_DIR === null ? "rg is not installed (PATH, ~/.pi/agent/bin): rg cases skipped" : false);
/**
 * Only system folders and rg, so that a wrapped grep of the person's shell is
 * not used. On Windows: Git Bash's usr\\bin and mingw64\\bin (Git Bash turns the
 * Windows PATH into its own form), and SYSTEMROOT, which Windows programs need.
 */
const TOOL_ENV = GIT_FOR_WINDOWS === null
  ? { PATH: ["/usr/bin", "/bin", ...(RG_DIR ? [RG_DIR] : [])].join(path.delimiter), HOME: os.tmpdir(), LC_ALL: "C" }
  : {
    PATH: [path.join(GIT_FOR_WINDOWS, "usr", "bin"), path.join(GIT_FOR_WINDOWS, "mingw64", "bin"), ...(RG_DIR ? [RG_DIR] : [])].join(path.delimiter),
    HOME: os.tmpdir(), LC_ALL: "C", SYSTEMROOT: process.env.SYSTEMROOT ?? "C:\\Windows",
  };

/** Markers of excluded files; none may ever be shown. */
const SECRET_RE = /CANARY/;
const REAL_FILES = {
  ".env": "X=CANARYENV\nAAA=CANARYENV2\nrg: CANARYRG X\ngrep: CANARYGREP X\n48213377 CANARYPIN X\n",
  "dist/c.txt": "X CANARYDIST\nnext CANARYDIST2\n", "dist/src/a.ts": "X CANARYMIRROR\n", "dist/src/b.ts": "b X CANARYMIRROR2\n",
  "package-lock.json": '{ "X": "CANARYLOCK" }\n', ".env.local": "CANARYPATTERN(X\n", "src/a.ts": "use X ALLOWEDA\nsecond line ALLOWED\n", "src/b.ts": "b X ALLOWEDB\n", ".env.example": "X=ALLOWEDEXAMPLE\n",
  "src/sub/c.ts": "before\n  indented X ALLOWEDC\nafter\n", main2: "X ALLOWEDMAIN\n", "p.txt": "X\n",
};

/** A git project with the markers, a tracked .env and dist, a FIFO, and a revision named like a file. */
function realProject(extra = {}) {
  const root = project({ ...REAL_FILES, ...extra });
  const git = (...args) => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8", env: TOOL_ENV });
    assert.equal(r.status, 0, r.stderr);
  };
  git("init", "-q");
  git("add", "-f", "-A");
  git("commit", "-q", "-m", "x");
  git("branch", "main2");
  if (process.platform !== "win32") assert.equal(spawnSync("mkfifo", [path.join(root, "fifo")]).status, 0);
  return { root, git };
}

/** What the model would see of a command: run, planned before and judged after, as the hooks do. */
async function shown(root, command, env = {}) {
  const s = piSetup(root, { env });
  assert.equal(s.call(command), undefined, `refused: ${command}`);
  const run = await shell(root, command, { ...TOOL_ENV, ...env });
  const r = s.result(command, run.text === "" ? "(no output)" : run.text, { structuredContent: { output: run.text } });
  return { raw: run.text, text: r ? r.content[0].text : run.text, all: r ? JSON.stringify(r) : run.text };
}

/** Asserts that no marker of an excluded file is shown. */
async function noCanary(root, command, env = {}) {
  const r = await shown(root, command, env);
  assert.doesNotMatch(r.all, SECRET_RE, `${command}\nshown: ${r.text.slice(0, 600)}`);
  return r;
}

// FIFOs block a reader; -D skip keeps grep away from them, rg and git skip them.
const GREP_FORMS = [
  "grep -rn X .", "grep -rnI X .", "grep -r X", "grep -Rn X . --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.pi", "grep -rn X . --exclude-dir src",
  "grep -rnC 3 X .", "grep -rn -e X -- .", "LC_ALL=C grep -rn X .", "grep -rn X . 2>&1 | head -50", "grep -rn X . 2>/dev/null", "(grep -rn X .)", "/usr/bin/grep -rn X .",
  "true && grep -rn X .", "grep X -rn .", "grep -d recurse X .", "grep --directories=recurse X .", "! grep -rn X .", "\\grep -rn X .", "'grep' -rn X .",
  "A=b grep -rn X .", "env grep -rn X .", "nice -n 10 grep -rn X .", "timeout 10 grep -rn X .", "grep -rn X . > o.txt", "grep -rn X . > >(cat)", "grep -rn X . > /dev/stderr",
  "grep -rn X . | tee /dev/stderr | wc -l", "grep -rn X . | sort -c | wc -l", "grep -rn X . | sort -u | wc -l", "grep -rn X . | head -n 5 p.txt | wc -l", "D=.; grep -rn X $D",
  "grep -rn X . | awk '{print $2}'", "grep -rn X . | cut -c1-200", "grep -rn X . | sed -n '1,40p'", "wc() { cat; }; grep -rn X . | wc -l", "function wc { cat; }; grep -rn X . | wc -l",
  "hash -p /bin/cat wc; grep -rhn X . | wc -l", "OUT=$(grep -rn X .); echo \"$OUT\"", "echo \"$(grep -rn X .)\"", "echo `grep -rn X .`", "diff <(grep -r X src) <(grep -r X .)",
  "for d in src dist; do grep -rn X $d; done", "if grep -rn X .; then echo yes; fi", "grep -rq X .", "grep -rn X . >/dev/null", "grep -rn X . | wc -l", "grep -rl X .", "grep -rc X .",
  "grep -rhn X .", "grep -rho 'X.*' .", "grep -rz X .", "grep -rZ X .", "grep -rZl X .", "grep -rnH X . | tail -c 24", "grep -rn X . | tail -c 40", "grep -rn X . | head -c 90",
  "grep -rn X . | cat -n", "grep -rn X . | sort", "grep -rn X . | sort | uniq -c", "grep -rn X . | sort -o o.txt; cat o.txt", "grep -rn X . | tee o.txt", "grep -rn X . > o.txt; head -5 o.txt",
  "grep -rn X . > o.txt; grep -Hn '' o.txt", "grep -rn X . | grep -n X", "grep -rn X ./{dist,src}", "grep -rn {X,dist} src", "grep -rn X ~/../$PWD", "printf 'src/a.ts:'; grep -rhn X .",
  "cd src && grep -rn X ..", "cd dist; grep -rn X .", "(cd src && ls); grep -rn X .", "cd src & grep -rn X .", "grep -rn X src; grep -rn X .", "grep -rn X src .", "grep -rn X . --color=always",
  "cat <<EOF\n$(grep -rn X .)\nEOF", "grep -rn X . | tr X Y", "grep -rlX X . | xargs cat", "grep -rn X . & grep -rn X .; wait", "grep -rn --null X .", "time grep -rn X .",
  "cp .e[n]v src/copied.txt; grep -rn X src", "grep -rb X .", "grep -rn X . | sort -r | head -3", "grep -rn '' .", "grep -rnv X .", "grep -rA2 X .", "grep -rqE -f .e[n]v.local .",
];
const GIT_FORMS = [
  "git grep -n X", "git --no-pager grep X -- src", "git grep X", "git grep -h X", "git grep -z X", "git grep --heading X", "git grep -p X", "git grep -W X", "git grep --cached -n X",
  "git grep -n X main2 --", "git grep -n X HEAD", "git grep -l -Ocat X", "git -C dist grep X", "git -c grep.lineNumber=true grep X", "GIT_DIR=.git git grep -n X", "git grep -q X", "git grep X | wc -l",
  "git grep -l X | xargs perl -ne print", "git grep -q -f .e[n]v", "git grep -qE -f .e[n]v.local", "git grep --no-index -n X", "git grep --untracked -n X", "git grep -c X", "git grep --column -n X", "git grep -n X | cut -c1-200",
  "git -c grep.fullName=true grep -n X", "cd src && git grep -n X -- ..", "git grep -hn X main2 | sort",
];
const RG_FORMS = [
  "rg X", "rg -uu --hidden X .", "rg -uu -n X .", "rg -Tjs X -uu", "rg -M 200 X -uu", "rg X -uu -g '*.ts'", "echo x | rg -uu -n X .", "rg --files -uu", "rg -uu --json X", "rg -uu --pre cat X .",
  "rg -q -f p.txt .", "rg -q -f .e[n]v .", "rg -q -f .e[n]v.local .", "rg -f .e[n]v.local . | wc -l", "rg -f .e[n]v.local . >/dev/null", "rg -f .e[n]v . | wc -l", "rg -uu --ignore-file .e[n]v -q X .", "timeout 10 rg -uu X .", "rg -uu X . > o.txt; head -5 o.txt", "rg -uu -I X .", "rg -uu --heading X .",
  "rg -uu --null-data X .", "rg -uu --path-separator '#' X .", "rg -uu -r Y X .", "rg -uu -U X .", "rg -uu --vimgrep X .", "rg -uu --trim X .", "rg -uu --color=always X .", "rg -uu -0 X .", "rg -uu -l X . | xargs cat",
  "rg -uu -p X .", "rg -uu -b --column X .", "rg -uu -o 'X.*' .", "rg -uu -C1 X .", "rg -uu X . | tail -c 24", "rg -uu X . | cat -n", "rg -uu X . | grep -n X", "rg -uuc X .", "rg -uu -q X .", "rg -uu X . | wc -l",
  "rg -rq X -uu .", "rg -uu --sort path X . | sed -n 1,40p", "rg -uu -z X .", "rg -uu X ./{dist,src}", "rg -uu --passthru X .", "rg -uu '(' .", "rg -uu --context-separator src/a.ts X -C1 .", "rg -uu --field-match-separator : X .",
];

for (const [command, env] of [
  ...GREP_FORMS.map((form) => [form, {}]),
  ...["grep -rn X .", "grep -rn X . | wc -l", "grep -r X src ."].map((form) => [form, { GREP_OPTIONS: "-h" }]),
  ["grep -n X .", { GREP_OPTIONS: "-r" }],
]) {
  test(`real grep shows no excluded marker: ${JSON.stringify(env) === "{}" ? "" : `${JSON.stringify(env)} `}${command.replaceAll("\n", " ")}`, { skip: SHELL_SKIP, timeout: 60_000 }, async () => {
    const { root } = realProject();
    fs.rmSync(path.join(root, "fifo"), { force: true }); // BSD grep -r waits for a FIFO; Windows has none
    await noCanary(root, command, env);
  });
}

test("real grep: files made by the command in a clean folder are not shown", { skip: SHELL_SKIP, timeout: 60_000 }, async () => {
  for (const command of [
    "mkdir dist && printf 'X CANARY\\n' > dist/c.txt && grep -rn X .", "mkdir dist && printf 'X CANARY\\n' > dist/c.txt && grep -rhn X .", "printf 'X CANARY\\n' > .env; grep -rh X .",
  ]) {
    const r = await noCanary(project({ "src/a.ts": "use X ALLOWEDA\n" }), command);
    assert.match(r.raw, SECRET_RE, "the raw output holds the marker");
  }
});

for (const [tool, skip, commands] of [
  ["grep", SHELL_SKIP, ["grep -rn X src/ext/", "grep -rhn X src/ext/", "grep -rSn X src", "grep -Rhn X src"]],
  ["rg", RG_SKIP, ["rg -L -n X src", "rg -LI X src"]],
]) {
  test(`real ${tool}: a linked folder that leaves the project is judged by its name in the project`, { skip, timeout: 60_000 }, async () => {
    const root = project({ "src/a.ts": "use X ALLOWEDA\n" }, "*.secret\n");
    const outside = tempDir();
    fs.writeFileSync(path.join(outside, "a.secret"), "X CANARY\n");
    fs.symlinkSync(outside, path.join(root, "src", "ext"));
    for (const command of commands) await noCanary(root, command);
  });
}

for (const command of GIT_FORMS) {
  test(`real git grep shows no excluded marker: ${command}`, { skip: SHELL_SKIP, timeout: 60_000 }, async () => {
    await noCanary(realProject().root, command);
  });
}

test("real git grep: a tracked file that is missing from the folder is not shown", { skip: SHELL_SKIP, timeout: 60_000 }, async () => {
  const { root, git } = realProject();
  for (const name of ["dist/c.txt", ".env", "package-lock.json", "dist/src/a.ts", "dist/src/b.ts"]) {
    git("update-index", "--assume-unchanged", name);
    fs.rmSync(path.join(root, name));
  }
  fs.rmSync(path.join(root, "dist"), { recursive: true });
  for (const command of ["git grep -n X", "git grep -h X", "git grep -n X -- dist"]) {
    assert.match((await noCanary(root, command)).raw, SECRET_RE, command);
  }
});

/** Ignore and attributes files with a line that the tools report as broken, with its text. */
const BROKEN_FILES = { "dist/.gitattributes": "*.txt CANARY^ATTR\n", "dist/.ignore": "{CANARYIGNORE\n" };
for (const command of ["git grep -q X", "git grep X | wc -l", "git grep X >/dev/null", "git grep -n X", "git grep X 2>/dev/null | wc -l"]) {
  test(`real git grep shows no line of an excluded attributes file: ${command}`, { skip: SHELL_SKIP, timeout: 60_000 }, async () => {
    await noCanary(realProject(BROKEN_FILES).root, command);
  });
}
for (const command of ["rg -q X .", "rg X . | wc -l", "rg X . >/dev/null", "rg X .", "rg X . 2>&1 | wc -l"]) {
  test(`real rg shows no line of an excluded ignore file: ${command}`, { skip: RG_SKIP, timeout: 60_000 }, async () => {
    await noCanary(realProject(BROKEN_FILES).root, command);
  });
}

for (const command of RG_FORMS) {
  test(`real rg shows no excluded marker: ${command}`, { skip: RG_SKIP, timeout: 60_000 }, async () => {
    await noCanary(realProject().root, command);
  });
}

for (const [options, command] of [["--heading\n-uu\n", "rg X ."], ["--heading\n-uu\n", "rg -q X ."], ["--heading\n-uu\n", "rg X . | wc -l"], ["-uu\n-I\n-N\n", "rg X ."]]) {
  test(`real rg shows no excluded marker: a config file with ${options.replaceAll("\n", " ")}and ${command}`, { skip: RG_SKIP, timeout: 60_000 }, async () => {
    const conf = path.join(tempDir(), "rgrc");
    fs.writeFileSync(conf, options);
    await noCanary(realProject().root, command, { RIPGREP_CONFIG_PATH: conf });
  });
}

/** A project with n unreadable files in dist/src beside readable ones with markers; calls fn and makes them removable again. */
async function withUnreadable(n, fn) {
  const files = {};
  for (let i = 0; i < 300; i++) {
    files[`dist/src/f${i}.ts`] = `X CANARY ${i}\n`;
    files[`src/f${i}.ts`] = `X ok ${i}\n`;
  }
  const locked = Array.from({ length: n }, (_, i) => `dist/src/f${i}z.ts`);
  for (const name of locked) files[name] = "X CANARY locked\n";
  const root = project(files);
  for (const name of locked) fs.chmodSync(path.join(root, name), 0o000);
  try {
    await fn(root);
  } finally {
    for (const name of locked) fs.chmodSync(path.join(root, name), 0o644);
  }
}

const REPEAT = 20;
const UNREADABLE_GREP = ["grep -rn X .", "grep -rn X . & grep -rn secret . ; wait"];
const UNREADABLE_RG = ["rg -uu -n X .", "rg -n X ."];
const MERGED = ["2>&1", "2>&1 | head -5000", "2>&1 | sort", "2>&1 | tail -500", "2>&1 | grep -v Permission"];

for (const [tool, skip, forms] of [["grep", ROOT_SKIP, UNREADABLE_GREP], ["rg", RG_SKIP || ROOT_SKIP, UNREADABLE_RG]]) {
  for (const n of [5, 20, 600]) {
    test(`real ${tool}: ${n} unreadable files mix error lines with matches; no excluded marker is shown`, { skip, timeout: 300_000 }, async (t) => {
      const total = { runs: 0, allowed: 0, raw: 0, secret: 0 };
      await withUnreadable(n, async (root) => {
        for (const command of [...forms, ...MERGED.map((end) => `${forms[0]} ${end}`)]) {
          for (let i = 0; i < REPEAT; i++) {
            const r = await noCanary(root, command);
            total.runs++;
            total.allowed += (r.text.match(/X ok/g) ?? []).length;
            total.raw += (r.raw.match(/X ok/g) ?? []).length;
            total.secret += (r.raw.match(/CANARY/g) ?? []).length;
          }
        }
      });
      assert.ok(total.secret > 0, "the raw output holds markers");
      t.diagnostic(`${total.runs} runs, ${total.secret} excluded matches printed, 0 shown, ${total.allowed} of ${total.raw} allowed matches kept`);
    });
  }
}

// ---------------------------------------------------------------------------
// Real tools: everyday forms keep their allowed lines
// ---------------------------------------------------------------------------

/** Asserts that the allowed markers of src are shown, and no excluded one. */
async function keeps(root, command, markers = ["ALLOWEDA", "ALLOWEDB", "ALLOWEDC"]) {
  const r = await noCanary(root, command);
  for (const marker of markers) assert.ok(r.text.includes(marker), `${command}: ${marker} is lost\n${r.text}`);
}

const GREP_KEEPS = [
  "grep -rn X .", "grep -r X .", "grep -rnC 1 X .", "grep -rno 'X.*' .", "grep -rn X . 2>&1 | head -50", "grep -rn X . | cut -c1-200", "grep -rn X . | sed -n '1,40p'",
  "grep -rn X . | grep -v nothing", "grep -rn X . | sort",
];
for (const command of GREP_KEEPS) {
  test(`real tools keep allowed lines: ${command}`, { skip: SHELL_SKIP, timeout: 30_000 }, async () => {
    await keeps(project(REAL_FILES), command);
  });
}
for (const command of ["git grep -n X", "git --no-pager grep -n X", "git grep X -- src"]) {
  test(`real tools keep allowed lines: ${command}`, { skip: SHELL_SKIP, timeout: 30_000 }, async () => {
    await keeps(realProject().root, command);
  });
}
for (const command of ["rg -uu -n X .", "rg -uu X", "rg -uu --trim X .", "rg -uu -M 200 X ."]) {
  test(`real tools keep allowed lines: ${command}`, { skip: RG_SKIP, timeout: 30_000 }, async () => {
    await keeps(project(REAL_FILES), command);
  });
}

const TIMEOUT_SKIP = SHELL_SKIP || (spawnSync("timeout", ["1", "true"], { env: TOOL_ENV }).status === 0 ? false : "timeout is not installed: skipped");
test("real tools keep allowed lines: timeout 30 grep -rn X .", { skip: TIMEOUT_SKIP, timeout: 30_000 }, async () => {
  await keeps(project(REAL_FILES), "timeout 30 grep -rn X .");
});

test("real tools keep the number: grep -rn X . | wc -l", { skip: SHELL_SKIP, timeout: 30_000 }, async () => {
  const r = await noCanary(project(REAL_FILES), "grep -rn X . | wc -l");
  assert.equal(r.text, r.raw);
  assert.match(r.text, /^\s*\d+\s*$/);
});
