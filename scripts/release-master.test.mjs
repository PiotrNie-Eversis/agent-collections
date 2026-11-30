/**
 * Tests for the version tag step of scripts/release-master.mjs.
 *
 * Unit tests run versionsInPreview(), summarizePreview() and statusLinesOnly()
 * on sample outputs of release-to-master.sh. CLI tests run
 * copies of release-master.mjs, release-version.mjs, release-to-master.sh and
 * sync-changelog.mjs as child processes in throwaway git repositories under
 * the OS temp dir, each with a bare repository as origin (no network, no
 * terminal: non-dry runs pass --yes). The version commits are made with the
 * real release-version.mjs. Copy mode needs git 2.40 or later.
 *
 * Run: node --test scripts/release-master.test.mjs
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { statusLinesOnly, summarizePreview, versionsInPreview } from "./release-master.mjs";
import { parseReleaseSubject } from "./release-version.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, "..");

// Child processes and git calls run without inherited GIT_* variables (GIT_DIR,
// GIT_INDEX_FILE, GIT_WORK_TREE, ...), so a run from inside a git hook or with
// those set cannot point git at another repository.
const CHILD_ENV = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
const RELEASE_FILES = ["CHANGELOG.md", "package.json", "website/src/pages/changelog.md"];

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

const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "release-master-")));
after(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  assert.deepEqual(realRepoState(), REAL_BEFORE, "the real repository changed during the tests");
});

const CHANGELOG = [
  "# Changelog",
  "",
  "## [Unreleased]",
  "",
  "### Added",
  "",
  "- **New report (PROJ-123)** — a new report.",
  "",
  "## [0.1.0] — 2026-01-01",
  "",
  "### Added",
  "",
  "- First release.",
  "",
].join("\n");

const PACKAGE_TEXT = '{\n  "name": "proj",\n  "version": "0.1.0",\n  "private": true\n}\n';

/** Runs a command and fails the test on a non-zero exit. */
function run(cwd, cmd, args) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", env: CHILD_ENV });
  assert.equal(r.status, 0, `${cmd} ${args.join(" ")} failed:\n${r.stderr}${r.stdout}`);
  return r.stdout.trim();
}

const g = (cwd, ...args) => run(cwd, "git", args);

/**
 * Creates a throwaway repository with a bare origin: master with the core
 * files, develop with one more core commit, a snapshot base on master, both
 * branches pushed. [Unreleased] has one entry. Returns { repo, origin }.
 */
function makeRepo() {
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
    "scripts/sync-changelog.mjs",
    "scripts/release-version.mjs",
    "scripts/release-master.mjs",
  ]) {
    fs.copyFileSync(path.join(SRC_ROOT, rel), path.join(repo, rel));
  }
  fs.writeFileSync(path.join(repo, "CHANGELOG.md"), CHANGELOG);
  fs.writeFileSync(path.join(repo, "package.json"), PACKAGE_TEXT);
  fs.writeFileSync(path.join(repo, "core.txt"), "core v1\n");
  run(repo, process.execPath, ["scripts/sync-changelog.mjs"]);
  g(repo, "add", "-A");
  g(repo, "commit", "-q", "-m", "initial core");
  g(repo, "switch", "-q", "-c", "develop");
  fs.writeFileSync(path.join(repo, "core.txt"), "core v2\n");
  g(repo, "commit", "-q", "-am", "core v2");
  run(repo, "bash", ["scripts/release-to-master.sh", "--snapshot"]);
  g(repo, "remote", "add", "origin", origin);
  g(repo, "push", "-q", "origin", "master", "develop");
  return { repo, origin };
}

/** Commits a core change on develop. */
function coreCommit(repo, text, subject = `core: ${text}`) {
  fs.writeFileSync(path.join(repo, "core.txt"), `${text}\n`);
  g(repo, "commit", "-q", "-am", subject);
}

