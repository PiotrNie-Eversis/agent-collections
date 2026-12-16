#!/usr/bin/env node
/**
 * release-master.mjs — guided release of develop to master.
 *
 * A thin, interactive wrapper around scripts/release-to-master.sh, which does
 * the actual work on local master. By default it copies each core commit of
 * develop to master as its own commit (with a "(cherry picked from commit
 * <sha>)" line) and skips work-only commits from .release-exclude. With
 * --snapshot it writes one filtered "release: develop@<sha>" snapshot commit
 * instead (repair mode). This wrapper adds the steps around it:
 *
 *   1. refuse to run on master;
 *   2. git fetch origin, then stop when local develop or master differs from
 *      origin (an unpushed or stale develop would be released by mistake);
 *   3. show the dry run (the commits to copy or skip, or the snapshot diff);
 *      in copy mode every "copy" line is shown, while the "skip" lines are
 *      replaced by one "skipped N commit(s): …" count line by reason
 *      (--verbose shows the full list instead);
 *   4. ask before writing to local master; after writing, only the status
 *      lines of release-to-master.sh are shown ("… is now …", "Review:",
 *      "Publish:"), not the list again, followed by git log --stat of the
 *      commits written. Errors and stops of release-to-master.sh (stderr)
 *      are always shown in full;
 *   5. ask before git push origin master.
 *
 * Version tags. A release that carries "chore(release): X.Y.Z" commits (made
 * on develop by scripts/release-version.mjs) gets annotated vX.Y.Z tags:
 *
 *   - after the dry run (step 3), and before step 4, each version in the
 *     release is checked: when vX.Y.Z already exists locally or on origin
 *     (git ls-remote), or origin cannot be read, the script stops and nothing
 *     is written; --dry-run shows the same stop, or "would tag vX.Y.Z".
 *     That stop is for copy mode. With --snapshot, versions that already have
 *     a tag are left out instead (the snapshot range can hold versions released
 *     earlier); only origin that cannot be read stops the script;
 *   - reminder (never a stop): when the release has no version commit but
 *     [Unreleased] in develop's CHANGELOG.md has entries, the script says so
 *     and names npm run release:version;
 *   6. only after master was pushed: for each version commit, re-check the
 *      tag, then ask before git tag -a vX.Y.Z -m "Agent Collections X.Y.Z"
 *      on the copied commit (copy mode: the copy whose "(cherry picked from
 *      commit <sha>)" line names the develop commit; --snapshot: the new
 *      snapshot commit, for the highest untagged version since the previous
 *      snapshot — any others are named in a note; that version is offered
 *      only when it is higher than every existing vX.Y.Z tag, local or on
 *      origin — otherwise no tag is offered, a note says why and the commands
 *      to tag by hand are printed);
 *   7. ask before git push origin refs/tags/vX.Y.Z.
 *
 * When the master push or a tag step is declined, the script prints the
 * commands to finish by hand. The same commands follow a stop after the
 * master push (the tag exists by then, or origin cannot be read).
 *
 * Ships with the framework core (also on master, so `npm run release:master`
 * resolves there), but step 1 makes it run only from develop or a feature branch.
 *
 * Usage (repo root, any branch except master):
 *   node scripts/release-master.mjs [--dry-run] [--yes] [--verbose] [--snapshot [--allow-diverged]]
 *   npm run release:master -- [same options]
 *
 *   --dry-run         Fetch, check and show what the release would change (and the
 *                     tags it would make); write nothing.
 *   --yes             Do not ask; write the release to master, push, and create and
 *                     push the version tags.
 *   --verbose         Show the full dry run of release-to-master.sh, with every
 *                     skipped commit (step 3). Not passed to release-to-master.sh;
 *                     no effect on the snapshot diff (it has no per-commit list).
 *   --snapshot        Passed to release-to-master.sh (one filtered snapshot commit
 *                     instead of copying commits; repair mode).
 *   --allow-diverged  Passed to release-to-master.sh; only with --snapshot
 *                     (overwrite master-only commits).
 *   --                A bare "--" is ignored; the options after it are read as usual.
 *
 * Stdlib only. Exit codes: 0 done or nothing to release, 1 stopped or failed.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import process from "node:process";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";

import { gitBashEnv, gitBashRequiredMessage, resolveGitBash } from "./lib/git-bash.mjs";
import {
  compareVersions,
  findUnreleased,
  isUnreleasedEmpty,
  maxVersion,
  parseReleaseSubject,
  parseVersion,
  tagName,
} from "./release-version.mjs";

const SOURCE = "develop";
const TARGET = "master";
const REMOTE = "origin";

function fail(message) {
  console.error(`release-master: ${message}`);
  process.exit(1);
}

/** Runs git and returns trimmed stdout; stops on error unless allowFailure. */
function git(args, { allowFailure = false } = {}) {
  const r = spawnSync("git", args, { encoding: "utf8" });
  if (r.status !== 0 && !allowFailure) {
    fail(`git ${args.join(" ")} failed:\n${(r.stderr || r.stdout).trim()}`);
  }
  return r.status === 0 ? r.stdout.trim() : null;
}

