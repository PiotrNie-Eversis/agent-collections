/**
 * Agent Collections research gate guard for Pi.
 *
 * Shipped by the Agent Collections Pi adapter (source:
 * adapters/pi/assets/eversis-research-gate.ts, copied unchanged to
 * .pi/extensions/eversis-research-gate.ts by adapters/pi/generate.mjs).
 *
 * What it guards: Pi's edit and write tools on a plan file while the research
 * gate of its task is open. On tool_call for edit / write with a string
 * input.path, the handler decides only whether the path is a guarded plan:
 *   - the raw path has no ".." segment (a raw ".." is not guarded, the same
 *     rule as the Claude Code guard);
 *   - the path is normalised with Pi's own path steps (see "Paths" below) and
 *     resolved against ctx.cwd;
 *   - the project root (two folders above this file) and the target are
 *     taken by their real paths (a target not yet on disk: the real path of
 *     its nearest existing folder plus the rest; symlinked folders are
 *     followed). When either real path cannot be found (for example a win32
 *     path tested on another OS), the lexical paths are used;
 *   - the path is inside the project, under docs/specs/ (directly,
 *     docs/specs/<name>.plan.md, or at any depth,
 *     docs/specs/<task>/.../<name>.plan.md), and the file name ends with
 *     .plan.md.
 * Everything else is left alone (the handler returns undefined). For a
 * guarded plan the handler passes the plan path to readResearchGate and does
 * no pairing itself:
 *   - "no-gate" or "approved": the call goes ahead;
 *   - "open" or "invalid": { block: true, reason: blockMessage(result) } (the
 *     research file, the gate line or reason, how a real approval is recorded,
 *     and the person-only way out; never the tool input);
 *   - the reader throws or returns an unknown state: the call is blocked with
 *     the reason (Pi has no "ask" answer).
 *
 * Covered: plans in a task folder (folder layout) and plans directly in
 * docs/specs/ (flat layout). Not covered (and documented as such): bash and
 * powershell writes of a plan, MCP writes, a flat plan whose name has no task
 * key and a research file with an unrelated name (they cannot be paired), and
 * the truth of the `## Human gates` record, which the agent can edit
 * (self-attested: the reader cannot tell a self-recorded approval from a real
 * one and does not judge the quote). The file-exclusions extension
 * (eversis-file-exclusions.ts) blocks edit / write on
 * .pi/extensions/eversis-*.ts, so the agent cannot remove this file with Pi's
 * file tools.
 *
 * Paths: normalizePiPath is a self-contained minimal copy of the
 * normalizePiPath rule in the file-exclusions extension
 * (adapters/pi/assets/eversis-file-exclusions.ts), which copies Pi's own
 * normalizePath step for step: Unicode spaces, a leading "@", on win32 Git
 * Bash / MSYS / Cygwin / WSL drive paths (/c/..., /mnt/c/...), "~" (and "~\"
 * on win32), "file://" URLs; then it resolves against cwd with path.win32 on
 * win32 and path.posix elsewhere. normalizeForPlatform (also copied from that
 * file) removes a "\\?\" long-path prefix, turns "\" into "/", and on win32
 * strips an NTFS stream suffix and trailing dots and spaces of every
 * segment. Pi's read-path variants (AM/PM, NFD, curly quote) are not
 * applied. The guarded-plan check compares case-insensitively on win32 and
 * case-sensitively elsewhere (the Claude Code guard is case-sensitive on
 * every platform). The platform and the reader function are injectable
 * through config, so win32 rules can be tested on any OS.
 *
 * Reader: the same gate-state contract as the CommonJS reader
 * (adapters/claude/assets/eversis-gate-state.cjs), carried inside this file
 * because Pi loads one TypeScript file per extension. Both readers run the
 * same case table (adapters/lib/gate-state-cases.json) in their tests, and
 * blockMessage must give the same text, so a rule change must change both
 * and the table.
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
 * readResearchGate throws only on an unexpected error (for example the
 * project root cannot be resolved, or the path is not a plan under
 * docs/specs/); the handler blocks on an error.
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
 *   - Paths: the reader resolves the project root and the plan path by real
 *     path itself (the nearest existing folder for a plan not yet on disk).
 *
 * Selector: readResearchGate asks selectGateReader() which reader to use.
 * This release has one branch, the `## Human gates` reader. A later
 * harness-written approval record adds its branch there.
 *
 * Imports only Node built-ins. Reads files; never writes. No network.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type GateState = "no-gate" | "open" | "approved" | "invalid";
export type GateSource = "human-gates" | "harness-record";
export type GateResult = {
  state: GateState;
  researchPath: string;
  gateText: string;
  source: GateSource;
  selfAttested: boolean;
  reason: string;
};
export type TextResult = { state: GateState; gateText: string; reason: string };
/** What register() needs. Tests inject every value. */
export type Config = {
  root: string;
  home: string;
  platform: NodeJS.Platform;
  /** The gate-state reader; the default export uses this file's readResearchGate. */
  readResearchGate?: (projectRootAbs: string, planPathAbs: string) => GateResult;
};

