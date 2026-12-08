/**
 * Tests for scripts/release-version.mjs.
 *
 * Unit tests run the exported pure functions and confirm() (over PassThrough
 * streams, no terminal). CLI tests run a copy of the script as a child process
 * in throwaway git repositories under the OS temp dir, each with a bare
 * repository as origin; no network and no terminal are needed.
 *
 * writeAndCommit() is never called in the node --test process: each call runs
 * in a child process whose cwd is the throwaway repository and which imports
 * the source-tree scripts/release-version.mjs by its file URL, with root set to
 * the throwaway repository's absolute path. So a path that wrongly used
 * process.cwd() could only touch the throwaway repository. As a second line of
 * defence the suite records the real repository's git status and release files
 * before the first test and checks them again in after().
 *
 * Run: node --test scripts/release-version.test.mjs
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { gitBashEnv, gitBashRequiredMessage, resolveGitBash } from "./lib/git-bash.mjs";
import {
  bumpPackageVersion,
  compareVersions,
  confirm,
  findUnreleased,
  hasBreakingSignal,
  isUnreleasedEmpty,
  lastChangelogVersion,
  maxVersion,
  moveUnreleased,
  parseReleaseSubject,
  parseVersion,
  proposeVersion,
  tagName,
} from "./release-version.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, "..");
const SRC_MODULE = path.join(__dirname, "release-version.mjs");
const RELEASE_FILES = ["CHANGELOG.md", "package.json", "website/src/pages/changelog.md"];
const RESTORED =
  "release-version: stopped — CHANGELOG.md, package.json and website/src/pages/changelog.md restored.";

// Child processes and git calls run without inherited GIT_* variables (GIT_DIR,
// GIT_INDEX_FILE, GIT_WORK_TREE, ...), so a run from inside a git hook or with
// those set cannot point git at another repository.
const CHILD_ENV = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));

// Second line of defence: the real repository must be unchanged after the suite.
function realRepoState() {
  const status = spawnSync("git", ["status", "--porcelain"], { cwd: SRC_ROOT, encoding: "utf8", env: CHILD_ENV }).stdout;
  const files = RELEASE_FILES.map((rel) => {
    const file = path.join(SRC_ROOT, rel);
    return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  });
  return { status, files };
}
const REAL_BEFORE = realRepoState();

const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "release-version-")));
after(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  assert.deepEqual(realRepoState(), REAL_BEFORE, "the real repository changed during the tests");
});

const TODAY = (() => {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
})();

const DEFAULT_UNRELEASED = "### Added\n\n- **New report (PROJ-123)** — a new report.\n";

function changelogText(unreleased = DEFAULT_UNRELEASED, { withUnreleased = true } = {}) {
  return [
    "# Changelog",
    "",
    "## Policy",
    "",
    "- Release unit: one tag.",
    "",
    ...(withUnreleased ? ["## [Unreleased]", "", unreleased] : []),
    "## [0.1.0] — 2026-01-01",
    "",
    "### Added",
    "",
    "- First release.",
    "",
    "## Prior history",
    "",
    "## 2025-12-01",
    "",
    "- Older work.",
    "",
  ].join("\n");
}

const PACKAGE_TEXT = '{\n  "name": "proj",\n  "version": "0.1.0",\n  "private": true,\n  "scripts": {\n    "x": "echo 1"\n  }\n}\n';

/** Runs a command and fails the test on a non-zero exit. env defaults to CHILD_ENV. */
function run(cwd, cmd, args, env = CHILD_ENV) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", env });
  assert.equal(r.status, 0, `${cmd} ${args.join(" ")} failed:\n${r.stderr}${r.stdout}`);
  return r.stdout.trim();
}

const g = (cwd, ...args) => run(cwd, "git", args);

/**
 * Runs release-to-master.sh in the bash release-master.mjs would use: Git Bash
 * on Windows (a plain bash on the Windows PATH is often the WSL relay), plain
 * "bash" elsewhere. Fails the test on a non-zero exit.
 */