/** Adds an [Unreleased] entry and commits it on develop. */
function addUnreleasedEntry(repo, entry) {
  const file = path.join(repo, "CHANGELOG.md");
  const text = fs.readFileSync(file, "utf8").replace("## [Unreleased]\n\n", `## [Unreleased]\n\n### Fixed\n\n- ${entry}\n\n`);
  fs.writeFileSync(file, text);
  run(repo, process.execPath, ["scripts/sync-changelog.mjs"]);
  g(repo, "commit", "-q", "-am", `docs: changelog entry ${entry}`);
}

/** Makes a version commit with the real release-version.mjs; returns its sha. */
function makeVersion(repo, version) {
  run(repo, process.execPath, ["scripts/release-version.mjs", version, "--yes"]);
  assert.equal(g(repo, "log", "-1", "--format=%s"), `chore(release): ${version}`);
  return g(repo, "rev-parse", "HEAD");
}

/** Runs the throwaway copy of release-master.mjs (no terminal: stdin is a pipe). */
function releaseMaster(repo, args) {
  return spawnSync(process.execPath, [path.join(repo, "scripts/release-master.mjs"), ...args], {
    cwd: repo,
    encoding: "utf8",
    env: CHILD_ENV,
    timeout: 60000,
  });
}

const rev = (repo, ref) => g(repo, "rev-parse", ref);
const remoteTag = (repo, tag) => g(repo, "ls-remote", "--tags", "origin", `refs/tags/${tag}`);
const localTag = (repo, tag) =>
  spawnSync("git", ["rev-parse", "--verify", "--quiet", `refs/tags/${tag}`], { cwd: repo, encoding: "utf8", env: CHILD_ENV }).status === 0;

// --- Unit --------------------------------------------------------------------

test("versionsInPreview lists only copied chore(release): X.Y.Z commits", () => {
  const preview = [
    "release-to-master: develop@abc1234 → master (copy mode, base develop@1111111 from release 2222222):",
    "  skip (work-only) 3333333 docs(proj-123): record plan",
    "  copy 4444444 feat: new report",
    "  copy 5555555 chore(release): 1.2.3",
    "  copy 6666666 chore(release): publish develop to master as a filtered snapshot",
    "  skip (empty) 7777777 chore(release): 9.9.9",
    "  copy 8888888 release: develop@abc1234",
    "  copy 9999999 chore(release): 1.2",
    "  copy aaaaaaa chore(release): 1.3.0",
    "release-to-master: dry run — 6 commit(s) would be copied; nothing written.",
  ].join("\n");
  assert.deepEqual(versionsInPreview(preview), [
    { short: "5555555", version: "1.2.3" },
    { short: "aaaaaaa", version: "1.3.0" },
  ]);
  assert.deepEqual(versionsInPreview("release-to-master: nothing to release — 'master' already has every core commit.\n"), []);
  assert.equal(parseReleaseSubject("chore(release): publish develop to master as a filtered snapshot"), null);
});

const COPY_HEADING = "release-to-master: develop@abc1234 → master (copy mode, base develop@1111111 from release 2222222):";

test("summarizePreview keeps the copy lines and replaces the skip lines with one count line", () => {
  const preview = [
    COPY_HEADING,
    "  skip (work-only) 3333333 docs: record plan",
    "  copy 4444444 feat: new report",
    "  skip (already on master) 6666666 fix: already there",
    "  skip (work-only) 7777777 docs: record review",
    "  skip (empty) 8888888 chore: nothing",
    "  copy 5555555 chore(release): 1.2.3",
    "release-to-master: dry run — 2 commit(s) would be copied; nothing written.",
    "",
  ].join("\n");
  assert.equal(
    summarizePreview(preview),
    [
      COPY_HEADING,
      "  copy 4444444 feat: new report",
      "  copy 5555555 chore(release): 1.2.3",
      "  skipped 4 commit(s): 2 work-only, 1 already on master, 1 empty (--verbose lists them)",
      "release-to-master: dry run — 2 commit(s) would be copied; nothing written.",
      "",
    ].join("\n"),
  );
});