/**
 * Runs release-to-master.sh, echoes its output and returns it. The returned
 * text is always the full stdout; show (default: the full stdout) chooses
 * what is printed of it. stderr is always printed in full.
 * On Windows the script runs in Git Bash found by scripts/lib/git-bash.mjs
 * (never bash from PATH, which is often the WSL relay), and the run stops
 * before the spawn when Git Bash is missing; elsewhere it runs in plain bash.
 */
function runRelease(extraArgs, show = (text) => text) {
  const bash = resolveGitBash();
  if (!bash) fail(gitBashRequiredMessage("release-to-master.sh"));
  const r = spawnSync(bash, ["scripts/release-to-master.sh", ...extraArgs], {
    encoding: "utf8",
    env: gitBashEnv(bash, process.env),
  });
  const shown = r.stdout ? show(r.stdout) : "";
  if (shown) process.stdout.write(shown);
  if (r.stderr) process.stderr.write(r.stderr);
  if (r.status !== 0) fail(`release-to-master.sh exited with ${r.status}.`);
  return r.stdout;
}

/**
 * Short dry run for the screen: every line as given, except the indented
 * "  skip (<reason>) <short> <subject>" lines, which become one
 * "  skipped N commit(s): n1 reason1, n2 reason2 (--verbose lists them)" line
 * where the list ends (before the next non-indented line, or at the end).
 * Reasons keep the order of first appearance; no line when nothing was skipped.
 */
export function summarizePreview(previewText) {
  const trailingNewline = previewText.endsWith("\n");
  const lines = (trailingNewline ? previewText.slice(0, -1) : previewText).split("\n");
  const out = [];
  let counts = new Map();
  const flush = () => {
    if (counts.size === 0) return;
    let total = 0;
    const parts = [];
    for (const [reason, n] of counts) {
      total += n;
      parts.push(`${n} ${reason}`);
    }
    out.push(`  skipped ${total} commit(s): ${parts.join(", ")} (--verbose lists them)`);
    counts = new Map();
  };
  for (const line of lines) {
    const m = /^ {2}skip \(([^)]*)\) /.exec(line);
    if (m) {
      counts.set(m[1], (counts.get(m[1]) || 0) + 1);
      continue;
    }
    if (!/^\s/.test(line)) flush();
    out.push(line);
  }
  flush();
  return out.join("\n") + (trailingNewline ? "\n" : "");
}

/**
 * Status lines of a real run of release-to-master.sh: the non-indented lines
 * without the list heading ("… → master (copy mode, base …):" or
 * "… → master (changes vs current master):"), so the per-commit list and the
 * snapshot diff already shown in the dry run are not repeated.
 */
export function statusLinesOnly(outputText) {
  const heading =
    /^release-to-master: \S+@\S+ → \S+ \((copy mode, base \S+@\S+ from release \S+|changes vs current \S+)\):$/;
  const trailingNewline = outputText.endsWith("\n");
  const kept = (trailingNewline ? outputText.slice(0, -1) : outputText)
    .split("\n")
    .filter((line) => line !== "" && !/^\s/.test(line) && !heading.test(line));
  return kept.length > 0 ? `${kept.join("\n")}\n` : "";
}

