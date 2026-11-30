/**
 * Claude Code PreToolUse hook: Plan Reviewer write guard.
 *
 * Source template for .claude/hooks/eversis-plan-review-guard.cjs, written by
 * adapters/claude/generate-hooks.mjs (copied as is, with the GENERATED marker
 * appended; this source has no framework prefix placeholder, so the
 * generator registers it with `prefix: false`). It is not a settings.json
 * entry: the generated Plan Reviewer subagent
 * (.claude/agents/eversis-plan-reviewer.md, from adapters/claude/agent-map.yaml
 * `write_only: "*.plan-review.md"`) names it in its own frontmatter `hooks`
 * block, so Claude Code runs it only while that subagent is active:
 *   PreToolUse, matcher Write|Edit|MultiEdit|NotebookEdit,
 *   command node "${CLAUDE_PROJECT_DIR}/.claude/hooks/eversis-plan-review-guard.cjs"
 *
 * The guard reads the hook input JSON on stdin and allows a write only when
 * all of these hold:
 *   - the path (tool_input.file_path, or tool_input.notebook_path for
 *     NotebookEdit) is a non-empty string with no raw ".." segment (refused
 *     before anything is resolved: a lexical resolve drops "link/.." while the
 *     file system follows the link first);
 *   - the project root (CLAUDE_PROJECT_DIR, else the hook input cwd, else the
 *     process cwd) exists and is taken by its real path, so a project opened
 *     through a symlink works, and so does macOS /var -> /private/var;
 *   - the nearest existing folder on the way up from the file is taken by its
 *     real path, and the remaining (not yet existing) segments are checked as
 *     plain names (no empty, "." or ".." segment); a folder that is a symlink
 *     is followed, so a link out of the project or out of the spec folders is
 *     refused (local-mode links can point anywhere);
 *   - the resulting real path is inside the project, under docs/specs/ or
 *     specifications/, and the file name ends with .plan-review.md;
 *   - an existing file is checked by its own real path too, and a Write over
 *     an existing report is refused (a later review is appended with Edit).
 * Any other tool name passes (the matcher should never send one). A refusal
 * exits 2 with one line on stderr, which Claude Code shows to the model; the
 * line never echoes the hook input. Unparsable input, a missing path or a
 * missing project root also exit 2 (fail closed: the guard runs only for the
 * Plan Reviewer, so it never blocks another role).
 *
 * Not enforced here (and documented as such): Bash writes by the reviewer,
 * and a host that does not run agent-file hooks. A missing guard file or an
 * exit code other than 2 does not block in Claude Code, which is why the
 * installer's --doctor runs --self-test.
 *
 * Why old-syntax CommonJS: same rule as eversis-validate-spec.cjs, so an old
 * Node can still parse the file. No optional chaining, no nullish
 * coalescing, no arrow functions, no ES module syntax.
 *
 * Self-test mode (used by the installer's --doctor):
 *   node eversis-plan-review-guard.cjs --self-test
 * builds a throwaway project in its own folder under the OS temp dir (removed
 * afterwards), runs the decision on fixed cases and prints
 * "eversis-plan-review-guard self-test: ok" with exit 0 when every case
 * gives the expected result. Cases: a new report under a missing parent
 * folder, a new report under an existing folder, a plan file, a path outside
 * the spec folders, a raw ".." segment, a Write over an existing report (and
 * an Edit of it), a parent folder that is a symlink pointing outside the
 * project, a project root reached through a symlink, and unparsable input.
 * Any failed case exits 1 with its name. It reads and writes nothing in the
 * project.
 *
 * Stdlib only. main() runs only when executed directly, so tests can
 * require() the helpers.
 */
"use strict";

var fs = require("fs");
var os = require("os");
var path = require("path");

var SELF_TEST_OK = "eversis-plan-review-guard self-test: ok";
var GUARDED_TOOLS = ["Write", "Edit", "MultiEdit", "NotebookEdit"];
var SPEC_ROOTS = ["docs/specs", "specifications"];
var REPORT_SUFFIX = ".plan-review.md";
var LIMIT_TEXT =
  "the Plan Reviewer may write only *.plan-review.md files under docs/specs/ or specifications/ inside the project";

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