test("summarizePreview adds no line when nothing was skipped", () => {
  const preview = [
    COPY_HEADING,
    "  copy 4444444 feat: new report",
    "release-to-master: dry run — 1 commit(s) would be copied; nothing written.",
    "",
  ].join("\n");
  assert.equal(summarizePreview(preview), preview);
  const snapshot = [
    "release-to-master: develop@abc1234 → master (changes vs current master):",
    " core.txt | 2 +-",
    " 1 file changed, 1 insertion(+), 1 deletion(-)",
    "release-to-master: dry run — nothing written.",
    "",
  ].join("\n");
  assert.equal(summarizePreview(snapshot), snapshot);
});

test("summarizePreview: only skips, then nothing to release", () => {
  const preview = [
    COPY_HEADING,
    "  skip (work-only) 3333333 docs: record plan",
    "  skip (work-only) 7777777 docs: record review",
    "release-to-master: nothing to release — 'master' already has every core commit of develop@abc1234.",
    "",
  ].join("\n");
  assert.equal(
    summarizePreview(preview),
    [
      COPY_HEADING,
      "  skipped 2 commit(s): 2 work-only (--verbose lists them)",
      "release-to-master: nothing to release — 'master' already has every core commit of develop@abc1234.",
      "",
    ].join("\n"),
  );
});

test("summarizePreview puts the count line at the end when no line follows the list", () => {
  // A stopped preview: the list ends the stdout (the stop is on stderr).
  const preview = [COPY_HEADING, "  copy 4444444 feat: new report", "  skip (work-only) 3333333 docs: record plan", ""].join("\n");
  assert.equal(
    summarizePreview(preview),
    [COPY_HEADING, "  copy 4444444 feat: new report", "  skipped 1 commit(s): 1 work-only (--verbose lists them)", ""].join("\n"),
  );
  assert.equal(
    summarizePreview(`${COPY_HEADING}\n  skip (empty) 8888888 chore: nothing`),
    `${COPY_HEADING}\n  skipped 1 commit(s): 1 empty (--verbose lists them)`,
  );
});

test("statusLinesOnly keeps the status lines of a copy and of a snapshot run", () => {
  const copy = [
    COPY_HEADING,
    "  skip (work-only) 3333333 docs: record plan",
    "  copy 4444444 feat: new report",
    "release-to-master: master is now 9999999 (1 commit(s) copied from develop@abc1234).",
    "Review:  git log --stat 111111111111..master",
    "Publish: git push origin master",
    "",
  ].join("\n");
  assert.equal(
    statusLinesOnly(copy),
    [
      "release-to-master: master is now 9999999 (1 commit(s) copied from develop@abc1234).",
      "Review:  git log --stat 111111111111..master",
      "Publish: git push origin master",
      "",
    ].join("\n"),
  );
  const snapshot = [
    "release-to-master: develop@abc1234 → master (changes vs current master):",
    " core.txt | 2 +-",
    " 1 file changed, 1 insertion(+), 1 deletion(-)",
    "release-to-master: master is now 9999999 (release: develop@abc1234).",
    "Review:  git show --stat master",
    "Publish: git push origin master",
    "",
  ].join("\n");
  assert.equal(
    statusLinesOnly(snapshot),
    [
      "release-to-master: master is now 9999999 (release: develop@abc1234).",
      "Review:  git show --stat master",
      "Publish: git push origin master",
      "",
    ].join("\n"),
  );
  // Only the exact heading forms are dropped, not any line ending in ":".
  assert.equal(statusLinesOnly("release-to-master: something else:\n"), "release-to-master: something else:\n");
  assert.equal(statusLinesOnly(""), "");
});

// --- CLI ---------------------------------------------------------------------