/** Version commits in a copy-mode dry run: "  copy <short> chore(release): X.Y.Z" lines as { short, version }. */
export function versionsInPreview(previewText) {
  const found = [];
  for (const line of previewText.split(/\r?\n/)) {
    const m = /^ {2}copy ([0-9a-f]+) (.*)$/.exec(line);
    if (!m) continue;
    const version = parseReleaseSubject(m[2]);
    if (version) found.push({ short: m[1], version });
  }
  return found;
}

/** Commits of a git log range as { sha, subject, body }, oldest first. */
function logCommits(range) {
  const out = git(["log", "--reverse", "--format=%H%x00%s%x00%B%x1e", ...range]);
  return out
    .split("\x1e")
    .map((record) => record.replace(/^\s+/, ""))
    .filter(Boolean)
    .map((record) => {
      const [sha, subject, body = ""] = record.split("\0");
      return { sha, subject, body };
    });
}

/** Source sha of the last "(cherry picked from commit <sha>)" line of a message, or null. */
function cherryPickSource(body) {
  const all = [...body.matchAll(/^\(cherry picked from commit ([0-9a-f]{40})\)$/gm)];
  return all.length > 0 ? all[all.length - 1][1] : null;
}

/**
 * Where tag vX.Y.Z exists: { local, origin }. Stops when origin cannot be read;
 * onLookupFail turns the cause into the stop message (default: "Nothing tagged.").
 */
function tagExists(version, onLookupFail = (cause) => `${cause} Nothing tagged.`) {
  const tag = tagName(version);
  const local = git(["rev-parse", "--verify", "--quiet", `refs/tags/${tag}`], { allowFailure: true }) !== null;
  const remote = git(["ls-remote", "--tags", REMOTE, `refs/tags/${tag}`], { allowFailure: true });
  if (remote === null) fail(onLookupFail(`git ls-remote --tags ${REMOTE} failed; cannot check whether ${tag} exists on ${REMOTE}.`));
  return { local, origin: remote !== "" };
}

/** Plain versions of every vX.Y.Z tag, local and on origin. Stops when origin cannot be read. */
function existingTagVersions() {
  const versions = new Set();
  const add = (name) => {
    const m = /^v(.+)$/.exec(name);
    if (m && parseVersion(m[1])) versions.add(m[1]);
  };
  for (const line of (git(["tag", "-l", "v*"]) || "").split("\n")) add(line.trim());
  const listing = git(["ls-remote", "--tags", REMOTE], { allowFailure: true });
  if (listing === null) fail(`git ls-remote --tags ${REMOTE} failed; cannot check the tags on ${REMOTE}. Nothing written.`);
  for (const line of listing.split("\n")) {
    const m = /\trefs\/tags\/([^\s^]+)(\^\{\})?$/.exec(line.trim());
    if (m) add(m[1]);
  }
  return versions;
}

/** "locally", "on origin" or both, for a tagExists() result. */
function where(exists) {
  if (exists.local && exists.origin) return `locally and on ${REMOTE}`;
  return exists.local ? "locally" : `on ${REMOTE}`;
}

/** The commands that make and push the tag of a version by hand. */
function manualTagCommands(version, sha) {
  const tag = tagName(version);
  return [`  git tag -a ${tag} -m "Agent Collections ${version}" ${sha}`, `  git push ${REMOTE} refs/tags/${tag}`];
}

/** Stop message after master was pushed: the cause lines, then how to tag by hand. */
function afterPushStop(causeLines, version, sha) {
  const short = git(["rev-parse", "--short", sha]);
  return [
    `'${TARGET}' is already pushed, but ${causeLines[0]}`,
    ...causeLines.slice(1),
    `Once that is sorted out, tag ${short} by hand with:`,
    ...manualTagCommands(version, sha),
  ].join("\n");
}

/**
 * Source sha of the latest "release: develop@…" commit on master, found as
 * release-to-master.sh finds its base: the body line "Snapshot of develop
 * <40-hex sha>", else the sha in the subject. Null when there is none.
 */
