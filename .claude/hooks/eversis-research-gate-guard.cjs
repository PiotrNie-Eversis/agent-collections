/**
 * Claude Code PreToolUse hook: research gate guard.
 *
 * Source template for .claude/hooks/eversis-research-gate-guard.cjs, written
 * by adapters/claude/generate-hooks.mjs (copied as is, with the GENERATED
 * marker appended; this source has no framework prefix placeholder, so the
 * generator registers it with `prefix: false`). The installer's settings
 * merge registers it in .claude/settings.json as a framework-owned entry:
 *   PreToolUse, matcher Write|Edit|MultiEdit,
 *   command node "${CLAUDE_PROJECT_DIR}/.claude/hooks/eversis-research-gate-guard.cjs"
 * Settings hooks run in the main session and inside subagents, so the guard
 * sees every Write / Edit / MultiEdit.
 *
 * What it guards: a write or edit of a plan file while the research gate of
 * its task is open. The guard reads the hook input JSON on stdin and decides
 * only whether the path is a guarded plan:
 *   - the tool is Write, Edit or MultiEdit and tool_input.file_path is a
 *     non-empty string with no raw ".." segment;
 *   - the project root (CLAUDE_PROJECT_DIR, else the hook input cwd, else
 *     the process cwd) is taken by its real path;
 *   - the nearest existing folder on the way up from the file is taken by
 *     its real path (symlinked folders are followed) and the remaining, not
 *     yet existing segments are plain names; an existing file is taken by
 *     its own real path;
 *   - the real path is inside the project, under docs/specs/ (directly,
 *     docs/specs/<name>.plan.md, or at any depth,
 *     docs/specs/<task>/.../<name>.plan.md), and the file name ends with
 *     .plan.md.
 * Everything else is allowed (exit 0, no output), and so is any input that
 * cannot be parsed or resolved: this guard is settings-level and sees every
 * write, so it fails open before the path is known to be a guarded plan.
 *
 * For a guarded plan the guard loads the gate-state reader from its own
 * folder (require(path.join(__dirname, "eversis-gate-state.cjs")), lazily,
 * only at this point) and passes it the project root and the real plan
 * path. Pairing the plan with its research files (folder layout and flat
 * layout) belongs to the reader; the guard never parses Markdown and never
 * computes the task folder, the stem or the task key. The reader's answer:
 *   - "no-gate" or "approved": allow (exit 0, no output);
 *   - "open" or "invalid": refuse with exit 2 and one stderr line,
 *     "eversis-research-gate-guard: refused: " followed by the reader's
 *     blockMessage (the research file, the gate line or reason, how a real
 *     approval is recorded, and the person-only way out). The line never
 *     echoes the hook input.
 *   - the reader is missing, fails to load, throws or returns an unknown
 *     state: when the hook input has no agent_id (the main session), print
 *     a PreToolUse permissionDecision "ask" with the reason on stdout and
 *     exit 0, so the person decides; otherwise (a subagent) refuse with
 *     exit 2 and the reason. The input does not tell an interactive main
 *     session from a non-interactive -p run, so a -p run also gets "ask".
 *
 * Not enforced here (and documented as such): Bash / shell writes of a plan,
 * MCP writes, a missing launcher or an exit code other than 2 (Claude Code
 * does not block on those, which is why the installer's --doctor runs
 * --self-test), and the truth of the `## Human gates` record, which the
 * agent can edit (self-attested: the reader cannot tell a self-recorded
 * approval from a real one). A flat plan whose name has no task key and a
 * research file with an unrelated name cannot be paired, so that plan is
 * not guarded by that research file. Paths are matched case-sensitively.
 *
 * Why old-syntax CommonJS: same rule as eversis-validate-spec.cjs, so an old
 * Node can still parse the file. No optional chaining, no nullish
 * coalescing, no arrow functions, no ES module syntax.
 *
 * Self-test mode (used by the installer's --doctor):
 *   node eversis-research-gate-guard.cjs --self-test
 * loads the reader next to this file (a missing or broken reader fails the
 * self-test), builds throwaway projects in its own folder under the OS temp
 * dir (removed afterwards), runs the decision on fixed cases and prints
 * "eversis-research-gate-guard self-test: ok" with exit 0 when every case
 * gives the expected result. Cases: an open research gate in a task folder,
 * an approved one, a task folder with no research file, a flat plan
 * docs/specs/proj-123.plan.md with an open docs/specs/proj-123.research.md,
 * a flat plan with only an open docs/specs/proj-1230.research.md, an
 * approval quoted in double quotes, a legacy research file without the
 * gate, a *.research.md write, a *.plan-review.md write, a code file, a
 * path outside docs/specs/ and unparsable input. Any failed case exits 1
 * with its name. It reads and writes nothing in the project.
 *
 * Stdlib only. main() runs only when executed directly, so tests can
 * require() decide().
 */