test("(a) copy mode --yes tags the copied version commit and pushes the tag", () => {
  const { repo } = makeRepo();
  const versionCommit = makeVersion(repo, "0.1.1");
  g(repo, "push", "-q", "origin", "develop");

  const r = releaseMaster(repo, ["--yes"]);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.equal(g(repo, "cat-file", "-t", "v0.1.1"), "tag");
  const tagged = rev(repo, "v0.1.1^{commit}");
  assert.equal(g(repo, "log", "-1", "--format=%s", tagged), "chore(release): 0.1.1");
  assert.match(g(repo, "log", "-1", "--format=%B", tagged), new RegExp(`\\(cherry picked from commit ${versionCommit}\\)$`));
  assert.equal(g(repo, "merge-base", "--is-ancestor", tagged, "master"), "");
  assert.equal(g(repo, "tag", "-l", "--format=%(contents:subject)", "v0.1.1"), "Agent Collections 0.1.1");
  assert.match(remoteTag(repo, "v0.1.1"), /refs\/tags\/v0\.1\.1$/);
  assert.equal(rev(repo, "master"), rev(repo, "origin/master"));
  assert.match(r.stdout, /v0\.1\.1 created on [0-9a-f]+ and pushed/);
});

test("(b) --dry-run prints the tag it would make and writes nothing", () => {
  const { repo } = makeRepo();
  const versionCommit = makeVersion(repo, "0.1.1");
  g(repo, "push", "-q", "origin", "develop");
  const master = rev(repo, "master");

  const r = releaseMaster(repo, ["--dry-run"]);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.ok(r.stdout.includes(`would tag v0.1.1 on the copy of ${g(repo, "rev-parse", "--short", versionCommit)}`), r.stdout);
  assert.equal(localTag(repo, "v0.1.1"), false);
  assert.equal(remoteTag(repo, "v0.1.1"), "");
  assert.equal(rev(repo, "master"), master);
  assert.doesNotMatch(r.stdout, /reminder/);
});

test("(c) a tag already on origin stops during the preview, before the copy", () => {
  const { repo } = makeRepo();
  makeVersion(repo, "0.1.1");
  g(repo, "push", "-q", "origin", "develop");
  // Someone else already published v0.1.1.
  g(repo, "tag", "-a", "v0.1.1", "-m", "Agent Collections 0.1.1", "master");
  g(repo, "push", "-q", "origin", "refs/tags/v0.1.1");
  g(repo, "tag", "-d", "v0.1.1");
  const master = rev(repo, "master");
  const originMaster = g(repo, "ls-remote", "origin", "refs/heads/master").split(/\s/)[0];

  for (const args of [["--yes"], ["--dry-run"]]) {
    const r = releaseMaster(repo, args);
    assert.equal(r.status, 1, `${args}: ${r.stdout}\n${r.stderr}`);
    // git fetch in release-master follows the tag, so it may be local too by now.
    assert.match(r.stderr, /tag v0\.1\.1 already exists (locally and )?on origin/);
    assert.doesNotMatch(r.stdout, /would tag/);
    assert.equal(rev(repo, "master"), master);
    assert.equal(g(repo, "ls-remote", "origin", "refs/heads/master").split(/\s/)[0], originMaster);
  }
});

test("(d) unreleased entries without a version commit print a reminder and do not stop", () => {
  const { repo } = makeRepo();
  coreCommit(repo, "core v3");
  g(repo, "push", "-q", "origin", "develop");

  const dry = releaseMaster(repo, ["--dry-run"]);
  assert.equal(dry.status, 0, `${dry.stdout}\n${dry.stderr}`);
  assert.match(dry.stdout, /release-master: reminder: .*npm run release:version/);

  const r = releaseMaster(repo, ["--yes"]);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /release-master: reminder: .*npm run release:version/);
  assert.equal(g(repo, "show", "master:core.txt"), "core v3");
  assert.equal(g(repo, "tag", "-l"), "");
});

test("(e) --snapshot --yes tags the new snapshot commit", () => {
  const { repo } = makeRepo();
  makeVersion(repo, "0.1.1");
  g(repo, "push", "-q", "origin", "develop");

  const r = releaseMaster(repo, ["--snapshot", "--yes"]);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.equal(g(repo, "cat-file", "-t", "v0.1.1"), "tag");
  assert.equal(rev(repo, "v0.1.1^{commit}"), rev(repo, "master"));
  assert.match(g(repo, "log", "-1", "--format=%s", "master"), /^release: develop@/);
  assert.match(remoteTag(repo, "v0.1.1"), /refs\/tags\/v0\.1\.1$/);
});