function snapshotBaseSource() {
  const prefix = `release: ${SOURCE}@`;
  const line = git(["log", "--format=%H%x00%s", `refs/heads/${TARGET}`])
    .split("\n")
    .find((entry) => (entry.split("\0")[1] || "").startsWith(prefix));
  if (!line) return null;
  const [commit, subject] = line.split("\0");
  const body = git(["log", "-1", "--format=%B", commit]);
  const m = new RegExp(`^Snapshot of ${SOURCE} ([0-9a-f]{40})`, "m").exec(body);
  if (m) return m[1];
  return git(["rev-parse", "--verify", "--quiet", `${subject.slice(prefix.length)}^{commit}`], { allowFailure: true });
}

/** Version commits on develop since the previous snapshot base (whole history without one), oldest first. */
function versionCommitsSinceSnapshot() {
  const base = snapshotBaseSource();
  const range = base ? [`${base}..refs/heads/${SOURCE}`] : [`refs/heads/${SOURCE}`];
  return logCommits(range)
    .map((c) => ({ sha: c.sha, version: parseReleaseSubject(c.subject) }))
    .filter((c) => c.version);
}

/** Version commits copied to master after <before>: copies whose cherry-pick line names a develop commit with the same subject. */
function copiedVersionCommits(before) {
  const found = [];
  for (const c of logCommits([`${before}..refs/heads/${TARGET}`])) {
    const version = parseReleaseSubject(c.subject);
    const source = version ? cherryPickSource(c.body) : null;
    if (!source) continue;
    if (git(["log", "-1", "--format=%s", source], { allowFailure: true }) !== c.subject) continue;
    if (git(["merge-base", "--is-ancestor", source, `refs/heads/${SOURCE}`], { allowFailure: true }) === null) continue;
    found.push({ sha: c.sha, version });
  }
  return found;
}

/** True when [Unreleased] in develop's CHANGELOG.md has entries. */
function unreleasedHasEntries() {
  const text = git(["show", `refs/heads/${SOURCE}:CHANGELOG.md`], { allowFailure: true });
  if (text === null) return false;
  const section = findUnreleased(text);
  return section !== null && !isUnreleasedEmpty(section.body);
}

async function confirm(question, assumeYes) {
  if (assumeYes) return true;
  if (!process.stdin.isTTY) fail("no terminal to ask in; re-run with --yes to proceed without questions.");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(`${question} [y/N] `)).trim().toLowerCase();
    return answer === "y" || answer === "yes";
  } finally {
    rl.close();
  }
}

