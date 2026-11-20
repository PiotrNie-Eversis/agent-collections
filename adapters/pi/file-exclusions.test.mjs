/**
 * Tests for adapters/pi/assets/eversis-file-exclusions.ts.
 * Imports the .ts asset directly via Node's native type stripping
 * (Node >= 22.18; dev-only). No Pi, no model: a fake `pi` records the
 * pi.on handlers, and fixtures live in temp folders removed in after().
 * Windows rules run here with an injected platform "win32" (path.win32,
 * Windows-form file URLs); the real NTFS checks are in
 * file-exclusions.win32.test.mjs.
 *
 * Run: node --test 'adapters/pi/*.test.mjs'
 */

import assert from "node:assert/strict";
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

test("default export registers tool_call and tool_result only (user_bash untouched)", () => {
  const names = [];
  eversisFileExclusions({ on: (name) => names.push(name) });
  assert.deepEqual(names.sort(), ["tool_call", "tool_result"]);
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