/** The parts of Pi's extension API this file uses (no Pi import, so only Node built-ins are imported). */
interface PiLike {
  on(event: string, handler: (event: ToolEvent, ctx: ContextLike | undefined) => unknown): void;
}
interface ContextLike {
  cwd?: string;
}
interface ToolEvent {
  toolName: string;
  toolCallId?: string;
  input?: Record<string, unknown>;
}

const PLAN_SUFFIX = ".plan.md";
const RESEARCH_SUFFIX = ".research.md";
const SPECS_PREFIX = "docs/specs/";
const SECTION_HEADING = "## Human gates";
const GATE_PREFIX = "approve research";
const SOURCE_HUMAN_GATES: GateSource = "human-gates";
const STATE_RANK: Record<GateState, number> = { "no-gate": 0, approved: 1, open: 2, invalid: 3 };
const ERROR_TEXT = "the research gate of this plan could not be checked";
const GUARD_NAME = "eversis-research-gate";
const MAX_DETAIL = 200;

export const PERSON_OVERRIDE_TEXT =
  "If this block is wrong, the person (not the agent) can correct the gate in the research file or write the plan themselves; the agent must not edit the gate to get past this guard.";

const RECORD_TEXT =
  "When the person approves the research in a later message, strike through the research gate line and add, on that same line, the date and the person's exact words in backticks, for example 1. ~~Approve research~~ — 2026-01-02 (`ok`), then write the plan.";

const WAIT_TEXT =
  "The plan waits until the person approves the research and the approval is recorded (struck through, with the person's exact words).";

const REASON_NOT_STRUCK = "the research gate is not struck through";
const REASON_NO_QUOTE = "the research gate is struck through but has no non-empty quote of the person's words";
const REASON_CUT_QUOTE = "the quote of the person's words is not closed in the same list item";

// ---------------------------------------------------------------------------
// Reader: `## Human gates` text
// ---------------------------------------------------------------------------

function toSlashes(p: string): string {
  return String(p).replace(/\\/g, "/");
}

function isBlank(text: string): boolean {
  return String(text).trim() === "";
}

/** "`" or "~" for a line that opens or closes a code fence (``` or ~~~), else "". */
function fenceChar(line: string): string {
  const t = line.replace(/^[ \t]+/, "");
  if (t.startsWith("```")) return "`";
  if (t.startsWith("~~~")) return "~";
  return "";
}

/** True for a `## ` heading line (level 2 exactly). */
function isLevelTwoHeading(line: string): boolean {
  return line.startsWith("## ");
}

/**
 * Text after the list marker when the line is a list item: optional indent,
 * then -, *, + or digits followed by . or ), then a space or tab. Null when
 * the line is not a list item.
 */