/** True for <spec root>/<plain names>/<name>.plan-review.md. */
function isAllowedRelative(rel) {
  if (typeof rel !== "string") return false;
  var segments = rel.split("/");
  for (var i = 0; i < segments.length; i++) {
    if (!isPlainName(segments[i])) return false;
  }
  var name = segments[segments.length - 1];
  if (name.length <= REPORT_SUFFIX.length) return false;
  if (name.slice(-REPORT_SUFFIX.length) !== REPORT_SUFFIX) return false;
  for (var j = 0; j < SPEC_ROOTS.length; j++) {
    if (rel.indexOf(SPEC_ROOTS[j] + "/") === 0) return true;
  }
  return false;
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

function refuse(reason) {
  return { code: 2, reason: "eversis-plan-review-guard: refused: " + reason };
}

/**
 * The guard decision for one hook input.
 * @param {string} stdinText hook input JSON
 * @param {{ CLAUDE_PROJECT_DIR?: string }} env
 * @param {string} processCwd fallback project root
 * @returns {{ code: 0 | 2, reason: string }}
 */
function decide(stdinText, env, processCwd) {
  var data;
  try {
    data = JSON.parse(stdinText);
  } catch (err) {
    return refuse("the hook input is not valid JSON; " + LIMIT_TEXT);
  }
  if (!data || typeof data !== "object") {
    return refuse("the hook input is not a JSON object; " + LIMIT_TEXT);
  }
  if (GUARDED_TOOLS.indexOf(data.tool_name) === -1) return { code: 0, reason: "" };

  var toolInput = data.tool_input && typeof data.tool_input === "object" ? data.tool_input : {};
  var rawPath = toolInput.file_path;
  if (typeof rawPath !== "string" || rawPath === "") rawPath = toolInput.notebook_path;
  if (typeof rawPath !== "string" || rawPath === "") {
    return refuse("the tool input names no file; " + LIMIT_TEXT);
  }
  if (hasDotDotSegment(rawPath)) {
    return refuse("the path has a \"..\" segment; " + LIMIT_TEXT);
  }

  var rootCandidate = (env && env.CLAUDE_PROJECT_DIR) || (typeof data.cwd === "string" ? data.cwd : "") || processCwd;
  var realRoot = rootCandidate ? realpathOrNull(rootCandidate) : null;
  if (!realRoot) return refuse("the project root cannot be resolved; " + LIMIT_TEXT);

  var absFile = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(realRoot, rawPath);
  var target = resolveTarget(absFile);
  if (!target) return refuse("the path cannot be resolved; " + LIMIT_TEXT);

  var existing = lstatOrNull(target);
  if (existing) {
    var realFile = realpathOrNull(target);
    if (!realFile) return refuse("the file cannot be resolved; " + LIMIT_TEXT);
    target = realFile;
  }
  if (!isAllowedRelative(relativeInside(realRoot, target))) return refuse(LIMIT_TEXT);
  if (existing && data.tool_name === "Write") {
    return refuse("the report already exists; append a new review block with Edit instead of Write");
  }
  return { code: 0, reason: "" };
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

/** --self-test mode. Returns the exit code. */
function runSelfTest() {
  var base = fs.mkdtempSync(path.join(os.tmpdir(), "eversis-plan-review-guard-"));
  var failures = [];
  try {
    var project = path.join(base, "project");
    var outside = path.join(base, "outside");
    var specDir = path.join(project, "docs", "specs", "proj-123-x");
    fs.mkdirSync(specDir, { recursive: true });
    fs.mkdirSync(path.join(project, "notes"), { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(specDir, "proj-123-x.plan-review.md"), "# existing report\n");

    var linksWork = true;
    try {
      fs.symlinkSync(outside, path.join(project, "docs", "specs", "proj-123-link"), "dir");
      fs.symlinkSync(project, path.join(base, "project-link"), "dir");
    } catch (err) {
      // Windows without symlink rights: the link cases cannot be built.
      if (process.platform !== "win32") throw err;
      linksWork = false;
    }

    var input = function (toolName, filePath) {
      return JSON.stringify({ tool_name: toolName, tool_input: { file_path: filePath } });
    };
    var cases = [
      ["new report under a missing parent folder", input("Write", "docs/specs/proj-123-missing/deep/proj-123-missing.plan-review.md"), project, 0],
      ["new report under an existing folder", input("Write", "docs/specs/proj-123-x/proj-123-y.plan-review.md"), project, 0],
      ["new report by absolute path", input("Write", path.join(project, "docs", "specs", "proj-123-x", "proj-123-z.plan-review.md")), project, 0],
      ["plan file", input("Write", "docs/specs/proj-123-x/proj-123-x.plan.md"), project, 2],
      ["path outside the spec folders", input("Write", "notes/proj-123-x.plan-review.md"), project, 2],
      ["raw .. segment", input("Write", "docs/specs/proj-123-x/../proj-123-x/proj-123-y.plan-review.md"), project, 2],
      ["Write over an existing report", input("Write", "docs/specs/proj-123-x/proj-123-x.plan-review.md"), project, 2],
      ["Edit of an existing report", input("Edit", "docs/specs/proj-123-x/proj-123-x.plan-review.md"), project, 0],
      ["unparsable input", "{not json", project, 2],
    ];
    if (linksWork) {
      cases.push(
        ["symlinked parent folder pointing outside the project", input("Write", "docs/specs/proj-123-link/proj-123-link.plan-review.md"), project, 2],
        ["symlinked project root, relative path", input("Write", "docs/specs/proj-123-x/proj-123-y.plan-review.md"), path.join(base, "project-link"), 0],
        ["symlinked project root, absolute path through the link", input("Write", path.join(base, "project-link", "docs", "specs", "proj-123-x", "proj-123-y.plan-review.md")), path.join(base, "project-link"), 0],
        ["symlinked project root, absolute path through the real folder", input("Write", path.join(project, "docs", "specs", "proj-123-missing", "proj-123-missing.plan-review.md")), path.join(base, "project-link"), 0]
      );
    }
    for (var i = 0; i < cases.length; i++) {
      var result = decide(cases[i][1], { CLAUDE_PROJECT_DIR: cases[i][2] }, base);
      if (result.code !== cases[i][3]) {
        failures.push(cases[i][0] + " (expected exit " + cases[i][3] + ", got " + result.code + ")");
      }
    }
  } finally {
    removeTree(base);
  }
  if (failures.length > 0) {
    writeErr("eversis-plan-review-guard self-test: failed: " + failures.join("; "));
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
      writeErr("eversis-plan-review-guard self-test: " + (err && err.message ? err.message : String(err)));
      process.exitCode = 1;
    }
    return;
  }
  var result;
  try {
    result = decide(readStdin(), process.env, process.cwd());
  } catch (err) {
    result = refuse("the guard failed; " + LIMIT_TEXT);
  }
  if (result.code !== 0) writeErr(result.reason);
  process.exitCode = result.code;
}

module.exports = {
  decide: decide,
  hasDotDotSegment: hasDotDotSegment,
  isAllowedRelative: isAllowedRelative,
  SELF_TEST_OK: SELF_TEST_OK,
};

if (require.main === module) {
  main();
}

// GENERATED by adapters/claude/generate-hooks.mjs — do not edit; re-run the generator