function runReleaseScript(cwd, args) {
  const command = resolveGitBash({ env: CHILD_ENV });
  assert.ok(command, gitBashRequiredMessage("release-to-master.sh"));
  return run(cwd, command, ["scripts/release-to-master.sh", ...args], gitBashEnv(command, CHILD_ENV));
}

/**
 * Creates a throwaway repository with a bare origin: master with the core
 * files, develop with one more commit, a snapshot base on master, both
 * branches pushed. Returns { repo, origin }.
 */
function makeRepo({ changelog = changelogText() } = {}) {
  const dir = fs.mkdtempSync(path.join(tmpRoot, "case-"));
  const repo = path.join(dir, "repo");
  const origin = path.join(dir, "origin.git");
  fs.mkdirSync(repo);
  g(dir, "init", "-q", "--bare", origin);
  g(repo, "init", "-q", "-b", "master");
  g(repo, "config", "user.name", "test");
  g(repo, "config", "user.email", "test@example.com");
  g(repo, "config", "commit.gpgsign", "false");
  g(repo, "config", "tag.gpgSign", "false");
  fs.mkdirSync(path.join(repo, "scripts/lib"), { recursive: true });
  fs.mkdirSync(path.join(repo, "website/src/pages"), { recursive: true });
  for (const rel of [
    ".release-exclude",
    "scripts/release-to-master.sh",
    "scripts/lib/release-paths.sh",
    "scripts/lib/git-bash.mjs",
    "scripts/sync-changelog.mjs",
    "scripts/release-version.mjs",
    "scripts/release-master.mjs",
  ]) {
    fs.copyFileSync(path.join(SRC_ROOT, rel), path.join(repo, rel));
  }
  fs.writeFileSync(path.join(repo, "CHANGELOG.md"), changelog);
  fs.writeFileSync(path.join(repo, "package.json"), PACKAGE_TEXT);
  fs.writeFileSync(path.join(repo, "core.txt"), "core v1\n");
  run(repo, process.execPath, ["scripts/sync-changelog.mjs"]);
  g(repo, "add", "-A");
  g(repo, "commit", "-q", "-m", "initial core");
  g(repo, "switch", "-q", "-c", "develop");
  fs.writeFileSync(path.join(repo, "core.txt"), "core v2\n");
  g(repo, "commit", "-q", "-am", "core v2");
  runReleaseScript(repo, ["--snapshot"]);
  g(repo, "remote", "add", "origin", origin);
  g(repo, "push", "-q", "origin", "master", "develop");
  return { repo, origin };
}

/** Runs the throwaway copy of release-version.mjs (no terminal: stdin is a pipe). */
function cli(repo, args) {
  return spawnSync(process.execPath, [path.join(repo, "scripts/release-version.mjs"), ...args], {
    cwd: repo,
    encoding: "utf8",
    env: CHILD_ENV,
    timeout: 30000,
  });
}

/** Runs ES module code in a child process (cwd: the throwaway repo) with `m` = the source-tree module. */
function child(cwd, body) {
  const code = [
    'import { PassThrough } from "node:stream";',
    `const m = await import(${JSON.stringify(pathToFileURL(SRC_MODULE).href)});`,
    body,
  ].join("\n");
  return spawnSync(process.execPath, ["--input-type=module", "-e", code], {
    cwd,
    encoding: "utf8",
    env: CHILD_ENV,
    timeout: 15000,
  });
}

function readReleaseFiles(repo) {
  return RELEASE_FILES.map((rel) => fs.readFileSync(path.join(repo, rel), "utf8"));
}

function releaseFilesStatus(repo) {
  return g(repo, "status", "--porcelain", "--", ...RELEASE_FILES);
}

function head(repo) {
  return g(repo, "rev-parse", "HEAD");
}