function listItemText(line: string): string | null {
  let i = 0;
  const n = line.length;
  while (i < n && (line[i] === " " || line[i] === "\t")) i++;
  if (i >= n) return null;
  const c = line[i];
  if (c === "-" || c === "*" || c === "+") {
    i++;
  } else {
    const start = i;
    while (i < n && line[i] >= "0" && line[i] <= "9") i++;
    if (i === start || i >= n) return null;
    if (line[i] !== "." && line[i] !== ")") return null;
    i++;
  }
  if (i >= n || (line[i] !== " " && line[i] !== "\t")) return null;
  while (i < n && (line[i] === " " || line[i] === "\t")) i++;
  return line.slice(i);
}

/** Item text is a research gate item: with "~~" removed it starts with "Approve research". */
function isResearchGateText(itemText: string): boolean {
  return itemText.split("~~").join("").toLowerCase().startsWith(GATE_PREFIX);
}

/** Text after the closing "~~" when the "Approve research..." text is struck through, else null. */
function textAfterStrike(itemText: string): string | null {
  if (!itemText.startsWith("~~")) return null;
  const close = itemText.indexOf("~~", 2);
  if (close === -1) return null;
  if (!itemText.slice(2, close).toLowerCase().startsWith(GATE_PREFIX)) return null;
  return itemText.slice(close + 2);
}

/**
 * Backtick pairs on one line, in order: approved when a pair has non-empty
 * content; openTail is the text after a backtick that has no closing backtick
 * on the line (null when every backtick pairs).
 */
function scanBackticks(rest: string): { approved: boolean; openTail: string | null } {
  let pos = 0;
  for (;;) {
    const open = rest.indexOf("`", pos);
    if (open === -1) return { approved: false, openTail: null };
    const close = rest.indexOf("`", open + 1);
    if (close === -1) return { approved: false, openTail: rest.slice(open + 1) };
    if (!isBlank(rest.slice(open + 1, close))) return { approved: true, openTail: null };
    pos = close + 1;
  }
}

/** True when the line holds a non-empty double-quoted quote ("...", “...”, „...”, „...“). */
function hasDoubleQuote(rest: string): boolean {
  let i = 0;
  const n = rest.length;
  while (i < n) {
    const c = rest[i];
    let closers: string | null = null;
    if (c === "\"") closers = "\"";
    else if (c === "“") closers = "”";
    else if (c === "„") closers = "”“";
    if (closers === null) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < n && closers.indexOf(rest[j]) === -1) j++;
    if (j >= n) return false;
    if (!isBlank(rest.slice(i + 1, j))) return true;
    i = j + 1;
  }
  return false;
}

/** State of one research gate item (lines without line ends; end = first line after the section). */
function itemState(lines: string[], index: number, end: number, itemText: string): { state: GateState; reason: string } {
  const rest = textAfterStrike(itemText);
  if (rest === null) return { state: "open", reason: REASON_NOT_STRUCK };
  const ticks = scanBackticks(rest);
  if (ticks.approved) return { state: "approved", reason: "" };
  if (hasDoubleQuote(rest)) return { state: "approved", reason: "" };
  if (ticks.openTail === null) return { state: "open", reason: REASON_NO_QUOTE };
  let content = ticks.openTail;
  for (let k = index + 1; k < end; k++) {
    const line = lines[k];
    if (listItemText(line) !== null || isLevelTwoHeading(line) || fenceChar(line) !== "") break;
    const close = line.indexOf("`");
    if (close !== -1) {
      content += `\n${line.slice(0, close)}`;
      if (isBlank(content)) return { state: "open", reason: REASON_NO_QUOTE };
      return { state: "approved", reason: "" };
    }
    content += `\n${line}`;
  }
  return { state: "open", reason: REASON_CUT_QUOTE };
}