test("(e2) snapshot range starts at the previous snapshot base (body line)", () => {
  const { repo } = makeRepo();
  makeVersion(repo, "0.1.1");
  // A snapshot base after the 0.1.1 commit, made without the tag step.
  run(repo, "bash", ["scripts/release-to-master.sh", "--snapshot"]);
  addUnreleasedEntry(repo, "Another fix.");
  makeVersion(repo, "0.1.2");
  g(repo, "push", "-q", "origin", "master", "develop");

  const r = releaseMaster(repo, ["--snapshot", "--dry-run"]);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /would tag v0\.1\.2 on the new snapshot commit/);
  assert.doesNotMatch(r.stdout, /0\.1\.1/);
});

test("(e2) snapshot base without a body line falls back to the sha in its subject", () => {
  const { repo } = makeRepo();
  const v1 = makeVersion(repo, "0.1.1");
  // Replace the latest base with one whose message has only the subject.
  const parent = rev(repo, "master");
  run(repo, "bash", ["scripts/release-to-master.sh", "--snapshot"]);
  const tree = rev(repo, "master^{tree}");
  const base = g(repo, "commit-tree", tree, "-p", parent, "-m", `release: develop@${g(repo, "rev-parse", "--short", v1)}`);
  g(repo, "update-ref", "refs/heads/master", base);
  assert.doesNotMatch(g(repo, "log", "-1", "--format=%B", "master"), /Snapshot of develop/);
  addUnreleasedEntry(repo, "Another fix.");
  makeVersion(repo, "0.1.2");
  g(repo, "push", "-q", "origin", "master", "develop");

  const r = releaseMaster(repo, ["--snapshot", "--dry-run"]);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /would tag v0\.1\.2 on the new snapshot commit/);
  assert.doesNotMatch(r.stdout, /0\.1\.1/);
});

test("(e2) a chore(release) subject that is not a version is not a version commit", () => {
  const { repo } = makeRepo();
  coreCommit(repo, "core v3", "chore(release): publish develop to master as a filtered snapshot");
  g(repo, "push", "-q", "origin", "develop");

  const r = releaseMaster(repo, ["--snapshot", "--dry-run"]);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.doesNotMatch(r.stdout, /would tag/);
  assert.equal(parseReleaseSubject("chore(release): publish develop to master as a filtered snapshot"), null);

  const copy = releaseMaster(repo, ["--dry-run"]);
  assert.equal(copy.status, 0, `${copy.stdout}\n${copy.stderr}`);
  assert.match(copy.stdout, /copy [0-9a-f]+ chore\(release\): publish develop/);
  assert.doesNotMatch(copy.stdout, /would tag/);
});

test("(f) no terminal without --yes refuses as before", () => {
  const { repo } = makeRepo();
  makeVersion(repo, "0.1.1");
  g(repo, "push", "-q", "origin", "develop");
  const master = rev(repo, "master");

  const r = releaseMaster(repo, []);
  assert.equal(r.status, 1, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stderr, /no terminal to ask in; re-run with --yes/);
  assert.equal(rev(repo, "master"), master);
  assert.equal(localTag(repo, "v0.1.1"), false);
  assert.equal(remoteTag(repo, "v0.1.1"), "");
});