/** Asserts a refusal: exit 1, the message on stderr, nothing written, no commit. */
function assertRefused(repo, args, pattern) {
  const filesBefore = readReleaseFiles(repo);
  const headBefore = head(repo);
  const r = cli(repo, args);
  assert.equal(r.status, 1, `expected exit 1:\n${r.stdout}\n${r.stderr}`);
  assert.match(r.stderr, pattern);
  assert.deepEqual(readReleaseFiles(repo), filesBefore);
  assert.equal(head(repo), headBefore);
  return r;
}

// --- Unit: versions ----------------------------------------------------------

test("parseVersion accepts plain X.Y.Z only", () => {
  assert.deepEqual(parseVersion("1.2.3"), [1, 2, 3]);
  assert.deepEqual(parseVersion("0.10.0"), [0, 10, 0]);
  for (const bad of ["1.2", "v1.2.3", "1.2.3-rc.1", "01.2.3", "1.2.3 ", "", null, undefined]) {
    assert.equal(parseVersion(bad), null, String(bad));
  }
});

test("compareVersions and maxVersion order numerically", () => {
  assert.equal(compareVersions("0.10.0", "0.9.9"), 1);
  assert.equal(compareVersions("1.0.0", "1.0.0"), 0);
  assert.equal(compareVersions("1.2.3", "1.3.0"), -1);
  assert.throws(() => compareVersions("1.2", "1.2.3"));
  assert.equal(maxVersion(["0.1.0", null, "0.10.0", "bad", "0.9.0"]), "0.10.0");
  assert.equal(maxVersion([null, "x"]), null);
});

test("proposeVersion: patch, minor while 0.x, major from 1.x", () => {
  assert.equal(proposeVersion("0.1.0", "### Added\n- x\n"), "0.1.1");
  assert.equal(proposeVersion("0.1.0", "### Removed\n- x\n"), "0.2.0");
  assert.equal(proposeVersion("0.1.5", "### Migration\n- x\n"), "0.2.0");
  assert.equal(proposeVersion("1.2.3", "- breaking: x\n"), "2.0.0");
  assert.equal(proposeVersion("1.2.3", "### Fixed\n- x\n"), "1.2.4");
  assert.equal(hasBreakingSignal("### Fixed\n- a BREAKING change\n"), true);
  assert.equal(hasBreakingSignal("### Fixed\n- removed nothing\n"), false);
});

test("proposeVersion: non-breaking is not a breaking signal", () => {
  assert.equal(proposeVersion("0.1.0", "### Changed\n- A non-breaking change.\n"), "0.1.1");
  assert.equal(proposeVersion("0.1.0", "### Changed\n- A nonbreaking change.\n"), "0.1.1");
  assert.equal(proposeVersion("0.1.0", "### Changed\n- Non-Breaking cleanup.\n"), "0.1.1");
  assert.equal(proposeVersion("0.1.0", "### Changed\n- A breaking change.\n"), "0.2.0");
  assert.equal(proposeVersion("1.4.2", "### Changed\n- A breaking change.\n"), "2.0.0");
  assert.equal(hasBreakingSignal("- a non-breaking fix and a breaking rename\n"), true);
});

test("proposeVersion: non breaking (with a space) is not a breaking signal", () => {
  assert.equal(hasBreakingSignal("- a non breaking fix\n"), false);
  assert.equal(hasBreakingSignal("- a Non Breaking fix\n"), false);
  assert.equal(hasBreakingSignal("- breaking\n"), true);
  assert.equal(hasBreakingSignal("- a non breaking fix and a breaking rename\n"), true);
  assert.equal(proposeVersion("0.1.0", "### Changed\n- A non breaking change.\n"), "0.1.1");
});