/** The state of the research gate items of one research file's text. Pure. */
export function readHumanGatesText(text: string): TextResult {
  if (typeof text !== "string") {
    return { state: "invalid", gateText: "", reason: "the research file is not text" };
  }
  const lines = text.split("\n").map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));

  // Mark which lines are inside a code fence (the fence lines included).
  const fenced: boolean[] = [];
  let fence = "";
  for (const line of lines) {
    const fc = fenceChar(line);
    if (fence === "") {
      if (fc !== "") fence = fc;
      fenced.push(fc !== "");
    } else {
      fenced.push(true);
      if (fc === fence) fence = "";
    }
  }

  type Entry = { gateText: string; state: GateState; reason: string };
  let first: Entry | null = null;
  let firstOpen: Entry | null = null;
  let i = 0;
  while (i < lines.length) {
    if (fenced[i] || lines[i].replace(/[ \t]+$/, "") !== SECTION_HEADING) {
      i++;
      continue;
    }
    const start = i + 1;
    let end = start;
    while (end < lines.length && (fenced[end] || !isLevelTwoHeading(lines[end]))) end++;
    for (let k = start; k < end; k++) {
      if (fenced[k]) continue;
      const itemText = listItemText(lines[k]);
      if (itemText === null || !isResearchGateText(itemText)) continue;
      const result = itemState(lines, k, end, itemText);
      const entry: Entry = { gateText: itemText.replace(/[ \t]+$/, ""), state: result.state, reason: result.reason };
      if (first === null) first = entry;
      if (entry.state === "open" && firstOpen === null) firstOpen = entry;
    }
    i = end;
  }

  if (firstOpen !== null) return { state: "open", gateText: firstOpen.gateText, reason: firstOpen.reason };
  if (first !== null) return { state: "approved", gateText: first.gateText, reason: "" };
  return { state: "no-gate", gateText: "", reason: "" };
}

// ---------------------------------------------------------------------------
// Reader: pairing and files
// ---------------------------------------------------------------------------

/** Lowercase task key at the start of a file stem, or "" when it has none. Pure. */
export function taskKeyOf(stem: string): string {
  const lower = String(stem).toLowerCase();
  const match = /^[a-z][a-z0-9_]*-[0-9]+/.exec(lower);
  if (!match) return "";
  const next = lower.charAt(match[0].length);
  if (next === "" || next === "-" || next === ".") return match[0];
  return "";
}

/**
 * Research file names (entries directly in docs/specs/) that pair with a flat
 * plan of this stem: same stem, or same task key (equals the key, or starts
 * with key + "-" or key + "."). Returned in code-unit order. Pure.
 */
export function pairFlatResearchNames(planStem: string, fileNames: string[]): string[] {
  const stem = String(planStem).toLowerCase();
  const key = taskKeyOf(planStem);
  const out: string[] = [];
  for (const name of fileNames) {
    if (typeof name !== "string" || name.length <= RESEARCH_SUFFIX.length) continue;
    if (!name.endsWith(RESEARCH_SUFFIX)) continue;
    const r = name.slice(0, name.length - RESEARCH_SUFFIX.length).toLowerCase();
    if (r === stem || (key !== "" && (r === key || r.startsWith(`${key}-`) || r.startsWith(`${key}.`)))) {
      out.push(name);
    }
  }
  return out.sort();
}

function nativeRealpath(target: string): string | null {
  try {
    return fs.realpathSync.native(target);
  } catch {
    return null;
  }
}

/**
 * Real path of a file that may not exist yet: the real path of its nearest
 * existing folder plus the remaining names; an existing file by its own real
 * path. Host path rules.
 */
function resolvePlanPath(absFile: string): string | null {
  const own = nativeRealpath(absFile);
  if (own) return own;
  const remaining = [path.basename(absFile)];
  let dir = path.dirname(absFile);
  for (;;) {
    const realDir = nativeRealpath(dir);
    if (realDir) return path.join(realDir, ...remaining);
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    remaining.unshift(path.basename(dir));
    dir = parent;
  }
}

/** Entry names of a folder; [] when the folder does not exist. */
function listNames(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === "ENOENT" || code === "ENOTDIR") return [];
    throw err;
  }
}