test("(e3) --snapshot offers no tag for a version lower than an existing tag", () => {
  const { repo } = makeRepo();
  makeVersion(repo, "0.2.0");
  // 0.2.0 reaches master as a copy without a tag; v0.3.0 is tagged elsewhere.
  run(repo, "bash", ["scripts/release-to-master.sh"]);
  g(repo, "tag", "-a", "v0.3.0", "-m", "Agent Collections 0.3.0", "master");
  g(repo, "push", "-q", "origin", "master", "develop", "refs/tags/v0.3.0");
  coreCommit(repo, "core v3");
  g(repo, "push", "-q", "origin", "develop");

  const dry = releaseMaster(repo, ["--snapshot", "--dry-run"]);
  assert.equal(dry.status, 0, `${dry.stdout}\n${dry.stderr}`);
  assert.doesNotMatch(dry.stdout, /would tag/);
  assert.match(dry.stdout, /version 0\.2\.0 without a tag, but v0\.3\.0 already exists and is not lower; no tag is offered/);
  assert.match(dry.stdout, /git tag -a v0\.2\.0 -m "Agent Collections 0\.2\.0" /);
  assert.match(dry.stdout, /git push origin refs\/tags\/v0\.2\.0/);

  const r = releaseMaster(repo, ["--snapshot", "--yes"]);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(g(repo, "log", "-1", "--format=%s", "master"), /^release: develop@/);
  assert.ok(r.stdout.includes(`git tag -a v0.2.0 -m "Agent Collections 0.2.0" ${rev(repo, "master")}`), r.stdout);
  assert.equal(localTag(repo, "v0.2.0"), false);
  assert.equal(remoteTag(repo, "v0.2.0"), "");
  assert.equal(rev(repo, "master"), rev(repo, "origin/master"));
});

test("(g) origin unreadable after the master push stops with the manual tag commands", () => {
  const { repo, origin } = makeRepo();
  makeVersion(repo, "0.1.1");
  g(repo, "push", "-q", "origin", "develop");
  // Reads of origin (ls-remote, fetch) fail once master has been pushed: a
  // post-receive hook in the bare origin writes a marker, and the
  // upload-pack wrapper used for reads refuses while it exists.
  const marker = path.join(path.dirname(origin), "unreachable");
  const hook = path.join(origin, "hooks/post-receive");
  fs.writeFileSync(hook, `#!/bin/sh\nwhile read old new ref; do [ "$ref" = refs/heads/master ] && touch '${marker}'; done\nexit 0\n`, { mode: 0o755 });
  const wrapper = path.join(path.dirname(origin), "upload-pack.sh");
  fs.writeFileSync(wrapper, `#!/bin/sh\nif [ -f '${marker}' ]; then echo "origin unreachable" >&2; exit 1; fi\nexec git-upload-pack "$@"\n`, { mode: 0o755 });
  g(repo, "config", "remote.origin.uploadpack", wrapper);

  const r = releaseMaster(repo, ["--yes"]);
  assert.equal(r.status, 1, `${r.stdout}\n${r.stderr}`);
  assert.ok(fs.existsSync(marker), "master push did not reach origin");
  const copy = rev(repo, "master");
  assert.match(r.stderr, /'master' is already pushed, but the tag check failed: git ls-remote --tags origin failed/);
  assert.ok(r.stderr.includes(`git tag -a v0.1.1 -m "Agent Collections 0.1.1" ${copy}`), r.stderr);
  assert.match(r.stderr, /git push origin refs\/tags\/v0\.1\.1/);
  assert.equal(localTag(repo, "v0.1.1"), false);
});

test("a bare -- is ignored and the options after it are read", () => {
  const { repo } = makeRepo();
  coreCommit(repo, "core v3");
  g(repo, "push", "-q", "origin", "develop");
  const master = rev(repo, "master");

  const r = releaseMaster(repo, ["--", "--dry-run"]);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /dry run — 1 commit\(s\) would be copied; nothing written/);
  assert.equal(rev(repo, "master"), master);

  const help = releaseMaster(repo, ["--", "--help"]);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /--verbose/);
});

