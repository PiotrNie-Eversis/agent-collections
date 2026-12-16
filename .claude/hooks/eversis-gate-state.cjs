/**
 * Gate-state reader: the one place that says whether a plan may be written
 * because the research gate of its task is approved.
 *
 * Source for .claude/hooks/eversis-gate-state.cjs (and, on hosts that use
 * it, the same file next to the host's guard launcher). Guards load it from
 * their own folder with require(path.join(__dirname, "eversis-gate-state.cjs"))
 * and never parse Markdown or pair files themselves. The Pi extension carries
 * the same contract in TypeScript; both readers are tested against one case
 * table (adapters/lib/gate-state-cases.json), so a rule change must change
 * that table.
 *
 * Contract:
 *   GateState  = "no-gate" | "open" | "approved" | "invalid"
 *   GateSource = "human-gates" | "harness-record"
 *   GateResult = { state, researchPath, gateText, source, selfAttested, reason }
 *     researchPath  repo-relative, forward slashes; "" when no research file
 *                   pairs with the plan
 *     gateText      the gate line (without its list marker) the state comes
 *                   from; "" when none
 *     source        always "human-gates" in this release
 *     selfAttested  true for "human-gates"
 *     reason        short reason for "invalid" (and for "open")
 *   readHumanGatesText(text)       -> { state, gateText, reason } (pure)
 *   taskKeyOf(stem)                -> lowercase task key or "" (pure)
 *   pairFlatResearchNames(stem, names) -> paired research names (pure)
 *   readResearchGate(projectRootAbs, planPathAbs) -> GateResult
 *   blockMessage(result)           -> one-line refusal text ("" when allowed)
 *   PERSON_OVERRIDE_TEXT           -> the person-only way out
 * A guard allows on "no-gate" and "approved" and refuses on "open" and
 * "invalid". readResearchGate throws only on an unexpected error (for
 * example the project root cannot be resolved); the guard decides what an
 * error means.
 *
 * `## Human gates` reader rules (readHumanGatesText):
 *   - Scope: only the `## Human gates` section, up to the next `## ` heading,
 *     outside code fences (``` or ~~~).
 *   - Research gate item: a list item (numbered "1." / "1)" or bulleted
 *     "-", "*", "+") whose text with "~~" removed starts with
 *     "Approve research" (case-insensitive; also "Approve research DELTA").
 *     Its gate line is the first line of the item; gateText is that line
 *     without the list marker, also when a quote continues on later lines.
 *   - Approved: the "Approve research..." text is inside ~~...~~ and, after
 *     the closing ~~, one of these holds:
 *       1. a non-empty backtick quote opens and closes on the gate line,
 *          e.g. 1. ~~Approve research~~ - 2026-01-02 (`ok`);
 *       2. a non-empty double-quoted quote opens and closes on the gate
 *          line, anywhere after the struck text: "...", or the typographic
 *          pairs “...”, „...” and „...“;
 *       3. a backtick quote opens on the gate line and closes on a later line
 *          of the same list item, with non-empty content. The search for the
 *          closing backtick stops (the item stays open) at the next list-item
 *          line (optional indent, then -, *, + or digits followed by . or ),
 *          then a space), the next `## ` heading, a code-fence line or the
 *          end of the section; blank lines and other lines do not stop it.
 *     Non-empty means at least one character other than whitespace between
 *     the quote marks.
 *   - Open: any other research gate item: struck through with no quote,
 *     not struck through (even with a quote), an empty quote, a double quote
 *     that does not close on the gate line (double quotes never span
 *     lines), an unclosed multi-line backtick quote, or one cut by the next
 *     list item, heading or code fence. Single quotes and «...» are not
 *     quotes. A date is not required.
 *   - Several research gate items: any open item makes the file open (the
 *     first open item gives gateText); when all are approved, the first
 *     item gives gateText.
 *   - No section or no research gate item: "no-gate" (legacy files,
 *     including "- [x] Research approved"). An unreadable file: "invalid".
 *   The section is scanned line by line in linear time; no regular
 *   expression runs over more than one line.
 *
 * Pairing (readResearchGate), from the plan's path relative to docs/specs/:
 *   - Folder layout, docs/specs/<task>/.../<name>.plan.md (<task> = first
 *     folder under docs/specs/): every *.research.md directly in
 *     docs/specs/<task>/ (no recursion into sub-folders).
 *   - Flat layout, docs/specs/<stem>.plan.md: only files directly in
 *     docs/specs/ named <r>.research.md where lower(<r>) == lower(<stem>)
 *     (same stem), or the stem has a task key <key> and lower(<r>) equals
 *     <key> or starts with <key>- or <key>. (same task key).
 *   - Task key of a stem: lowercase the stem; the key is the leading match
 *     of ^[a-z][a-z0-9_]*-[0-9]+ when it is followed by the end of the stem,
 *     "-" or "."; otherwise the stem has no key (proj-1230 is not a hit for
 *     proj-123).
 *   - Name comparison is case-insensitive; the .plan.md / .research.md
 *     suffixes are case-sensitive.
 *   - Layouts never mix: a flat plan reads only files directly in
 *     docs/specs/, a folder plan reads only files directly in its task
 *     folder.
 *   - Worst state wins over all paired files (invalid > open > approved >
 *     no-gate). Files are read in code-unit order of their names; on a tie
 *     the first file with the worst state gives researchPath, gateText and
 *     reason. No paired file: "no-gate". A paired entry that cannot be read
 *     (for example a folder named x.research.md): "invalid".
 *   - Known limit: a flat plan whose name has no task key and a research
 *     file with an unrelated name (notatki.plan.md and proj-123.research.md)
 *     cannot be paired; that plan is not guarded by that research file.
 *   - Paths: the reader resolves the project root and the plan path by real
 *     path itself (the nearest existing folder for a plan not yet on disk),
 *     so an unresolved root such as macOS /var vs /private/var cannot change
 *     the layout.
 *
 * Selector: readResearchGate asks selectGateReader() which reader to use.
 * This release has one branch, the `## Human gates` reader. A later
 * harness-written approval record adds its branch there, and every guard
 * keeps working unchanged.
 *
 * Self-attested limit: the `## Human gates` section is plain text that the
 * agent can edit. The reader cannot tell a self-recorded approval from a
 * real one and does not judge the quote; it only blocks a plan while the
 * gate line is open.
 *
 * Why old-syntax CommonJS: same rule as the hook launchers, so an old Node
 * can still parse the file. No optional chaining, no nullish coalescing, no
 * arrow functions, no ES module syntax. Requires only fs and path. Reads
 * files; never writes.
 */