/** The research file names that pair with the plan, and their folder. */
function pairedResearch(specsRoot: string, relToSpecs: string): { dir: string; names: string[] } {
  const segments = relToSpecs.split("/");
  if (segments.length === 1) {
    const name = segments[0];
    const stem = name.slice(0, name.length - PLAN_SUFFIX.length);
    return { dir: specsRoot, names: pairFlatResearchNames(stem, listNames(specsRoot)) };
  }
  const taskDir = path.join(specsRoot, segments[0]);
  const names = listNames(taskDir).filter((n) => n.length > RESEARCH_SUFFIX.length && n.endsWith(RESEARCH_SUFFIX));
  return { dir: taskDir, names: names.sort() };
}

/** The `## Human gates` reader for one research file. */
function readHumanGatesFile(absFile: string): TextResult {
  let text: string;
  try {
    text = fs.readFileSync(absFile, "utf8");
  } catch {
    return { state: "invalid", gateText: "", reason: "the research file cannot be read" };
  }
  return readHumanGatesText(text);
}

/**
 * Selector: the reader for one research file. One branch in this release
 * (the `## Human gates` reader); a harness-record reader is added here.
 */
function selectGateReader(): { source: GateSource; selfAttested: boolean; readFile: (absFile: string) => TextResult } {
  return { source: SOURCE_HUMAN_GATES, selfAttested: true, readFile: readHumanGatesFile };
}

/**
 * The research gate state for a plan. planPathAbs must be inside docs/specs/
 * of the project and end with .plan.md (the guard has checked this); both
 * paths are resolved by real path here.
 */