"use strict";

var fs = require("fs");
var os = require("os");
var path = require("path");

var SELF_TEST_OK = "eversis-research-gate-guard self-test: ok";
var GUARD_NAME = "eversis-research-gate-guard";
var REFUSED_PREFIX = GUARD_NAME + ": refused: ";
var READER_FILE = "eversis-gate-state.cjs";
var GUARDED_TOOLS = ["Write", "Edit", "MultiEdit"];
var SPECS_PREFIX = "docs/specs/";
var PLAN_SUFFIX = ".plan.md";
var KNOWN_STATES = ["no-gate", "approved", "open", "invalid"];
var ERROR_TEXT = "the research gate of this plan could not be checked";
var MAX_DETAIL = 200;

function realpathOrNull(p) {
  try {
    return fs.realpathSync.native ? fs.realpathSync.native(p) : fs.realpathSync(p);
  } catch (err) {
    return null;
  }
}

function lstatOrNull(p) {
  try {
    return fs.lstatSync(p);
  } catch (err) {
    return null;
  }
}

function toSlashes(p) {
  return String(p).replace(/\\/g, "/");
}

/** True when a raw path has a ".." segment (either slash style). */
function hasDotDotSegment(rawPath) {
  var segments = toSlashes(rawPath).split("/");
  for (var i = 0; i < segments.length; i++) {
    if (segments[i] === "..") return true;
  }
  return false;
}

/** Plain file or folder name: not empty, not "." or "..". */
function isPlainName(name) {
  return typeof name === "string" && name !== "" && name !== "." && name !== "..";
}

/**
 * Forward-slash path of realPath relative to realRoot, or null when it is
 * not strictly inside realRoot.
 */
function relativeInside(realRoot, realPath) {
  var rel = path.relative(realRoot, realPath);
  if (rel === "" || path.isAbsolute(rel)) return null;
  rel = toSlashes(rel);
  if (rel === ".." || rel.indexOf("../") === 0) return null;
  return rel;
}

/**
 * True for docs/specs/<plain names>/<name>.plan.md (directly in docs/specs/
 * or at any depth below it). Case-sensitive.
 */
function isGuardedPlanRelative(rel) {
  if (typeof rel !== "string") return false;
  if (rel.indexOf(SPECS_PREFIX) !== 0) return false;
  var segments = rel.split("/");
  for (var i = 0; i < segments.length; i++) {
    if (!isPlainName(segments[i])) return false;
  }
  if (segments.length < 3) return false;
  var name = segments[segments.length - 1];
  if (name.length <= PLAN_SUFFIX.length) return false;
  return name.slice(-PLAN_SUFFIX.length) === PLAN_SUFFIX;
}

/**
 * Real path of the target file: the real path of its nearest existing
 * folder plus the remaining segments, each checked as a plain name.
 * @returns {string | null}
 */
function resolveTarget(absFile) {
  var remaining = [path.basename(absFile)];
  var dir = path.dirname(absFile);
  for (;;) {
    var stat = lstatOrNull(dir);
    if (stat) {
      var realDir = realpathOrNull(dir);
      if (!realDir) return null;
      if (!fs.statSync(realDir).isDirectory()) return null;
      for (var i = 0; i < remaining.length; i++) {
        if (!isPlainName(remaining[i])) return null;
      }
      return path.join.apply(path, [realDir].concat(remaining));
    }
    var parent = path.dirname(dir);
    if (parent === dir) return null;
    remaining.unshift(path.basename(dir));
    dir = parent;
  }
}

function allow() {
  return { code: 0, stdout: "", stderr: "" };
}

/** One line, at most MAX_DETAIL characters. */
function shortDetail(text) {
  var line = String(text).replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
  if (line.length > MAX_DETAIL) line = line.slice(0, MAX_DETAIL) + "...";
  return line;
}

/**
 * The real path of a guarded plan for this hook input, or null when the
 * write is not a guarded plan (or cannot be resolved: fail open).
 * @returns {{ realRoot: string, planPath: string } | null}
 */