test("tagName and parseReleaseSubject", () => {
  assert.equal(tagName("1.2.3"), "v1.2.3");
  assert.equal(parseReleaseSubject("chore(release): 1.2.3"), "1.2.3");
  assert.equal(parseReleaseSubject("chore(release): 1.2"), null);
  assert.equal(parseReleaseSubject("chore(release): v1.2.3"), null);
  assert.equal(parseReleaseSubject("chore(release): 1.2.3 extra"), null);
  assert.equal(parseReleaseSubject("chore(release): publish develop to master as a filtered snapshot"), null);
  assert.equal(parseReleaseSubject("release: develop@abc1234"), null);
});

// --- Unit: CHANGELOG and package.json ---------------------------------------

test("findUnreleased and isUnreleasedEmpty", () => {
  const text = changelogText();
  const section = findUnreleased(text);
  assert.ok(section);
  assert.ok(text.slice(section.start).startsWith("## [Unreleased]\n"));
  assert.ok(text.slice(section.end).startsWith("## [0.1.0]"));
  assert.equal(section.body, `\n${DEFAULT_UNRELEASED}\n`);
  assert.equal(isUnreleasedEmpty(section.body), false);
  assert.equal(isUnreleasedEmpty("\n### Added\n\n### Fixed\n\n"), true);
  assert.equal(findUnreleased(changelogText("", { withUnreleased: false })), null);
  const crlf = findUnreleased("# C\r\n\r\n## [Unreleased]\r\n\r\n### Added\r\n\r\n## [0.1.0] — 2026-01-01\r\n");
  assert.ok(crlf);
  assert.equal(isUnreleasedEmpty(crlf.body), true);
});

test("lastChangelogVersion ignores [Unreleased] and date-only headings", () => {
  assert.equal(lastChangelogVersion(changelogText()), "0.1.0");
  assert.equal(lastChangelogVersion("# C\n\n## [Unreleased]\n\n## Prior history\n\n## 2025-12-01\n"), null);
  assert.equal(lastChangelogVersion("## [Unreleased]\n\n## [0.3.0] — 2026-02-02\n\n## [0.2.0] — 2026-01-01\n"), "0.3.0");
});