test("a failed tag lookup in the copy-mode preview stops with 'Nothing written.'", () => {
  const { repo, origin } = makeRepo();
  makeVersion(repo, "0.1.1");
  g(repo, "push", "-q", "origin", "develop");
  assert.equal(g(repo, "ls-remote", "--tags", "origin"), "");
  // The first read of origin (git fetch) passes; every later read fails.
  const counter = path.join(path.dirname(origin), "reads");
  const wrapper = path.join(path.dirname(origin), "upload-pack.sh");
  fs.writeFileSync(
    wrapper,
    `#!/bin/sh\necho x >> '${counter}'\nif [ "$(wc -l < '${counter}')" -gt 1 ]; then echo "origin unreachable" >&2; exit 1; fi\nexec git-upload-pack "$@"\n`,
    { mode: 0o755 },
  );
  g(repo, "config", "remote.origin.uploadpack", wrapper);
  const master = rev(repo, "master");

  const r = releaseMaster(repo, ["--yes"]);
  assert.equal(r.status, 1, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /release-to-master: develop@[0-9a-f]+ → master \(copy mode, /);
  assert.match(r.stderr, /git ls-remote --tags origin failed; cannot check whether v0\.1\.1 exists on origin\. Nothing written\./);
  assert.doesNotMatch(r.stderr, /Nothing tagged/);
  assert.equal(rev(repo, "master"), master);
  assert.equal(localTag(repo, "v0.1.1"), false);
});

/** Commits a work-only file under docs/specs/ on develop. */
function workOnlyCommit(repo, name) {
  fs.mkdirSync(path.join(repo, "docs/specs/demo"), { recursive: true });
  fs.writeFileSync(path.join(repo, "docs/specs/demo", name), `${name}\n`);
  g(repo, "add", "docs/specs");
  g(repo, "commit", "-q", "-m", `docs: ${name}`);
}

test("the preview shows a skipped count, --verbose the full list, and the list is shown once", () => {
  const { repo } = makeRepo();
  workOnlyCommit(repo, "plan.md");
  coreCommit(repo, "core v3");
  workOnlyCommit(repo, "review.md");
  coreCommit(repo, "core v4");
  g(repo, "push", "-q", "origin", "develop");

  const dry = releaseMaster(repo, ["--dry-run"]);
  assert.equal(dry.status, 0, `${dry.stdout}\n${dry.stderr}`);
  assert.doesNotMatch(dry.stdout, /skip \(work-only\)/);
  assert.match(dry.stdout, /^ {2}skipped 2 commit\(s\): 2 work-only \(--verbose lists them\)$/m);
  assert.equal(dry.stdout.match(/^ {2}copy [0-9a-f]+ core: core v[34]$/gm).length, 2);

  const verbose = releaseMaster(repo, ["--dry-run", "--verbose"]);
  assert.equal(verbose.status, 0, `${verbose.stdout}\n${verbose.stderr}`);
  assert.equal(verbose.stdout.match(/^ {2}skip \(work-only\) [0-9a-f]+ docs: /gm).length, 2);
  assert.doesNotMatch(verbose.stdout, /skipped 2 commit\(s\)/);
  // --verbose shows the script's own dry-run output whole and unchanged, as one block.
  const script = spawnSync("bash", ["scripts/release-to-master.sh", "--dry-run"], { cwd: repo, encoding: "utf8", env: CHILD_ENV });
  assert.equal(script.status, 0, `${script.stdout}\n${script.stderr}`);
  assert.ok(script.stdout.trim().length > 0, "the script printed nothing");
  assert.ok(verbose.stdout.includes(script.stdout), `script output not shown verbatim:\n--- script ---\n${script.stdout}\n--- release-master ---\n${verbose.stdout}`);

  const r = releaseMaster(repo, ["--yes"]);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  for (const subject of ["core v3", "core v4"]) {
    const short = g(repo, "rev-parse", "--short", g(repo, "log", "-1", "--format=%H", `--grep=^core: ${subject}$`, "develop"));
    assert.equal(r.stdout.split("\n").filter((line) => line === `  copy ${short} core: ${subject}`).length, 1, r.stdout);
  }
  assert.equal(r.stdout.match(/→ master \(copy mode, /g).length, 1, r.stdout);
  assert.match(r.stdout, /^release-to-master: master is now [0-9a-f]+ \(2 commit\(s\) copied from develop@/m);
  assert.match(r.stdout, /^Review: {2}git log --stat /m);
  assert.match(r.stdout, /^Publish: git push origin master$/m);
  assert.equal(g(repo, "show", "master:core.txt"), "core v4");
});
