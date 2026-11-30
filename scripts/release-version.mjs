#!/usr/bin/env node
/**
 * release-version.mjs — make a version on develop before releasing to master.
 *
 * The version step of the release process. It turns the "## [Unreleased]"
 * entries of CHANGELOG.md into a dated version and records it in one commit
 * that scripts/release-master.mjs later copies to master and tags:
 *
 *   1. refuse to run on master or on a detached HEAD (note on any branch
 *      other than develop);
 *   2. refuse when CHANGELOG.md, package.json or website/src/pages/changelog.md
 *      has uncommitted changes;
 *   3. refuse when CHANGELOG.md has no "## [Unreleased]" heading, or when that
 *      section holds nothing besides "###" headings and blank lines;
 *   4. find the last version: the highest of the top "## [X.Y.Z]" heading in
 *      CHANGELOG.md, the root package.json version and the plain vX.Y.Z tags
 *      (local and on origin);
 *   5. take the given version (plain X.Y.Z, no tag vX.Y.Z yet, greater than
 *      the last version — otherwise stop) or propose one: minor while the
 *      version is 0.x, major from 1.x on, when [Unreleased] has a
 *      "### Migration" or "### Removed" heading or the word "breaking"
 *      (not "non-breaking", "nonbreaking" or "non breaking");
 *      otherwise patch;
 *   6. show the version, the tag, the package.json change and the CHANGELOG
 *      change (--dry-run stops here; nothing is written);
 *   7. move [Unreleased] under "## [X.Y.Z] — YYYY-MM-DD" (local date) with a
 *      new empty "## [Unreleased]" above it, bump the root package.json
 *      version and regenerate website/src/pages/changelog.md
 *      (scripts/sync-changelog.mjs);
 *   8. ask, then commit "chore(release): X.Y.Z" with exactly those three
 *      files. On every stop without a commit (answer "no", Ctrl-C, a failed
 *      sync or a failed commit) the three files get their previous content back.
 *
 * Then: git push origin develop, and npm run release:master (it copies the
 * version commit to master and offers the annotated tag vX.Y.Z on the copy).
 *
 * The pure functions are exported for tests and for release-master.mjs;
 * importing this module runs no git command and prints nothing.
 *
 * Usage (repo root, develop):
 *   node scripts/release-version.mjs [X.Y.Z] [--dry-run] [--yes]
 *   npm run release:version -- [X.Y.Z] [--dry-run] [--yes]
 *
 *   X.Y.Z      The new version (plain SemVer, no "v", no pre-release). Without
 *              it the version is proposed from [Unreleased] (step 5).
 *   --dry-run  Run the checks and show the version and the CHANGELOG change;
 *              write nothing.
 *   --yes      Do not ask before the commit (every refusal still applies).
 *   --         A bare "--" is ignored; the arguments after it are read as usual.
 *
 * Stdlib only. Exit codes: 0 done or dry run, 1 refused, stopped or failed.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const SOURCE = "develop";
const TARGET = "master";
const REMOTE = "origin";
const CHANGELOG = "CHANGELOG.md";
const PACKAGE_JSON = "package.json";
const SITE_CHANGELOG = "website/src/pages/changelog.md";
const RELEASE_FILES = [CHANGELOG, PACKAGE_JSON, SITE_CHANGELOG];
const RESTORED_MESSAGE =
  "release-version: stopped — CHANGELOG.md, package.json and website/src/pages/changelog.md restored.";

const VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const UNRELEASED_RE = /^## \[Unreleased\][ \t]*\r?$/m;
const RELEASE_SUBJECT_RE = /^chore\(release\): (\S+)$/;

/** Parses a plain "X.Y.Z" version into [major, minor, patch]; anything else gives null. */
export function parseVersion(text) {
  if (typeof text !== "string") return null;
  const m = VERSION_RE.exec(text);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Compares two plain versions: -1 when a < b, 0 when equal, 1 when a > b; throws on an invalid one. */
export function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) throw new Error(`not a plain X.Y.Z version: ${pa ? b : a}`);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

/** Returns the highest plain version of the list (invalid entries and null ignored), or null. */
export function maxVersion(versions) {
  let best = null;
  for (const v of versions) {
    if (!parseVersion(v)) continue;
    if (best === null || compareVersions(v, best) > 0) best = v;
  }
  return best;
}