"use strict";

var fs = require("fs");
var path = require("path");

var PLAN_SUFFIX = ".plan.md";
var RESEARCH_SUFFIX = ".research.md";
var SECTION_HEADING = "## Human gates";
var GATE_PREFIX = "approve research";
var SOURCE_HUMAN_GATES = "human-gates";
var STATE_RANK = { "no-gate": 0, approved: 1, open: 2, invalid: 3 };

var PERSON_OVERRIDE_TEXT =
  "If this block is wrong, the person (not the agent) can correct the gate in the research file or write the plan themselves; the agent must not edit the gate to get past this guard.";

var RECORD_TEXT =
  "When the person approves the research in a later message, strike through the research gate line and add, on that same line, the date and the person's exact words in backticks, for example 1. ~~Approve research~~ — 2026-01-02 (`ok`), then write the plan.";

var WAIT_TEXT =
  "The plan waits until the person approves the research and the approval is recorded (struck through, with the person's exact words).";

var REASON_NOT_STRUCK = "the research gate is not struck through";
var REASON_NO_QUOTE = "the research gate is struck through but has no non-empty quote of the person's words";
var REASON_CUT_QUOTE = "the quote of the person's words is not closed in the same list item";

function toSlashes(p) {
  return String(p).replace(/\\/g, "/");
}

function isBlank(text) {
  return String(text).trim() === "";
}

function startsWith(text, prefix) {
  return text.slice(0, prefix.length) === prefix;
}

function endsWith(text, suffix) {
  return text.length >= suffix.length && text.slice(text.length - suffix.length) === suffix;
}

/** True for a line that opens or closes a code fence (``` or ~~~). */
function fenceChar(line) {
  var t = line.replace(/^[ \t]+/, "");
  if (startsWith(t, "```")) return "`";
  if (startsWith(t, "~~~")) return "~";
  return "";
}

/** True for a `## ` heading line (level 2 exactly). */
function isLevelTwoHeading(line) {
  return startsWith(line, "## ");
}

/**
 * Text after the list marker when the line is a list item: optional indent,
 * then -, *, + or digits followed by . or ), then a space or tab.
 * @returns {string | null} the item text (marker and following blanks
 *   removed), or null when the line is not a list item
 */