function guardedPlan(data, env, processCwd) {
  if (GUARDED_TOOLS.indexOf(data.tool_name) === -1) return null;
  var toolInput = data.tool_input && typeof data.tool_input === "object" ? data.tool_input : {};
  var rawPath = toolInput.file_path;
  if (typeof rawPath !== "string" || rawPath === "") return null;
  if (hasDotDotSegment(rawPath)) return null;

  var rootCandidate = (env && env.CLAUDE_PROJECT_DIR) || (typeof data.cwd === "string" ? data.cwd : "") || processCwd;
  var realRoot = rootCandidate ? realpathOrNull(rootCandidate) : null;
  if (!realRoot) return null;

  var absFile = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(realRoot, rawPath);
  var target = resolveTarget(absFile);
  if (!target) return null;
  if (lstatOrNull(target)) {
    var realFile = realpathOrNull(target);
    if (!realFile) return null;
    target = realFile;
  }
  if (!isGuardedPlanRelative(relativeInside(realRoot, target))) return null;
  return { realRoot: realRoot, planPath: target };
}

/** The answer when the reader cannot give a state for a guarded plan. */
function readerError(data, detail) {
  var reason = ERROR_TEXT + (detail ? " (" + shortDetail(detail) + ")" : "");
  if (!data.agent_id) {
    var output = {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "ask",
        permissionDecisionReason:
          GUARD_NAME + ": " + reason + ". Ask the person whether the plan may be written now.",
      },
    };
    return { code: 0, stdout: JSON.stringify(output), stderr: "" };
  }
  return { code: 2, stdout: "", stderr: REFUSED_PREFIX + reason + "." };
}

/**
 * The guard decision for one hook input.
 * @param {string} stdinText hook input JSON
 * @param {{ CLAUDE_PROJECT_DIR?: string }} env
 * @param {string} processCwd fallback project root
 * @returns {{ code: 0 | 2, stdout: string, stderr: string }} stdout and
 *   stderr are single lines without a trailing newline ("" when none)
 */
function decide(stdinText, env, processCwd) {
  var data;
  try {
    data = JSON.parse(stdinText);
  } catch (err) {
    return allow();
  }
  if (!data || typeof data !== "object") return allow();

  var plan;
  try {
    plan = guardedPlan(data, env, processCwd);
  } catch (err) {
    return allow();
  }
  if (!plan) return allow();

  var result;
  var reader;
  try {
    reader = require(path.join(__dirname, READER_FILE));
    result = reader.readResearchGate(plan.realRoot, plan.planPath);
  } catch (err) {
    return readerError(data, err && err.message ? err.message : String(err));
  }
  if (!result || KNOWN_STATES.indexOf(result.state) === -1) {
    return readerError(data, "the reader returned an unknown state");
  }
  if (result.state === "no-gate" || result.state === "approved") return allow();

  var message;
  try {
    message = reader.blockMessage(result);
  } catch (err) {
    return readerError(data, err && err.message ? err.message : String(err));
  }
  if (!message) return readerError(data, "the reader gave no refusal text");
  return { code: 2, stdout: "", stderr: REFUSED_PREFIX + message };
}

function readStdin() {
  try {
    return fs.readFileSync(0, "utf8");
  } catch (err) {
    return "";
  }
}

function writeErr(text) {
  process.stderr.write(text + "\n");
}

function removeTree(dir) {
  if (typeof fs.rmSync === "function") {
    fs.rmSync(dir, { recursive: true, force: true });
  } else {
    fs.rmdirSync(dir, { recursive: true });
  }
}

function writeFileIn(root, rel, text) {
  var abs = path.join.apply(path, [root].concat(rel.split("/")));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
}