test("moveUnreleased keeps the body byte for byte under the new em dash heading", () => {
  const text = changelogText();
  const body = findUnreleased(text).body;
  const out = moveUnreleased(text, "0.2.0", "2026-03-04");
  assert.equal((out.match(/^## \[Unreleased\]/gm) || []).length, 1);
  assert.ok(out.includes(`## [Unreleased]\n\n## [0.2.0] — 2026-03-04\n${body}## [0.1.0] — 2026-01-01`));
  assert.ok(out.includes("—"));
  // Everything outside the inserted heading is unchanged.
  assert.equal(out.replace("## [Unreleased]\n\n## [0.2.0] — 2026-03-04\n", "## [Unreleased]\n"), text);
  const newSection = findUnreleased(out);
  assert.equal(isUnreleasedEmpty(newSection.body), true);
  const crlf = "# C\r\n\r\n## [Unreleased]\r\n\r\n### Added\r\n\r\n- x\r\n";
  assert.equal(moveUnreleased(crlf, "1.0.0", "2026-03-04"), "# C\r\n\r\n## [Unreleased]\r\n\r\n## [1.0.0] — 2026-03-04\r\n\r\n### Added\r\n\r\n- x\r\n");
  assert.throws(() => moveUnreleased(text, "1.2", "2026-03-04"));
  assert.throws(() => moveUnreleased(changelogText("", { withUnreleased: false }), "1.2.3", "2026-03-04"));
});

test("bumpPackageVersion keeps the formatting", () => {
  const out = bumpPackageVersion(PACKAGE_TEXT, "0.2.0");
  assert.equal(out, PACKAGE_TEXT.replace('"version": "0.1.0"', '"version": "0.2.0"'));
  assert.equal(JSON.parse(out).version, "0.2.0");
  const tabbed = '{\n\t"name": "x",\n\t"version" : "1.0.0"\n}';
  assert.equal(bumpPackageVersion(tabbed, "1.0.1"), '{\n\t"name": "x",\n\t"version" : "1.0.1"\n}');
  assert.throws(() => bumpPackageVersion('{ "name": "x" }', "1.0.0"));
});

// --- Unit: confirm over PassThrough ------------------------------------------

function streams() {
  const output = new PassThrough();
  output.resume();
  return { input: new PassThrough(), output };
}

test("confirm: y and same-tick end resolves true", { timeout: 5000 }, async () => {
  const { input, output } = streams();
  const answer = confirm("Go?", { input, output, terminal: false });
  input.write("y\n");
  input.end();
  assert.equal(await answer, true);
});

test("confirm: end without an answer resolves false", { timeout: 5000 }, async () => {
  const { input, output } = streams();
  const answer = confirm("Go?", { input, output, terminal: false });
  input.end();
  assert.equal(await answer, false);
});

test("confirm: other answers resolve false", { timeout: 5000 }, async () => {
  const { input, output } = streams();
  const answer = confirm("Go?", { input, output, terminal: false });
  input.write("n\n");
  assert.equal(await answer, false);
});

test("confirm: Ctrl-C in terminal mode resolves false", { timeout: 5000 }, async () => {
  const { input, output } = streams();
  const answer = confirm("Go?", { input, output, terminal: true });
  input.write("\x03");
  assert.equal(await answer, false);
});

test("confirm: settles once — yes then Ctrl-C and close stays true", { timeout: 5000 }, async () => {
  const { input, output } = streams();
  const answer = confirm("Go?", { input, output, terminal: true });
  input.write("yes\r");
  input.write("\x03");
  input.end();
  assert.equal(await answer, true);
});

test("confirm: shows the question with [y/N]", { timeout: 5000 }, async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let shown = "";
  output.on("data", (chunk) => {
    shown += chunk;
  });
  const answer = confirm("Commit chore(release): 1.2.3?", { input, output, terminal: false });
  input.end("n\n");
  assert.equal(await answer, false);
  assert.match(shown, /Commit chore\(release\): 1\.2\.3\? \[y\/N\] /);
});

// --- CLI: happy path and dry run ---------------------------------------------

test("--yes commits chore(release) with exactly the three files", () => {
  const { repo } = makeRepo();
  // Other staged and modified files must stay out of the version commit.
  fs.writeFileSync(path.join(repo, "other.txt"), "staged\n");
  g(repo, "add", "other.txt");
  fs.writeFileSync(path.join(repo, "core.txt"), "modified\n");
  const parent = head(repo);

  const r = cli(repo, ["--yes"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /new version 0\.1\.1 \(proposed: patch\)/);
  assert.match(r.stdout, /git push origin develop/);
  assert.equal(g(repo, "rev-parse", "HEAD^"), parent);
  assert.equal(g(repo, "log", "-1", "--format=%s"), "chore(release): 0.1.1");
  assert.match(g(repo, "log", "-1", "--format=%b"), new RegExp(`Move the \\[Unreleased\\] entries to 0\\.1\\.1 \\(${TODAY}\\)`));
  assert.deepEqual(g(repo, "show", "--name-only", "--format=", "HEAD").split("\n").sort(), [...RELEASE_FILES].sort());
  const changelog = fs.readFileSync(path.join(repo, "CHANGELOG.md"), "utf8");
  assert.ok(changelog.includes(`## [Unreleased]\n\n## [0.1.1] — ${TODAY}\n\n${DEFAULT_UNRELEASED}\n## [0.1.0]`));
  assert.equal(JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8")).version, "0.1.1");
  run(repo, process.execPath, ["scripts/sync-changelog.mjs", "--check"]);
  assert.ok(fs.readFileSync(path.join(repo, "website/src/pages/changelog.md"), "utf8").includes(`## [0.1.1] — ${TODAY}`));
  assert.equal(releaseFilesStatus(repo), "");
  assert.match(g(repo, "status", "--porcelain"), /^A {2}other\.txt$/m);
  assert.match(g(repo, "status", "--porcelain"), /^ ?M core\.txt$/m);
});

test("--dry-run prints version, tag and heading and writes nothing", () => {
  const { repo } = makeRepo();
  const status = g(repo, "status", "--porcelain");
  const before = head(repo);
  const r = cli(repo, ["--dry-run"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /new version 0\.1\.1/);
  assert.match(r.stdout, /tag v0\.1\.1/);
  assert.ok(r.stdout.includes(`## [0.1.1] — ${TODAY}`));
  assert.match(r.stdout, /dry run — nothing written/);
  assert.match(r.stdout, /website\/src\/pages\/changelog\.md would be regenerated from CHANGELOG\.md/);
  assert.equal(g(repo, "status", "--porcelain"), status);
  assert.equal(head(repo), before);
});

test("a real run says the site changelog is regenerated, without 'would be'", () => {
  const { repo } = makeRepo();
  const r = cli(repo, ["--yes"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /website\/src\/pages\/changelog\.md regenerated from CHANGELOG\.md/);
  assert.doesNotMatch(r.stdout, /would be regenerated/);
});

test("proposal is used when no version is given (minor on Removed in 0.x)", () => {
  const { repo } = makeRepo({ changelog: changelogText("### Removed\n\n- Old flag.\n") });
  const r = cli(repo, ["--dry-run"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /new version 0\.2\.0 \(proposed: minor/);
});

test("a given greater version is used as is", () => {
  const { repo } = makeRepo();
  const r = cli(repo, ["0.5.0", "--dry-run"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /new version 0\.5\.0 \(given\)/);
});

test("a bare -- is ignored and the arguments after it are read", () => {
  const { repo } = makeRepo();
  const r = cli(repo, ["--", "0.5.0", "--dry-run"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /new version 0\.5\.0 \(given\)/);
  assert.match(r.stdout, /dry run — nothing written/);
});

// --- CLI: refusals -----------------------------------------------------------

test("refuses on master", () => {
  const { repo } = makeRepo();
  g(repo, "switch", "-q", "master");
  assertRefused(repo, ["--dry-run"], /you are on 'master'/);
});

test("refuses on a detached HEAD", () => {
  const { repo } = makeRepo();
  g(repo, "switch", "-q", "--detach");
  assertRefused(repo, ["--dry-run"], /HEAD is detached/);
});

test("refuses a dirty CHANGELOG.md and names it", () => {
  const { repo } = makeRepo();
  fs.appendFileSync(path.join(repo, "CHANGELOG.md"), "\nlocal edit\n");
  assertRefused(repo, ["--yes"], /uncommitted changes in CHANGELOG\.md\b/);
});

test("refuses a dirty package.json and names it", () => {
  const { repo } = makeRepo();
  fs.appendFileSync(path.join(repo, "package.json"), "\n");
  assertRefused(repo, ["--yes"], /uncommitted changes in package\.json\b/);
});

test("refuses a CHANGELOG.md without [Unreleased]", () => {
  const { repo } = makeRepo({ changelog: changelogText("", { withUnreleased: false }) });
  assertRefused(repo, ["--yes"], /no "## \[Unreleased\]" heading/);
});

test("refuses an empty [Unreleased] (headings only)", () => {
  const { repo } = makeRepo({ changelog: changelogText("### Added\n\n### Fixed\n") });
  assertRefused(repo, ["--yes"], /\[Unreleased\] in CHANGELOG\.md has no entries/);
});

test("refuses a version that is not plain X.Y.Z and never falls back to the proposal", () => {
  const { repo } = makeRepo();
  for (const bad of ["1.2", "v1.2.3", "1.2.3-rc.1"]) {
    const r = assertRefused(repo, [bad, "--yes"], /is not a plain X\.Y\.Z version/);
    assert.doesNotMatch(r.stdout, /new version/);
  }
});

test("refuses a version equal to the last and names where it came from", () => {
  const { repo } = makeRepo();
  const r = assertRefused(repo, ["0.1.0", "--yes"], /0\.1\.0 is not greater than the last version 0\.1\.0 \(from CHANGELOG\.md heading, package\.json\)/);
  assert.doesNotMatch(r.stdout, /new version/);
});

test("refuses a version lower than the last", () => {
  const { repo } = makeRepo();
  const r = assertRefused(repo, ["0.0.9", "--yes"], /0\.0\.9 is not greater than the last version 0\.1\.0/);
  assert.doesNotMatch(r.stdout, /0\.1\.1/);
});

test("the last version comes from a higher tag", () => {
  const { repo } = makeRepo();
  g(repo, "tag", "-a", "v0.3.0", "-m", "Release 0.3.0");
  assertRefused(repo, ["0.2.0", "--yes"], /0\.2\.0 is not greater than the last version 0\.3\.0 \(from local tag v0\.3\.0\)/);
  const r = cli(repo, ["--dry-run"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /new version 0\.3\.1 \(proposed: patch\)/);
});

test("refuses when the tag exists only locally", () => {
  const { repo } = makeRepo();
  g(repo, "tag", "-a", "v0.2.0", "-m", "Release 0.2.0");
  assertRefused(repo, ["0.2.0", "--yes"], /tag v0\.2\.0 already exists locally/);
});

test("refuses when the tag exists only on origin", () => {
  const { repo } = makeRepo();
  g(repo, "tag", "-a", "v0.2.0", "-m", "Release 0.2.0");
  g(repo, "push", "-q", "origin", "refs/tags/v0.2.0");
  g(repo, "tag", "-d", "v0.2.0");
  assertRefused(repo, ["0.2.0", "--yes"], /tag v0\.2\.0 already exists on origin/);
});

test("stops when the tags on origin cannot be read", () => {
  const { repo } = makeRepo();
  g(repo, "remote", "set-url", "origin", path.join(tmpRoot, "missing-origin.git"));
  assertRefused(repo, ["--dry-run"], /git ls-remote --tags origin failed/);
});

// --- CLI and child process: stops without a commit ---------------------------

test("no terminal without --yes refuses before writing", () => {
  const { repo } = makeRepo();
  const r = assertRefused(repo, [], /no terminal to ask in; re-run with --yes/);
  assert.equal(releaseFilesStatus(repo), "");
  assert.ok(!r.stderr.includes(RESTORED));
});

test("declined confirm restores the three files (writeAndCommit in a child process)", () => {
  const { repo } = makeRepo();
  const files = readReleaseFiles(repo);
  const before = head(repo);
  const r = child(
    repo,
    `const n = process.listenerCount("SIGINT");
const ok = await m.writeAndCommit({ root: ${JSON.stringify(repo)}, version: "0.1.1", date: "2026-01-02", confirm: async () => false });
console.log("result=" + ok + " sigint=" + n + "/" + process.listenerCount("SIGINT"));`,
  );
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /result=false sigint=0\/0/);
  assert.ok(r.stderr.includes(RESTORED), r.stderr);
  assert.equal(releaseFilesStatus(repo), "");
  assert.deepEqual(readReleaseFiles(repo), files);
  assert.equal(head(repo), before);
});

test("yes then close commits once with the real confirm (child process)", () => {
  const { repo } = makeRepo();
  const before = head(repo);
  const r = child(
    repo,
    `const ok = await m.writeAndCommit({
  root: ${JSON.stringify(repo)},
  version: "0.1.1",
  date: "2026-01-02",
  confirm: (question) => {
    const input = new PassThrough();
    const output = new PassThrough();
    output.resume();
    const answer = m.confirm(question, { input, output, terminal: false });
    input.write("y\\n");
    input.end();
    return answer;
  },
});
console.log("result=" + ok);`,
  );
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /result=true/);
  assert.ok(!r.stderr.includes(RESTORED), r.stderr);
  assert.equal(g(repo, "rev-list", "--count", `${before}..HEAD`), "1");
  assert.equal(g(repo, "log", "-1", "--format=%s"), "chore(release): 0.1.1");
  assert.equal(releaseFilesStatus(repo), "");
  assert.ok(fs.readFileSync(path.join(repo, "CHANGELOG.md"), "utf8").includes("## [0.1.1] — 2026-01-02"));
});

test("writeAndCommit refuses a root that is a subfolder or not a git repository", () => {
  const { repo } = makeRepo();
  const files = readReleaseFiles(repo);
  const sub = child(
    repo,
    `try {
  await m.writeAndCommit({ root: ${JSON.stringify(path.join(repo, "scripts"))}, version: "0.1.1", date: "2026-01-02", confirm: async () => true });
  console.log("wrote");
} catch (err) { console.log("refused: " + err.message); }`,
  );
  assert.match(sub.stdout, /refused: .*not the top level of a git repository/);
  assert.deepEqual(readReleaseFiles(repo), files);
  assert.equal(g(repo, "status", "--porcelain"), "");

  const plain = fs.mkdtempSync(path.join(tmpRoot, "plain-"));
  fs.writeFileSync(path.join(plain, "CHANGELOG.md"), changelogText());
  fs.writeFileSync(path.join(plain, "package.json"), PACKAGE_TEXT);
  const outside = child(
    plain,
    `try {
  await m.writeAndCommit({ root: ${JSON.stringify(plain)}, version: "0.1.1", date: "2026-01-02", confirm: async () => true });
  console.log("wrote");
} catch (err) { console.log("refused: " + err.message); }`,
  );
  assert.match(outside.stdout, /refused: .*not the top level of a git repository/);
  assert.equal(fs.readFileSync(path.join(plain, "CHANGELOG.md"), "utf8"), changelogText());
  assert.equal(fs.readFileSync(path.join(plain, "package.json"), "utf8"), PACKAGE_TEXT);
  assert.deepEqual(fs.readdirSync(plain).sort(), ["CHANGELOG.md", "package.json"]);
});

test("failed commit (pre-commit hook) restores the three files", () => {
  const { repo } = makeRepo();
  fs.mkdirSync(path.join(repo, ".githooks"));
  fs.writeFileSync(path.join(repo, ".githooks/pre-commit"), '#!/bin/sh\necho "hook refused" >&2\nexit 1\n', { mode: 0o755 });
  g(repo, "config", "core.hooksPath", ".githooks");
  const files = readReleaseFiles(repo);
  const before = head(repo);
  const r = cli(repo, ["--yes"]);
  assert.equal(r.status, 1, r.stdout);
  assert.ok(r.stderr.includes(RESTORED), r.stderr);
  assert.match(r.stderr, /git commit failed/);
  assert.equal(releaseFilesStatus(repo), "");
  assert.deepEqual(readReleaseFiles(repo), files);
  assert.equal(head(repo), before);
});

test("failed sync-changelog restores the three files", () => {
  const { repo } = makeRepo();
  fs.writeFileSync(path.join(repo, "scripts/sync-changelog.mjs"), 'console.error("sync broke"); process.exit(1);\n');
  g(repo, "commit", "-q", "-am", "break sync");
  const files = readReleaseFiles(repo);
  const before = head(repo);
  const r = cli(repo, ["--yes"]);
  assert.equal(r.status, 1, r.stdout);
  assert.ok(r.stderr.includes(RESTORED), r.stderr);
  assert.match(r.stderr, /sync-changelog\.mjs failed/);
  assert.equal(releaseFilesStatus(repo), "");
  assert.deepEqual(readReleaseFiles(repo), files);
  assert.equal(head(repo), before);
});