function parseArgs(argv) {
  const opts = { dryRun: false, yes: false, verbose: false, snapshot: false, allowDiverged: false };
  for (const arg of argv) {
    if (arg === "--") continue;
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--yes") opts.yes = true;
    else if (arg === "--verbose") opts.verbose = true;
    else if (arg === "--snapshot") opts.snapshot = true;
    else if (arg === "--allow-diverged") opts.allowDiverged = true;
    else if (arg === "-h" || arg === "--help") {
      console.log(
        [
          "Usage: node scripts/release-master.mjs [--dry-run] [--yes] [--verbose] [--snapshot [--allow-diverged]]",
          "       npm run release:master -- [--dry-run] [--yes] [--verbose] [--snapshot [--allow-diverged]]",
          "",
          "With npm, put the options after -- (npm keeps the options before it for itself).",
          "",
          "  --dry-run         Fetch, check and show the release and the tags it would make; write nothing.",
          "  --yes             Do not ask; write, push master, create and push the version tags.",
          "  --verbose         Show every skipped commit in the dry run (default: one count line).",
          "  --snapshot        One filtered snapshot commit instead of copying commits (repair mode).",
          "  --allow-diverged  Only with --snapshot: overwrite master-only commits.",
          "",
          "Version commits (chore(release): X.Y.Z, from npm run release:version) get an annotated",
          "tag vX.Y.Z on the copied (or snapshot) commit after master is pushed, each after a confirm.",
        ].join("\n"),
      );
      process.exit(0);
    } else fail(`unknown option: ${arg} (see --help)`);
  }
  if (opts.allowDiverged && !opts.snapshot) fail("--allow-diverged works only with --snapshot (see --help).");
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const root = git(["rev-parse", "--show-toplevel"], { allowFailure: true });
  if (!root) fail("not inside a git repository.");
  process.chdir(root);

  const branch = git(["symbolic-ref", "--quiet", "--short", "HEAD"], { allowFailure: true });
  if (branch === TARGET) fail(`you are on '${TARGET}'. Switch to '${SOURCE}' (or any other branch) first.`);

  if (git(["status", "--porcelain", "--untracked-files=no"])) {
    console.warn(`release-master: note: you have uncommitted changes; the release uses the committed '${SOURCE}' only.`);
  }

  console.log(`release-master: fetching ${REMOTE}…`);
  git(["fetch", "--quiet", REMOTE]);
  for (const b of [SOURCE, TARGET]) {
    const local = git(["rev-parse", "--verify", "--quiet", `refs/heads/${b}`], { allowFailure: true });
    const remote = git(["rev-parse", "--verify", "--quiet", `refs/remotes/${REMOTE}/${b}`], { allowFailure: true });
    if (!local || !remote) fail(`branch '${b}' or '${REMOTE}/${b}' not found.`);
    if (local !== remote) {
      const [behind, ahead] = git(["rev-list", "--left-right", "--count", `${remote}...${local}`]).split(/\s+/);
      fail(`local '${b}' differs from '${REMOTE}/${b}' (${ahead} ahead, ${behind} behind). Push or pull '${b}' first.`);
    }
  }

  const passThrough = [
    ...(opts.snapshot ? ["--snapshot"] : []),
    ...(opts.allowDiverged ? ["--allow-diverged"] : []),
  ];
  // The full dry run is returned (tag planning reads it); the screen gets the short form unless --verbose.
  const preview = runRelease(["--dry-run", ...passThrough], opts.verbose ? undefined : summarizePreview);
  // Match only the script's own status line, not a commit subject in the list.
  if (/^release-to-master: nothing to release\b/m.test(preview)) return;

  // Version commits in this release; their tags are checked before anything is written.
  let planned;
  // Snapshot mode: a version not offered because a higher tag exists (tag by hand).
  let notOffered = null;
  if (opts.snapshot) {
    const existing = existingTagVersions();
    const untagged = versionCommitsSinceSnapshot()
      .filter((c) => !existing.has(c.version))
      .sort((a, b) => compareVersions(a.version, b.version));
    const highest = untagged[untagged.length - 1];
    const highestTag = maxVersion([...existing]);
    if (highest && highestTag && compareVersions(highest.version, highestTag) <= 0) {
      // A tag on the newest master commit must not carry a lower version than an existing one.
      notOffered = highest.version;
      planned = [];
      console.log(`release-master: note: this release carries version ${untagged.map((c) => c.version).join(", ")} without a tag, but ${tagName(highestTag)} already exists and is not lower; no tag is offered. Tag by hand if you mean it (after '${TARGET}' is pushed):`);
      for (const line of manualTagCommands(notOffered, opts.dryRun ? "<new snapshot commit>" : `<sha of the new '${TARGET}' commit>`)) console.log(line);
    } else {
      planned = highest ? [{ version: highest.version, label: "the new snapshot commit" }] : [];
      if (untagged.length > 1) {
        const others = untagged.slice(0, -1).map((c) => c.version).join(", ");
        console.log(`release-master: note: this release also carries version ${others}; only the highest, ${tagName(highest.version)}, is tagged (on the new snapshot commit). The others stay untagged.`);
      }
    }
  } else {
    planned = versionsInPreview(preview).map((v) => ({ version: v.version, label: `the copy of ${v.short}` }));
    for (const p of planned) {
      const exists = tagExists(p.version, (cause) => `${cause} Nothing written.`);
      if (exists.local || exists.origin) {
        fail(`tag ${tagName(p.version)} already exists ${where(exists)}, but this release carries chore(release): ${p.version} again. Nothing written. Make a new version on '${SOURCE}' with npm run release:version.`);
      }
    }
  }
  if (opts.dryRun) {
    for (const p of planned) console.log(`release-master: would tag ${tagName(p.version)} on ${p.label}`);
  }
  if (planned.length === 0 && notOffered === null && unreleasedHasEntries()) {
    console.log(`release-master: reminder: [Unreleased] in ${SOURCE}'s CHANGELOG.md has entries, but this release has no version commit. To release them as a version, stop here and run npm run release:version on ${SOURCE} first.`);
  }
  if (opts.dryRun) return;

  const question = opts.snapshot
    ? `Create the release commit on local '${TARGET}'?`
    : `Copy the listed commits to local '${TARGET}'?`;
  if (!(await confirm(question, opts.yes))) {
    console.log("release-master: stopped — nothing written.");
    return;
  }
  const before = git(["rev-parse", `refs/heads/${TARGET}`]);
  // The list was shown in the dry run; show only the status lines now.
  runRelease(passThrough, statusLinesOnly);
  console.log(git(["log", "--stat", "--format=%h %s", `${before}..${TARGET}`]).split("\n").slice(0, 60).join("\n"));

  if (notOffered !== null) {
    const snapshotSha = git(["rev-parse", `refs/heads/${TARGET}`]);
    console.log(`release-master: ${tagName(notOffered)} not offered (a tag that is not lower exists). After '${TARGET}' is pushed, tag by hand if you mean it:`);
    for (const line of manualTagCommands(notOffered, snapshotSha)) console.log(line);
  }

  // Copy mode: the copies of the version commits; snapshot: the new snapshot commit.
  const tagTargets = opts.snapshot
    ? planned.map((p) => ({ version: p.version, sha: git(["rev-parse", `refs/heads/${TARGET}`]) }))
    : copiedVersionCommits(before);

  if (!(await confirm(`Push '${TARGET}' to ${REMOTE}?`, opts.yes))) {
    console.log(`release-master: not pushed. Publish later with: git push ${REMOTE} ${TARGET}`);
    console.log(`release-master: or drop the local release with: git update-ref refs/heads/${TARGET} ${before}`);
    for (const t of tagTargets) {
      console.log(`release-master: after pushing '${TARGET}', tag ${tagName(t.version)} with:`);
      for (const line of manualTagCommands(t.version, t.sha)) console.log(line);
    }
    return;
  }
  const push = spawnSync("git", ["push", REMOTE, TARGET], { stdio: "inherit" });
  if (push.status !== 0) fail(`git push ${REMOTE} ${TARGET} failed.`);
  console.log(`release-master: '${TARGET}' released and pushed.`);

  // Tags only after master is on origin, so a pushed tag never names an unpushed commit.
  for (const t of tagTargets) {
    const tag = tagName(t.version);
    const short = git(["rev-parse", "--short", t.sha]);
    const exists = tagExists(t.version, (cause) => afterPushStop([`the tag check failed: ${cause}`], t.version, t.sha));
    if (exists.local || exists.origin) {
      fail(
        afterPushStop(
          [`tag ${tag} now exists ${where(exists)}; it was not changed.`, `Check it with: git show ${tag}`],
          t.version,
          t.sha,
        ),
      );
    }
    if (!(await confirm(`Create annotated tag ${tag} on ${short}?`, opts.yes))) {
      console.log(`release-master: ${tag} not created. Create and push it later with:`);
      for (const line of manualTagCommands(t.version, t.sha)) console.log(line);
      continue;
    }
    git(["tag", "-a", tag, "-m", `Agent Collections ${t.version}`, t.sha]);
    if (!(await confirm(`Push tag ${tag} to ${REMOTE}?`, opts.yes))) {
      console.log(`release-master: ${tag} created locally, not pushed. Push it later with: git push ${REMOTE} refs/tags/${tag}`);
      continue;
    }
    const pushTag = spawnSync("git", ["push", REMOTE, `refs/tags/${tag}`], { stdio: "inherit" });
    if (pushTag.status !== 0) fail(`git push ${REMOTE} refs/tags/${tag} failed. Retry with: git push ${REMOTE} refs/tags/${tag}`);
    console.log(`release-master: ${tag} created on ${short} and pushed.`);
  }
}

// Run only when executed directly, so tests can import the helpers. Compare
// real paths: Node reports import.meta.url as the real path, while argv[1]
// keeps a symlinked path as typed (for example /tmp on macOS).
if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
) {
  await main();
}