/** --self-test mode. Returns the exit code. */
function runSelfTest() {
  // A missing or broken reader must fail the self-test, not pass it.
  var reader = require(path.join(__dirname, READER_FILE));
  if (!reader || typeof reader.readResearchGate !== "function" || typeof reader.blockMessage !== "function") {
    writeErr(GUARD_NAME + " self-test: failed: the gate-state reader next to the launcher has no readResearchGate / blockMessage");
    return 1;
  }

  var openText = "# PROJ-123 example - Research\n\n## Human gates\n\n1. Approve research\n2. Approve plan (once written)\n";
  var approvedText =
    "# PROJ-123 example - Research\n\n## Human gates\n\n1. ~~Approve research~~ — 2026-01-02 (`ok`)\n2. Approve plan (once written)\n";
  var quotedText =
    "# PROJ-123 example - Research\n\n## Human gates\n\n1. ~~Approve research~~ — approved 2026-01-02: \"research approved\"\n2. Approve plan (once written)\n";
  var legacyText = "# PROJ-123 example - Research\n\n## Human gates\n\n- [x] Research approved (human, 2026-01-02)\n";

  var base = fs.mkdtempSync(path.join(os.tmpdir(), GUARD_NAME + "-"));
  var failures = [];
  try {
    var project = path.join(base, "project");
    var flatOther = path.join(base, "project-flat-other");
    writeFileIn(project, "docs/specs/proj-123-open/proj-123-open.research.md", openText);
    writeFileIn(project, "docs/specs/proj-123-approved/proj-123-approved.research.md", approvedText);
    fs.mkdirSync(path.join(project, "docs", "specs", "proj-123-none"), { recursive: true });
    writeFileIn(project, "docs/specs/proj-123-quoted/proj-123-quoted.research.md", quotedText);
    writeFileIn(project, "docs/specs/proj-123-legacy/proj-123-legacy.research.md", legacyText);
    writeFileIn(project, "docs/specs/proj-123.research.md", openText);
    fs.mkdirSync(path.join(project, "src"), { recursive: true });
    fs.mkdirSync(path.join(project, "notes"), { recursive: true });
    writeFileIn(flatOther, "docs/specs/proj-1230.research.md", openText);

    var input = function (toolName, filePath) {
      return JSON.stringify({ tool_name: toolName, tool_input: { file_path: filePath } });
    };
    var cases = [
      ["open research gate in a task folder", input("Write", "docs/specs/proj-123-open/proj-123-open.plan.md"), project, 2],
      ["approved research gate", input("Write", "docs/specs/proj-123-approved/proj-123-approved.plan.md"), project, 0],
      ["no research file", input("Write", "docs/specs/proj-123-none/proj-123-none.plan.md"), project, 0],
      ["flat plan with an open research file of the same key", input("Write", "docs/specs/proj-123.plan.md"), project, 2],
      ["flat plan with only an open proj-1230 research file", input("Write", "docs/specs/proj-123.plan.md"), flatOther, 0],
      ["approval quoted in double quotes", input("Edit", "docs/specs/proj-123-quoted/proj-123-quoted.plan.md"), project, 0],
      ["legacy research file without the gate", input("Write", "docs/specs/proj-123-legacy/proj-123-legacy.plan.md"), project, 0],
      ["research file write", input("Write", "docs/specs/proj-123-open/proj-123-open.research.md"), project, 0],
      ["plan review write", input("Write", "docs/specs/proj-123-open/proj-123-open.plan-review.md"), project, 0],
      ["code file", input("Write", "src/index.js"), project, 0],
      ["path outside docs/specs/", input("Write", "notes/proj-123-open.plan.md"), project, 0],
      ["unparsable input", "{not json", project, 0],
    ];
    for (var i = 0; i < cases.length; i++) {
      var result = decide(cases[i][1], { CLAUDE_PROJECT_DIR: cases[i][2] }, base);
      if (result.code !== cases[i][3] || (result.code === 0 && result.stdout !== "")) {
        failures.push(cases[i][0] + " (expected exit " + cases[i][3] + ", got " + result.code + (result.stdout ? " with output" : "") + ")");
      }
    }
  } finally {
    removeTree(base);
  }
  if (failures.length > 0) {
    writeErr(GUARD_NAME + " self-test: failed: " + failures.join("; "));
    return 1;
  }
  process.stdout.write(SELF_TEST_OK + "\n");
  return 0;
}

function main() {
  var args = process.argv.slice(2);
  if (args[0] === "--self-test") {
    try {
      process.exitCode = runSelfTest();
    } catch (err) {
      writeErr(GUARD_NAME + " self-test: " + (err && err.message ? shortDetail(err.message) : String(err)));
      process.exitCode = 1;
    }
    return;
  }
  var result;
  try {
    result = decide(readStdin(), process.env, process.cwd());
  } catch (err) {
    // decide() handles every known failure; an unexpected one here fails open.
    result = allow();
  }
  if (result.stdout) process.stdout.write(result.stdout + "\n");
  if (result.stderr) writeErr(result.stderr);
  process.exitCode = result.code;
}

module.exports = {
  decide: decide,
  hasDotDotSegment: hasDotDotSegment,
  isGuardedPlanRelative: isGuardedPlanRelative,
  SELF_TEST_OK: SELF_TEST_OK,
};

if (require.main === module) {
  main();
}

// GENERATED by adapters/claude/generate-hooks.mjs — do not edit; re-run the generator