/** Locates "## [Unreleased]": start of the heading, end of the section (next "## " heading or end of text) and its body. */
export function findUnreleased(changelog) {
  const heading = UNRELEASED_RE.exec(changelog);
  if (!heading) return null;
  const start = heading.index;
  const newline = changelog.indexOf("\n", start);
  const bodyStart = newline < 0 ? changelog.length : newline + 1;
  const next = /^## /gm;
  next.lastIndex = bodyStart;
  const found = next.exec(changelog);
  const end = found ? found.index : changelog.length;
  return { start, end, body: changelog.slice(bodyStart, end) };
}

/** True when an [Unreleased] body holds nothing besides "###" headings and blank lines. */
export function isUnreleasedEmpty(body) {
  return body.split(/\r?\n/).every((line) => line.trim() === "" || /^###(\s|$)/.test(line.trim()));
}

/** True when an [Unreleased] body has a "### Migration" or "### Removed" heading or the word "breaking" (not "non-breaking" / "nonbreaking" / "non breaking" — "non" then one hyphen or one whitespace character). */
export function hasBreakingSignal(body) {
  return /^###\s+(Migration|Removed)\s*$/m.test(body) || /(?<!\bnon(?:-|\s)?)\bbreaking\b/i.test(body);
}

/** Proposes the next version: minor (0.x) or major (1.x and later) on a breaking signal, else patch. */
export function proposeVersion(last, body) {
  const p = parseVersion(last);
  if (!p) throw new Error(`not a plain X.Y.Z version: ${last}`);
  const [major, minor, patch] = p;
  if (!hasBreakingSignal(body)) return `${major}.${minor}.${patch + 1}`;
  return major === 0 ? `0.${minor + 1}.0` : `${major + 1}.0.0`;
}

/** Returns the version of the first "## [X.Y.Z]" heading; "[Unreleased]" and date-only headings are ignored. */
export function lastChangelogVersion(changelog) {
  const re = /^## \[([^\]\r\n]+)\]/gm;
  let m;
  while ((m = re.exec(changelog)) !== null) {
    if (parseVersion(m[1])) return m[1];
  }
  return null;
}

/** Inserts "## [X.Y.Z] — date" under a new empty "## [Unreleased]"; the old [Unreleased] body is kept byte for byte. */
export function moveUnreleased(changelog, version, date) {
  if (!parseVersion(version)) throw new Error(`not a plain X.Y.Z version: ${version}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`not a YYYY-MM-DD date: ${date}`);
  const section = findUnreleased(changelog);
  if (!section) throw new Error(`${CHANGELOG} has no "## [Unreleased]" heading`);
  const newline = changelog.indexOf("\n", section.start);
  const headingEnd = newline < 0 ? changelog.length : newline + 1;
  const eol = newline > 0 && changelog[newline - 1] === "\r" ? "\r\n" : "\n";
  return (
    changelog.slice(0, section.start) +
    `## [Unreleased]${eol}${eol}## [${version}] — ${date}${eol}` +
    changelog.slice(headingEnd)
  );
}

/** Replaces the top-level "version" value of package.json text, keeping all other formatting. */
export function bumpPackageVersion(packageJsonText, version) {
  if (!parseVersion(version)) throw new Error(`not a plain X.Y.Z version: ${version}`);
  const before = JSON.parse(packageJsonText);
  if (typeof before.version !== "string") throw new Error(`${PACKAGE_JSON} has no "version" field`);
  const out = packageJsonText.replace(/("version"\s*:\s*)"[^"]*"/, `$1"${version}"`);
  if (JSON.parse(out).version !== version) {
    throw new Error(`cannot update the top-level "version" field of ${PACKAGE_JSON}`);
  }
  return out;
}

/** Returns X.Y.Z for the subject "chore(release): X.Y.Z" (exactly), else null. */
export function parseReleaseSubject(subject) {
  const m = RELEASE_SUBJECT_RE.exec(typeof subject === "string" ? subject : "");
  return m && parseVersion(m[1]) ? m[1] : null;
}

/** Returns the tag name of a version: "vX.Y.Z". */
export function tagName(version) {
  return `v${version}`;
}

/**
 * Asks a [y/N] question and resolves true only for "y" / "yes". Settles once:
 * the first of an answer line, readline "SIGINT" (Ctrl-C, terminal mode only)
 * or the input closing without a line wins; the last two resolve false.
 */
export function confirm(question, { input = process.stdin, output = process.stdout, terminal } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input,
      output,
      terminal: terminal === undefined ? Boolean(input.isTTY) : terminal,
    });
    let settled = false;
    let gotLine = false;
    const settle = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
      rl.close();
    };
    rl.once("line", (line) => {
      gotLine = true;
      const answer = line.trim().toLowerCase();
      settle(answer === "y" || answer === "yes");
    });
    rl.on("SIGINT", () => {
      if (output && typeof output.write === "function") output.write("\n");
      settle(false);
    });
    rl.on("close", () => {
      if (!gotLine) settle(false);
    });
    // setPrompt + prompt (not a direct write) so readline's redraw keeps the question.
    rl.setPrompt(`${question} [y/N] `);
    rl.prompt();
  });
}