function listItemText(line) {
  var i = 0;
  var n = line.length;
  while (i < n && (line.charAt(i) === " " || line.charAt(i) === "\t")) i++;
  if (i >= n) return null;
  var c = line.charAt(i);
  if (c === "-" || c === "*" || c === "+") {
    i++;
  } else {
    var start = i;
    while (i < n && line.charAt(i) >= "0" && line.charAt(i) <= "9") i++;
    if (i === start || i >= n) return null;
    if (line.charAt(i) !== "." && line.charAt(i) !== ")") return null;
    i++;
  }
  if (i >= n || (line.charAt(i) !== " " && line.charAt(i) !== "\t")) return null;
  while (i < n && (line.charAt(i) === " " || line.charAt(i) === "\t")) i++;
  return line.slice(i);
}

/** Item text is a research gate item: with "~~" removed it starts with "Approve research". */
function isResearchGateText(itemText) {
  return startsWith(itemText.split("~~").join("").toLowerCase(), GATE_PREFIX);
}

/**
 * Text after the closing "~~" when the "Approve research..." text is struck
 * through, or null when it is not.
 */
function textAfterStrike(itemText) {
  if (!startsWith(itemText, "~~")) return null;
  var close = itemText.indexOf("~~", 2);
  if (close === -1) return null;
  if (!startsWith(itemText.slice(2, close).toLowerCase(), GATE_PREFIX)) return null;
  return itemText.slice(close + 2);
}

/**
 * Backtick pairs on one line, in order.
 * @returns {{ approved: boolean, openTail: string | null }} approved when a
 *   pair has non-empty content; openTail is the text after a backtick that
 *   has no closing backtick on the line (null when every backtick pairs)
 */
function scanBackticks(rest) {
  var pos = 0;
  for (;;) {
    var open = rest.indexOf("`", pos);
    if (open === -1) return { approved: false, openTail: null };
    var close = rest.indexOf("`", open + 1);
    if (close === -1) return { approved: false, openTail: rest.slice(open + 1) };
    if (!isBlank(rest.slice(open + 1, close))) return { approved: true, openTail: null };
    pos = close + 1;
  }
}

/** True when the line holds a non-empty double-quoted quote ("...", “...”, „...”, „...“). */
function hasDoubleQuote(rest) {
  var i = 0;
  var n = rest.length;
  while (i < n) {
    var c = rest.charAt(i);
    var closers = null;
    if (c === "\"") closers = "\"";
    else if (c === "“") closers = "”";
    else if (c === "„") closers = "”“";
    if (closers === null) {
      i++;
      continue;
    }
    var j = i + 1;
    while (j < n && closers.indexOf(rest.charAt(j)) === -1) j++;
    if (j >= n) return false;
    if (!isBlank(rest.slice(i + 1, j))) return true;
    i = j + 1;
  }
  return false;
}

/**
 * State of one research gate item.
 * @param {string[]} lines all lines of the file (no line ends)
 * @param {number} index the gate line
 * @param {number} end first line after the section
 * @param {string} itemText the gate line without its list marker
 */
function itemState(lines, index, end, itemText) {
  var rest = textAfterStrike(itemText);
  if (rest === null) return { state: "open", reason: REASON_NOT_STRUCK };
  var ticks = scanBackticks(rest);
  if (ticks.approved) return { state: "approved", reason: "" };
  if (hasDoubleQuote(rest)) return { state: "approved", reason: "" };
  if (ticks.openTail === null) return { state: "open", reason: REASON_NO_QUOTE };
  var content = ticks.openTail;
  for (var k = index + 1; k < end; k++) {
    var line = lines[k];
    if (listItemText(line) !== null || isLevelTwoHeading(line) || fenceChar(line) !== "") break;
    var close = line.indexOf("`");
    if (close !== -1) {
      content += "\n" + line.slice(0, close);
      if (isBlank(content)) return { state: "open", reason: REASON_NO_QUOTE };
      return { state: "approved", reason: "" };
    }
    content += "\n" + line;
  }
  return { state: "open", reason: REASON_CUT_QUOTE };
}

/**
 * The state of the research gate items of one research file's text.
 * @param {string} text the research file
 * @returns {{ state: string, gateText: string, reason: string }}
 */