export function readResearchGate(projectRootAbs: string, planPathAbs: string): GateResult {
  const realRoot = nativeRealpath(projectRootAbs);
  if (!realRoot) throw new Error("the project root cannot be resolved");
  const realPlan = resolvePlanPath(path.resolve(planPathAbs));
  if (!realPlan) throw new Error("the plan path cannot be resolved");
  const specsRoot = path.join(realRoot, "docs", "specs");
  let rel = path.relative(specsRoot, realPlan);
  if (rel === "" || path.isAbsolute(rel)) throw new Error("the plan is not under docs/specs/");
  rel = toSlashes(rel);
  if (rel === ".." || rel.startsWith("../")) throw new Error("the plan is not under docs/specs/");
  if (!rel.endsWith(PLAN_SUFFIX)) throw new Error("the path is not a *.plan.md file");

  const reader = selectGateReader();
  const paired = pairedResearch(specsRoot, rel);
  let best: { state: GateState; researchPath: string; gateText: string; reason: string } | null = null;
  for (const name of paired.names) {
    const abs = path.join(paired.dir, name);
    const one = reader.readFile(abs);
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

function oneLine(text: string): string {
  return String(text).replace(/[\r\n]+/g, " ");
}

/**
 * One-line refusal text for an open or invalid result; "" for a result that
 * allows the write. Never echoes the tool input and names no ticket. Same
 * text as the CommonJS reader.
 */
export function blockMessage(result: GateResult | null | undefined): string {
  if (!result || (result.state !== "open" && result.state !== "invalid")) return "";
  let head: string;
  if (result.state === "invalid") {
    head =
      `the research gate of ${oneLine(result.researchPath)} cannot be read` +
      (result.reason ? ` (${oneLine(result.reason)})` : "") +
      ".";
  } else {
    head =
      `the research gate in ${oneLine(result.researchPath)} is open: ${oneLine(result.gateText)}` +
      (result.reason ? ` (${oneLine(result.reason)})` : "") +
      ".";
  }
  return `${head} ${WAIT_TEXT} ${RECORD_TEXT} ${PERSON_OVERRIDE_TEXT}`;
}

// ---------------------------------------------------------------------------
// Paths (minimal copy of the file-exclusions extension's rule)
// ---------------------------------------------------------------------------

const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

function pathApi(platform: NodeJS.Platform): typeof path.posix {
  return platform === "win32" ? path.win32 : path.posix;
}

/** True when a raw path has a ".." segment (either slash style). */
function hasDotDotSegment(rawPath: string): boolean {
  return toSlashes(rawPath).split("/").includes("..");
}

/** Pi's normalizeWindowsShellPath: Git Bash, MSYS, Cygwin and WSL drive paths to native. Pure. */
function normalizeWindowsShellPath(filePath: string): string {
  if (!filePath.startsWith("/") || filePath.startsWith("//") || filePath.includes("\\")) return filePath;
  const match = filePath.match(/^\/(?:mnt\/|cygdrive\/)?([a-z])(?:\/(.*))?$/i);
  if (!match) return filePath;
  const suffix = match[2]?.replaceAll("/", "\\");
  return `${match[1].toUpperCase()}:\\${suffix ?? ""}`;
}

/**
 * Pi's normalizePath steps in Pi's order (Unicode spaces, "@", win32 shell
 * drive paths, "~" and win32 "~\", file:// URLs), with the injected platform
 * and home, then resolved against cwd. Same rule as normalizePiPath in
 * eversis-file-exclusions.ts. Pure.
 */
export function normalizePiPath(input: string, config: Config, cwd: string): string {
  const api = pathApi(config.platform);
  const win = config.platform === "win32";
  let normalized = input.replace(UNICODE_SPACES, " ");
  if (normalized.startsWith("@")) normalized = normalized.slice(1);
  if (win) normalized = normalizeWindowsShellPath(normalized);
  if (normalized === "~") {
    normalized = config.home;
  } else if (normalized.startsWith("~/") || (win && normalized.startsWith("~\\"))) {
    normalized = api.join(config.home, normalized.slice(2));
  } else if (/^file:\/\//.test(normalized)) {
    try {
      normalized = fileURLToPath(normalized, { windows: win });
    } catch {
      // Pi throws on a bad URL, so the tool fails anyway; keep the text.
    }
  }
  return api.resolve(cwd, normalized);
}

/**
 * Text rules before comparing: strip "\\?\" (and "\\?\UNC\"), turn "\" into
 * "/"; on win32 also strip an NTFS stream suffix and trailing dots and spaces
 * of every segment ("." and ".." stay). Same rule as normalizeForPlatform in
 * eversis-file-exclusions.ts. Pure.
 */
function normalizeForPlatform(input: string, platform: NodeJS.Platform): string {
  let p = input;
  if (p.startsWith("\\\\?\\UNC\\")) p = `\\\\${p.slice(8)}`;
  else if (p.startsWith("\\\\?\\") || p.startsWith("//?/")) p = p.slice(4);
  p = p.replace(/\\/g, "/");
  if (platform !== "win32") return p;
  const drive = /^[A-Za-z]:/.exec(p)?.[0] ?? "";
  let rest = p.slice(drive.length);
  const colon = rest.indexOf(":");
  if (colon !== -1) rest = rest.slice(0, colon);
  rest = rest
    .split("/")
    .map((segment) => (/^\.+$/.test(segment) ? segment : segment.replace(/[. ]+$/, "")))
    .join("/");
  return drive + rest;
}

/** "/" path of abs strictly inside root, or null when it is the root or outside. Pure. */
function relativeInside(root: string, abs: string, ci: boolean): string | null {
  const r = path.posix.normalize(root).replace(/(.)\/+$/, "$1");
  const a = path.posix.normalize(abs);
  const rk = ci ? r.toLowerCase() : r;
  const ak = ci ? a.toLowerCase() : a;
  if (ak === rk) return null;
  const prefix = rk.endsWith("/") ? rk : `${rk}/`;
  return ak.startsWith(prefix) ? a.slice(prefix.length).replace(/\/+$/, "") : null;
}

/** Real path; a missing target uses its nearest existing folder's real path plus the rest. */
function realPathWithAncestor(abs: string, api: typeof path.posix): string | null {
  let current = abs;
  const rest: string[] = [];
  for (;;) {
    const real = nativeRealpath(current);
    if (real !== null) return rest.length === 0 ? real : api.join(real, ...rest.reverse());
    const parent = api.dirname(current);
    if (parent === current) return null;
    rest.push(api.basename(current));
    current = parent;
  }
}

/**
 * True for docs/specs/<names>/<name>.plan.md (directly in docs/specs/ or at
 * any depth below it). The docs/specs/ folder part is case-insensitive when ci
 * is true; the .plan.md suffix is always case-sensitive, like the reader and
 * the Claude Code launcher, so a *.PLAN.md file is not guarded (the reader
 * would refuse it and the write would always be blocked).
 */
function isGuardedPlanRelative(rel: string | null, ci: boolean): boolean {
  if (rel === null) return false;
  const subject = ci ? rel.toLowerCase() : rel;
  if (!subject.startsWith(SPECS_PREFIX)) return false;
  const segments = rel.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) return false;
  if (segments.length < 3) return false;
  const name = segments[segments.length - 1];
  return name.length > PLAN_SUFFIX.length && name.endsWith(PLAN_SUFFIX);
}

/**
 * The plan path to pass to the reader when the tool path is a guarded plan,
 * or null when it is not. Real paths when both the root and the target
 * resolve; the lexical paths otherwise.
 */
export function guardedPlanPath(config: Config, cwd: string, input: string): string | null {
  if (typeof input !== "string" || input === "" || hasDotDotSegment(input)) return null;
  const { platform } = config;
  const api = pathApi(platform);
  const ci = platform === "win32";
  const abs = normalizePiPath(input, config, cwd);
  const realRoot = nativeRealpath(config.root);
  const realAbs = realPathWithAncestor(abs, api);
  if (realRoot !== null && realAbs !== null) {
    const rel = relativeInside(normalizeForPlatform(realRoot, platform), normalizeForPlatform(realAbs, platform), ci);
    return isGuardedPlanRelative(rel, ci) ? realAbs : null;
  }
  const rel = relativeInside(
    normalizeForPlatform(api.resolve(config.root), platform),
    normalizeForPlatform(abs, platform),
    ci,
  );
  return isGuardedPlanRelative(rel, ci) ? abs : null;
}

/** One line, at most MAX_DETAIL characters. */
function shortDetail(text: string): string {
  let line = String(text).replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
  if (line.length > MAX_DETAIL) line = `${line.slice(0, MAX_DETAIL)}...`;
  return line;
}

function errorReason(detail: string): string {
  return `${GUARD_NAME}: ${ERROR_TEXT}${detail ? ` (${shortDetail(detail)})` : ""}. ${PERSON_OVERRIDE_TEXT}`;
}

// ---------------------------------------------------------------------------
// Pi wiring
// ---------------------------------------------------------------------------

/** Wires the handler. Separate from the default export so tests can pass a config. */
export function register(pi: PiLike, config: Config): void {
  const read = config.readResearchGate ?? readResearchGate;
  pi.on("tool_call", (event: ToolEvent, ctx: ContextLike | undefined) => {
    if (!event || (event.toolName !== "edit" && event.toolName !== "write")) return undefined;
    const input = event.input ?? {};
    const toolPath = typeof input.path === "string" ? input.path : null;
    if (toolPath === null) return undefined;
    let planPath: string | null;
    try {
      planPath = guardedPlanPath(config, ctx?.cwd ?? config.root, toolPath);
    } catch {
      return undefined; // Not known to be a guarded plan: leave the call alone.
    }
    if (planPath === null) return undefined;
    try {
      const result = read(config.root, planPath);
      if (!result || !Object.hasOwn(STATE_RANK, result.state)) {
        return { block: true, reason: errorReason("the reader returned an unknown state") };
      }
      if (result.state === "open" || result.state === "invalid") {
        return { block: true, reason: blockMessage(result) };
      }
      return undefined;
    } catch (err) {
      return { block: true, reason: errorReason(err instanceof Error ? err.message : String(err)) };
    }
  });
}

export default function eversisResearchGate(pi: PiLike): void {
  register(pi, {
    // This file sits at <root>/.pi/extensions/.
    root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", ".."),
    home: os.homedir(),
    platform: process.platform,
  });
}