/** Runs git in cwd and returns { ok, stdout, stderr }; never exits the process. */
function runGit(args, cwd) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  return {
    ok: !r.error && r.status === 0,
    stdout: (r.stdout || "").trim(),
    stderr: ((r.stderr || r.stdout || "") + (r.error ? r.error.message : "")).trim(),
  };
}

/** Runs git in cwd and returns trimmed stdout; throws on error unless allowFailure (then null). */
function git(args, { cwd, allowFailure = false } = {}) {
  if (!cwd) throw new Error("git(): cwd is required");
  const r = runGit(args, cwd);
  if (!r.ok) {
    if (allowFailure) return null;
    throw new Error(`git ${args.join(" ")} failed:\n${r.stderr}`);
  }
  return r.stdout;
}

/** Real path of a directory, or null when it does not exist. */
function realDir(dir) {
  try {
    return fs.realpathSync(dir);
  } catch {
    return null;
  }
}

/**
 * Writes the version into the three release files under root, regenerates the
 * site changelog, asks, and commits "chore(release): X.Y.Z" with exactly those
 * files. Resolves true after the commit, false when the answer is "no"; throws
 * on a failure. Every exit without a commit restores the three files to their
 * previous content and prints the restore line. All paths and git calls use
 * root, never process.cwd().
 */
export async function writeAndCommit({ root, version, date, confirm: ask }) {
  const realRoot = root ? realDir(root) : null;
  const top = realRoot ? git(["-C", realRoot, "rev-parse", "--show-toplevel"], { cwd: realRoot, allowFailure: true }) : null;
  if (!realRoot || !top || realDir(top) !== realRoot) {
    throw new Error(`${root} is not the top level of a git repository; nothing written.`);
  }
  if (!parseVersion(version)) throw new Error(`not a plain X.Y.Z version: ${version}`);

  const abs = (rel) => path.join(realRoot, rel);
  const original = new Map();
  for (const rel of RELEASE_FILES) {
    original.set(rel, fs.existsSync(abs(rel)) ? fs.readFileSync(abs(rel)) : null);
  }
  const newChangelog = moveUnreleased(original.get(CHANGELOG).toString("utf8"), version, date);
  const newPackage = bumpPackageVersion(original.get(PACKAGE_JSON).toString("utf8"), version);

  let committed = false;
  let restored = false;
  const restore = () => {
    if (committed || restored) return;
    restored = true;
    for (const [rel, content] of original) {
      if (content === null) fs.rmSync(abs(rel), { force: true });
      else fs.writeFileSync(abs(rel), content);
    }
    console.error(RESTORED_MESSAGE);
  };
  // Ctrl-C while sync-changelog.mjs or git commit runs: restore, then exit 1
  // (a registered listener replaces Node's default exit on SIGINT).
  const onSigint = () => {
    restore();
    process.exit(1);
  };
  process.on("SIGINT", onSigint);
  try {
    fs.writeFileSync(abs(CHANGELOG), newChangelog);
    fs.writeFileSync(abs(PACKAGE_JSON), newPackage);
    const sync = spawnSync(process.execPath, [abs("scripts/sync-changelog.mjs")], { cwd: realRoot, encoding: "utf8" });
    if (sync.error || sync.status !== 0) {
      const detail = ((sync.stderr || sync.stdout || "") + (sync.error ? sync.error.message : "")).trim();
      throw new Error(`scripts/sync-changelog.mjs failed${detail ? `:\n${detail}` : "."}`);
    }

    const subject = `chore(release): ${version}`;
    if (!(await ask(`Commit ${subject}?`))) {
      restore();
      return false;
    }
    const body = `Move the [Unreleased] entries to ${version} (${date}) and bump the root package.json version.`;
    const commit = runGit(["commit", "--quiet", "-m", subject, "-m", body, "--", ...RELEASE_FILES], realRoot);
    if (!commit.ok) throw new Error(`git commit failed:\n${commit.stderr}`);
    committed = true;
    return true;
  } catch (err) {
    restore();
    throw err;
  } finally {
    process.off("SIGINT", onSigint);
  }
}