function readHumanGatesText(text) {
  if (typeof text !== "string") {
    return { state: "invalid", gateText: "", reason: "the research file is not text" };
  }
  var lines = text.split("\n");
  for (var a = 0; a < lines.length; a++) {
    if (endsWith(lines[a], "\r")) lines[a] = lines[a].slice(0, -1);
  }

  // Mark which lines are inside a code fence (the fence lines included).
  var fenced = [];
  var fence = "";
  for (var b = 0; b < lines.length; b++) {
    var fc = fenceChar(lines[b]);
    if (fence === "") {
      if (fc !== "") {
        fence = fc;
        fenced.push(true);
      } else {
        fenced.push(false);
      }
    } else {
      fenced.push(true);
      if (fc === fence) fence = "";
    }
  }

  var first = null;
  var firstOpen = null;
  var i = 0;
  while (i < lines.length) {
    if (fenced[i] || lines[i].replace(/[ \t]+$/, "") !== SECTION_HEADING) {
      i++;
      continue;
    }
    var start = i + 1;
    var end = start;
    while (end < lines.length && (fenced[end] || !isLevelTwoHeading(lines[end]))) end++;
    for (var k = start; k < end; k++) {
      if (fenced[k]) continue;
      var itemText = listItemText(lines[k]);
      if (itemText === null || !isResearchGateText(itemText)) continue;
      var result = itemState(lines, k, end, itemText);
      var entry = { gateText: itemText.replace(/[ \t]+$/, ""), state: result.state, reason: result.reason };
      if (first === null) first = entry;
      if (entry.state === "open" && firstOpen === null) firstOpen = entry;
    }
    i = end;
  }

  if (firstOpen !== null) return { state: "open", gateText: firstOpen.gateText, reason: firstOpen.reason };
  if (first !== null) return { state: "approved", gateText: first.gateText, reason: "" };
  return { state: "no-gate", gateText: "", reason: "" };
}

/**
 * Lowercase task key at the start of a file stem, or "" when it has none.
 * @param {string} stem file name without its suffix
 */
function taskKeyOf(stem) {
  var lower = String(stem).toLowerCase();
  var match = /^[a-z][a-z0-9_]*-[0-9]+/.exec(lower);
  if (!match) return "";
  var next = lower.charAt(match[0].length);
  if (next === "" || next === "-" || next === ".") return match[0];
  return "";
}

/**
 * Research file names (entries directly in docs/specs/) that pair with a
 * flat plan of this stem: same stem, or same task key (equals the key, or
 * starts with key + "-" or key + "."). Returned in code-unit order.
 * @param {string} planStem plan file name without .plan.md
 * @param {string[]} fileNames entry names
 * @returns {string[]}
 */
function pairFlatResearchNames(planStem, fileNames) {
  var stem = String(planStem).toLowerCase();
  var key = taskKeyOf(planStem);
  var out = [];
  for (var i = 0; i < fileNames.length; i++) {
    var name = fileNames[i];
    if (typeof name !== "string" || name.length <= RESEARCH_SUFFIX.length) continue;
    if (!endsWith(name, RESEARCH_SUFFIX)) continue;
    var r = name.slice(0, name.length - RESEARCH_SUFFIX.length).toLowerCase();
    if (r === stem) {
      out.push(name);
    } else if (key !== "" && (r === key || startsWith(r, key + "-") || startsWith(r, key + "."))) {
      out.push(name);
    }
  }
  return out.sort();
}

function realpathOrNull(p) {
  try {
    return fs.realpathSync.native ? fs.realpathSync.native(p) : fs.realpathSync(p);
  } catch (err) {
    return null;
  }
}

/**
 * Real path of a file that may not exist yet: the real path of its nearest
 * existing folder plus the remaining names; an existing file by its own
 * real path.
 */
function resolvePlanPath(absFile) {
  var own = realpathOrNull(absFile);
  if (own) return own;
  var remaining = [path.basename(absFile)];
  var dir = path.dirname(absFile);
  for (;;) {
    var realDir = realpathOrNull(dir);
    if (realDir) return path.join.apply(path, [realDir].concat(remaining));
    var parent = path.dirname(dir);
    if (parent === dir) return null;
    remaining.unshift(path.basename(dir));
    dir = parent;
  }
}

/** Entry names of a folder; [] when the folder does not exist. */
function listNames(dir) {
  try {
    return fs.readdirSync(dir);
  } catch (err) {
    if (err && (err.code === "ENOENT" || err.code === "ENOTDIR")) return [];
    throw err;
  }
}

/** The research file names that pair with the plan, and their folder. */
function pairedResearch(specsRoot, relToSpecs) {
  var segments = relToSpecs.split("/");
  if (segments.length === 1) {
    var name = segments[0];
    var stem = name.slice(0, name.length - PLAN_SUFFIX.length);
    return { dir: specsRoot, names: pairFlatResearchNames(stem, listNames(specsRoot)) };
  }
  var taskDir = path.join(specsRoot, segments[0]);
  var all = listNames(taskDir);
  var names = [];
  for (var i = 0; i < all.length; i++) {
    if (all[i].length > RESEARCH_SUFFIX.length && endsWith(all[i], RESEARCH_SUFFIX)) names.push(all[i]);
  }
  return { dir: taskDir, names: names.sort() };
}

/** The `## Human gates` reader for one research file. */
function readHumanGatesFile(absFile) {
  var text;
  try {
    text = fs.readFileSync(absFile, "utf8");
  } catch (err) {
    return { state: "invalid", gateText: "", reason: "the research file cannot be read" };
  }
  return readHumanGatesText(text);
}

/**
 * Selector: the reader for one research file. One branch in this release
 * (the `## Human gates` reader); a harness-record reader is added here.
 */
function selectGateReader() {
  return { source: SOURCE_HUMAN_GATES, selfAttested: true, readFile: readHumanGatesFile };
}

/**
 * The research gate state for a plan.
 * @param {string} projectRootAbs project root (resolved by real path here)
 * @param {string} planPathAbs the plan's path, inside docs/specs/ of the
 *   project, name ending .plan.md (the guard has checked this)
 * @returns {{ state: string, researchPath: string, gateText: string,
 *   source: string, selfAttested: boolean, reason: string }}
 */
function readResearchGate(projectRootAbs, planPathAbs) {
  var realRoot = realpathOrNull(projectRootAbs);
  if (!realRoot) throw new Error("the project root cannot be resolved");
  var realPlan = resolvePlanPath(path.resolve(planPathAbs));
  if (!realPlan) throw new Error("the plan path cannot be resolved");
  var specsRoot = path.join(realRoot, "docs", "specs");
  var rel = path.relative(specsRoot, realPlan);
  if (rel === "" || path.isAbsolute(rel)) throw new Error("the plan is not under docs/specs/");
  rel = toSlashes(rel);
  if (rel === ".." || startsWith(rel, "../")) throw new Error("the plan is not under docs/specs/");
  if (!endsWith(rel, PLAN_SUFFIX)) throw new Error("the path is not a *.plan.md file");

  var reader = selectGateReader();
  var paired = pairedResearch(specsRoot, rel);
  var best = null;
  for (var i = 0; i < paired.names.length; i++) {
    var abs = path.join(paired.dir, paired.names[i]);
    var one = reader.readFile(abs);
    if (best === null || STATE_RANK[one.state] > STATE_RANK[best.state]) {
      best = {
        state: one.state,
        researchPath: toSlashes(path.relative(realRoot, abs)),
        gateText: one.gateText,
        reason: one.reason,
      };
    }
  }
  if (best === null) best = { state: "no-gate", researchPath: "", gateText: "", reason: "" };
  return {
    state: best.state,
    researchPath: best.researchPath,
    gateText: best.gateText,
    source: reader.source,
    selfAttested: reader.selfAttested,
    reason: best.reason,
  };
}

function oneLine(text) {
  return String(text).replace(/[\r\n]+/g, " ");
}

/**
 * One-line refusal text for an open or invalid result; "" for a result
 * that allows the write. Never echoes the hook input and names no ticket.
 */
function blockMessage(result) {
  if (!result || (result.state !== "open" && result.state !== "invalid")) return "";
  var head;
  if (result.state === "invalid") {
    head =
      "the research gate of " + oneLine(result.researchPath) + " cannot be read" +
      (result.reason ? " (" + oneLine(result.reason) + ")" : "") + ".";
  } else {
    head =
      "the research gate in " + oneLine(result.researchPath) + " is open: " + oneLine(result.gateText) +
      (result.reason ? " (" + oneLine(result.reason) + ")" : "") + ".";
  }
  return head + " " + WAIT_TEXT + " " + RECORD_TEXT + " " + PERSON_OVERRIDE_TEXT;
}

module.exports = {
  readHumanGatesText: readHumanGatesText,
  taskKeyOf: taskKeyOf,
  pairFlatResearchNames: pairFlatResearchNames,
  readResearchGate: readResearchGate,
  blockMessage: blockMessage,
  PERSON_OVERRIDE_TEXT: PERSON_OVERRIDE_TEXT,
};

// GENERATED by adapters/claude/generate-hooks.mjs — do not edit; re-run the generator