/** Local calendar date as YYYY-MM-DD. */
function localDate(now = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function fail(message) {
  console.error(`release-version: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { version: null, dryRun: false, yes: false };
  for (const arg of argv) {
    if (arg === "--") continue;
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--yes") opts.yes = true;
    else if (arg === "-h" || arg === "--help") {
      console.log(
        [
          "Usage: node scripts/release-version.mjs [X.Y.Z] [--dry-run] [--yes]",
          "       npm run release:version -- [X.Y.Z] [--dry-run] [--yes]",
          "",
          "  X.Y.Z      New version (plain X.Y.Z); without it a version is proposed from [Unreleased].",
          "  --dry-run  Run the checks and show the version and the CHANGELOG change; write nothing.",
          "  --yes      Do not ask before the commit (every refusal still applies).",
          "",
          `Run on '${SOURCE}'. Commits "chore(release): X.Y.Z" with ${RELEASE_FILES.join(", ")}.`,
          "Then: git push origin develop, and npm run release:master (offers the tag vX.Y.Z).",
        ].join("\n"),
      );
      process.exit(0);
    } else if (arg.startsWith("-")) fail(`unknown option: ${arg} (see --help)`);
    else if (opts.version !== null) fail(`more than one version given: ${opts.version} and ${arg} (see --help)`);
    else opts.version = arg;
  }
  return opts;
}

/** Plain vX.Y.Z tags, local and on origin; { local: Set, origin: Set | null }. */
function readTags(root) {
  const local = new Set();
  for (const line of (git(["tag", "-l", "v*"], { cwd: root }) || "").split("\n")) {
    const m = /^v(.+)$/.exec(line.trim());
    if (m && parseVersion(m[1])) local.add(m[1]);
  }
  const remotes = (git(["remote"], { cwd: root }) || "").split("\n").map((s) => s.trim());
  if (!remotes.includes(REMOTE)) {
    console.warn(`release-version: note: no '${REMOTE}' remote; checking local tags only.`);
    return { local, origin: null };
  }
  const listing = git(["ls-remote", "--tags", REMOTE], { cwd: root, allowFailure: true });
  if (listing === null) {
    fail(`git ls-remote --tags ${REMOTE} failed; cannot check the tags on ${REMOTE}. Check the connection and try again.`);
  }
  const origin = new Set();
  for (const line of listing.split("\n")) {
    const m = /\trefs\/tags\/v([^\s^]+)(\^\{\})?$/.exec(line.trim());
    if (m && parseVersion(m[1])) origin.add(m[1]);
  }
  return { local, origin };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const root = git(["rev-parse", "--show-toplevel"], { cwd: process.cwd(), allowFailure: true });
  if (!root) fail("not inside a git repository.");

  const branch = git(["symbolic-ref", "--quiet", "--short", "HEAD"], { cwd: root, allowFailure: true });
  if (!branch) fail(`HEAD is detached. Switch to '${SOURCE}' first.`);
  if (branch === TARGET) fail(`you are on '${TARGET}'. Switch to '${SOURCE}' first; the version is made on '${SOURCE}' and copied to '${TARGET}' by npm run release:master.`);
  if (branch !== SOURCE) console.warn(`release-version: note: you are on '${branch}', not '${SOURCE}'.`);

  // -z output: "XY path" entries separated by NUL (no trimming, no quoting).
  const status = spawnSync("git", ["status", "--porcelain", "-z", "--", ...RELEASE_FILES], { cwd: root, encoding: "utf8" });
  if (status.error || status.status !== 0) fail(`git status failed:\n${(status.stderr || "").trim()}`);
  const dirty = status.stdout
    .split("\0")
    .filter((entry) => entry.length > 3)
    .map((entry) => entry.slice(3));
  if (dirty.length > 0) {
    fail(`uncommitted changes in ${dirty.join(", ")}. Commit or stash ${dirty.length > 1 ? "them" : "it"} first.`);
  }

  const changelogPath = path.join(root, CHANGELOG);
  if (!fs.existsSync(changelogPath)) fail(`${CHANGELOG} not found in ${root}.`);
  const changelog = fs.readFileSync(changelogPath, "utf8");
  const section = findUnreleased(changelog);
  if (!section) fail(`${CHANGELOG} has no "## [Unreleased]" heading. Add one with the entries to release.`);
  if (isUnreleasedEmpty(section.body)) {
    fail(`[Unreleased] in ${CHANGELOG} has no entries; nothing to version.`);
  }

  const pkgText = fs.readFileSync(path.join(root, PACKAGE_JSON), "utf8");
  let pkgVersion = null;
  try {
    pkgVersion = JSON.parse(pkgText).version ?? null;
  } catch (err) {
    fail(`${PACKAGE_JSON} is not valid JSON: ${err.message}`);
  }

  const tags = readTags(root);
  const candidates = [
    { version: lastChangelogVersion(changelog), from: `${CHANGELOG} heading` },
    { version: parseVersion(pkgVersion) ? pkgVersion : null, from: PACKAGE_JSON },
    ...[...tags.local].map((v) => ({ version: v, from: `local tag ${tagName(v)}` })),
    ...[...(tags.origin || [])].map((v) => ({ version: v, from: `tag ${tagName(v)} on ${REMOTE}` })),
  ].filter((c) => c.version);
  let last = maxVersion(candidates.map((c) => c.version));
  let lastFrom;
  if (last === null) {
    last = "0.0.0";
    lastFrom = "no earlier version found";
  } else {
    lastFrom = candidates.filter((c) => c.version === last).map((c) => c.from).join(", ");
  }

  let version;
  let how;
  if (opts.version !== null) {
    if (!parseVersion(opts.version)) {
      fail(`'${opts.version}' is not a plain X.Y.Z version (for example 1.2.3; no "v", no pre-release).`);
    }
    version = opts.version;
    how = "given";
  } else {
    version = proposeVersion(last, section.body);
    how = hasBreakingSignal(section.body)
      ? `proposed: ${parseVersion(last)[0] === 0 ? "minor" : "major"} — [Unreleased] has Migration, Removed or "breaking"`
      : "proposed: patch";
  }
  const tag = tagName(version);
  if (tags.local.has(version)) fail(`tag ${tag} already exists locally. Choose another version.`);
  if (tags.origin && tags.origin.has(version)) fail(`tag ${tag} already exists on ${REMOTE}. Choose another version.`);
  if (compareVersions(version, last) <= 0) {
    fail(`${version} is not greater than the last version ${last} (from ${lastFrom}).`);
  }

  const date = localDate();
  const moved = section.body
    .split(/\r?\n/)
    .map((line) => /^###\s+(.+?)\s*$/.exec(line))
    .filter(Boolean)
    .map((m) => m[1]);
  console.log(`release-version: last version ${last} (${lastFrom})`);
  console.log(`release-version: new version ${version} (${how})`);
  console.log(`release-version: tag ${tag} (made on '${TARGET}' by npm run release:master)`);
  console.log(`release-version: ${PACKAGE_JSON} version ${pkgVersion ?? "(none)"} → ${version}`);
  console.log(`release-version: ${CHANGELOG} change:`);
  console.log("  ## [Unreleased]");
  console.log("");
  console.log(`  ## [${version}] — ${date}`);
  console.log(`  (moved from [Unreleased]: ${moved.length > 0 ? moved.map((s) => `### ${s}`).join(", ") : "entries without subsections"})`);
  console.log(`release-version: ${SITE_CHANGELOG} ${opts.dryRun ? "would be regenerated" : "regenerated"} from ${CHANGELOG}`);

  if (opts.dryRun) {
    console.log("release-version: dry run — nothing written.");
    return;
  }
  if (!opts.yes && !process.stdin.isTTY) {
    fail("no terminal to ask in; re-run with --yes to commit without questions. Nothing written.");
  }

  let done;
  try {
    done = await writeAndCommit({
      root,
      version,
      date,
      confirm: opts.yes ? async () => true : (question) => confirm(question),
    });
  } catch (err) {
    fail(err.message);
  }
  if (!done) process.exit(1);
  console.log(`release-version: committed chore(release): ${version} on '${branch}'.`);
  console.log("Next:");
  console.log(`  git push ${REMOTE} ${branch}`);
  console.log("  npm run release:master   (copies the version commit to master and offers the tag " + tag + ")");
}

// Compare real paths: Node reports import.meta.url as the real path, while
// argv[1] keeps a symlinked path as typed (for example /tmp on macOS).
if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
) {
  await main().catch((err) => fail(err.message));
}
