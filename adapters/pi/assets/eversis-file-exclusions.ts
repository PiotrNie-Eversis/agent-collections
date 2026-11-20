/**
 * Agent Collections file exclusions for Pi.
 *
 * Shipped by the Agent Collections Pi adapter (source:
 * adapters/pi/assets/eversis-file-exclusions.ts, copied unchanged to
 * .pi/extensions/eversis-file-exclusions.ts by adapters/pi/generate.mjs).
 *
 * Pi itself reads no ignore file. This extension reads <project root>/.piignore
 * (gitignore syntax; the project root is two folders above this file) at
 * runtime, caches the parsed rules by file modification time (an edit on disk
 * takes effect on the next tool call, no reload needed) and enforces them in
 * Pi's own tools. It is the fourth sibling of .cursorignore, .claudeignore and
 * .opencodeignore: the installer keeps the same shared list in all four files.
 *
 * Hooks:
 * - tool_call, edit / write on .piignore or .pi/extensions/eversis-*.ts: always
 *   blocked, in every mode and also when .piignore is missing (self-unblocking
 *   guard). The check uses the path rule below, case folding and file identity
 *   (bigint dev + ino), so another case, a symlink or a hard link to a
 *   protected file is blocked too. The reason asks the agent to ask the person
 *   to change the exclusion list.
 * - tool_call, read / edit / write, and grep / ls with an explicit path: an
 *   excluded path is blocked. The reason names the rule and suggests a better
 *   action (for example `npm ls <pkg>` for a lockfile, the source file for build
 *   output, asking the person for a secret value). File contents never appear
 *   in a reason.
 * - PDF redirect: when read, or an explicit grep / ls path, hits a
 *   PDF that only a pure PDF class rule ("*.pdf" or "**\/*.pdf") excludes, the
 *   reason sends the agent to the pdf-reader MCP: "call
 *   mcp__pdf_reader__outline from codemode (find it with searchTools()), then
 *   mcp__pdf_reader__read with pages, or mcp__pdf_reader__search" (the prefix of
 *   the reader server actually configured is used). When no reader server is
 *   configured, the reason asks the person to enable pdf-reader. A PDF excluded
 *   by any other rule (for example dist/x.pdf through dist/) gets the normal
 *   reason.
 * - tool_call, MCP file readers (pdf-reader): see "MCP file
 *   readers" below.
 * - tool_call, bash / powershell: a heuristic. A common read command (POSIX:
 *   cat, head, tail, less, more, sed (any sed without -i / --in-place), awk,
 *   rg, grep, base64, xxd; PowerShell:
 *   Get-Content, gc, type, cat, Select-String, Format-Hex) with an excluded path
 *   argument is blocked. Package-manager, build and git commands (npm, pnpm,
 *   yarn, bun, npx, node, git, make, tsc) are never blocked. The command is
 *   split on ;, &&, ||, |, & and newlines, and each part is checked on its own.
 *   Pattern options (-e, -f, --regexp, --file, -Pattern) count only for the
 *   pattern-first commands (rg, grep, sed, awk, Select-String), so `tail -f`,
 *   `cat -e` or `less -f` still check the file after them. PowerShell
 *   -Path / -LiteralPath / -LP / -PSPath values (any case, also -Path:value)
 *   are always files, and PowerShell comma lists (`-Path .env,src/a.ts`,
 *   `Get-Content .env,b.txt`) are split into separate paths.
 *   `sed -i` / `--in-place` edits the file in place and prints nothing to the
 *   agent, so it is not a read here; like other shell writes it is not checked
 *   (heuristic limit). Every other sed prints the file, so it is a read (S8).
 *   Variables, globs, xargs, find -exec, scripts and many other forms get past
 *   it, and shell writes to .piignore are not caught: it is not a guarantee.
 *   EVERSIS_FILE_EXCLUSIONS=warn turns only this shell check into a notice; the
 *   file-tool blocks and the guard stay on.
 * - tool_result, grep / find / ls: result lines (grep matches and context
 *   lines, find paths, ls entries) whose path is excluded are dropped, Pi's
 *   trailing notice block is kept, and "[N results hidden by .piignore]" is
 *   appended. Hidden grep hits still count toward Pi's match limit. The text in
 *   details.truncation.content (shown in the UI, not sent to the model) is
 *   filtered the same way.
 * - No .piignore: only the self-unblocking guard applies.
 *
 * One path rule everywhere (file tools, the guard, explicit grep / ls paths,
 * result filtering, shell path tokens):
 * 1. normalizePiPath copies Pi's normalizePath (dist/utils/paths.js, the same
 *    in Pi 1.5.0 and 1.5.2) step for step, in Pi's order: Unicode spaces, a
 *    leading "@", on win32 Git Bash / MSYS / Cygwin / WSL drive paths, "~" (and
 *    "~\" on win32), "file://" URLs; then it resolves against cwd. It uses the
 *    injected platform: path.win32 and fileURLToPath(url, { windows: true }) on
 *    win32, path.posix elsewhere, so Windows rules can be tested on any OS.
 * 2. resolvePiReadPath picks the file Pi's read tool would open (Pi's
 *    resolveReadPath variants: AM/PM narrow no-break space, NFD, "'" -> "’").
 * 3. normalizeForPlatform removes a "\\?\" long-path prefix and turns "\" into
 *    "/"; on win32 it also strips an NTFS stream suffix (".env::$DATA") and
 *    trailing dots and spaces of every path segment, as Windows does.
 * 4. Two project-relative candidates are checked: the lexical path (symlinks
 *    not followed) and the real path (fs.realpathSync.native, which also
 *    expands 8.3 short names; a missing target uses its nearest existing
 *    ancestor's real path plus the rest). The path is excluded when either one
 *    is. A path whose two candidates both lie outside the root is never matched.
 * 5. Matching folds case on macOS and Windows (rule and path), and compares
 *    both in Unicode NFC form.
 *
 * Matcher: the gitignore subset the shared list and the area profiles need:
 * blank lines and # comments, "!" negation, a leading "/" or an inner "/" as a
 * root anchor, a trailing "/" for folders, "*", "?", "**", character classes,
 * and "last match wins". A path inside an excluded folder stays excluded; a
 * negation cannot re-include it, as in git.
 *
 * MCP file readers (pdf-reader):
 * - Reader servers are servers named "pdf-reader", or whose command / args
 *   contain "@sylphx/pdf-reader-mcp" or "@sylphx/anymd". They are read from the
 *   "mcpServers" key of the project <root>/.pi/mcp.json, of <cwd>/.pi/mcp.json
 *   (Pi itself reads the project file from its working folder, and only for
 *   trusted projects: Pi dist/extensions/mcp/config.js) and of the user-level
 *   mcp.json in Pi's agent folder ($PI_CODING_AGENT_DIR, else ~/.pi/agent), each
 *   with an mtime cache. A missing or invalid file counts as no servers.
 * - Tool names follow Pi's createMcpToolName (copied, Pi 1.5.2
 *   @earendil-works/pi-mcp/dist/naming.js, Pi 1.5.0 dist/extensions/mcp/tools.js):
 *   "mcp__<server>__<tool>" with every character outside [A-Za-z0-9_] turned
 *   into "_", and a "_<8 hex>" hash suffix when the name is over 64 characters
 *   or collides. So server "pdf-reader" gives mcp__pdf_reader__read; Pi never
 *   produces a name with "pdf-reader" in it. The prefix mcp__pdf_reader__ is
 *   always a reader prefix, even with no config. A prefix longer than 55
 *   characters (Pi's hash cut-off) is cut to its first 55 characters.
 * - Known tools are outline, read, search and inspect; any other name with a
 *   reader prefix (also a hash-suffixed one) is blocked, so a new reader tool
 *   cannot read around the list.
 * - Arguments fail closed: every string and string-array value at any depth is
 *   checked like read, except values of known non-path fields (NON_PATH_FIELDS)
 *   and web URLs (^https?://). A value with a glob character (*, ?, [) is
 *   blocked, because the reader would expand it. An empty value is blocked
 *   (the reader may take it as the working folder). A value that is an existing
 *   folder is blocked (pdf-reader reads whole folders, and Pi cannot filter files inside). An
 *   excluded path is blocked, except a PDF excluded only by the PDF class.
 * - search with no or empty "sources" is blocked: pdf-reader then searches the
 *   current directory (its tool schema says so).
 * - Pi's resource tools (read_mcp_resource, list_mcp_resources,
 *   list_mcp_resource_templates) are blocked when "server" names a reader.
 * - Codemode calls are nested calls with the same toolName and input, so they
 *   are checked the same way. Warn mode does not apply. Only with a .piignore.
 * - Limits: a reader registered by another extension (pi.registerMcpServer) or
 *   installed under another package name is not recognised; other MCP servers
 *   are not checked. In Claude Code and Cursor the pdf-reader MCP is not
 *   restricted by path at all (see the Pi guide).
 *
 * Limits (also in the Pi guide): paths outside the project root (for example
 * ~/.aws/credentials or ../other/.env) are never matched; the shell check is a heuristic; the person's
 * own "!" commands (user_bash) and MCP tools other than the readers above are
 * not covered;
 * .pi/extensions/ loads only after Pi project trust, so without trust nothing
 * is enforced; a hard link to an ordinary excluded file is not detected; a
 * WSL folder with per-directory case sensitivity is still folded (blocks more,
 * the safe direction). Full isolation needs an isolated workspace (a separate
 * container or VM without the secrets).
 *
 * Pi-only: Cursor, Claude Code and OpenCode read their own ignore files.
 * No runtime dependency (type-only import from Pi), no network, no file writes
 * and no shell: it only reads .piignore, the Pi mcp.json files named above and
 * file metadata.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";

export const MODE_ENV = "EVERSIS_FILE_EXCLUSIONS";
export const IGNORE_FILE = ".piignore";
export const PROTECTED_REASON =
  "This file holds the agent's file-exclusion list or a framework extension; only the person may change it. " +
  "Ask the person to change the exclusion list (.piignore) if a file must be readable.";

/** One parsed .piignore line. */
export type Rule = { pattern: string; negated: boolean; dirOnly: boolean; anchored: boolean; source: string };
/** Matcher result. `path` is the project-relative path that matched, when known. */
export type Match = { excluded: boolean; rule?: string; path?: string };
/** What register() needs. Tests inject every value. */
export type Config = { root: string; home: string; platform: NodeJS.Platform; env: Record<string, string | undefined> };
/** File identity, compared as bigint like Pi's getFileRevision (NTFS / ReFS ids exceed 2^53). */
export type FileIdentity = { dev: bigint; ino: bigint };

const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;
const NARROW_NO_BREAK_SPACE = "\u202F";
const PROTECTED_RE = /^(?:\.piignore|\.pi\/extensions\/eversis-[^/]*\.ts)$/;
const NEVER_BLOCKED = new Set(["npm", "pnpm", "yarn", "bun", "npx", "node", "git", "make", "tsc"]);
const POSIX_READERS = new Set(["cat", "head", "tail", "less", "more", "sed", "awk", "rg", "grep", "base64", "xxd"]);
const POWERSHELL_READERS = new Set(["get-content", "gc", "type", "cat", "select-string", "format-hex"]);
/** Commands whose first positional argument is a pattern or program, not a file. */
const PATTERN_FIRST = new Set(["rg", "grep", "sed", "awk", "select-string"]);
/**
 * Options whose value is the pattern or program (then every positional is a file).
 * Only for PATTERN_FIRST commands: for `tail -f`, `cat -e` or `less -f` the
 * letter is a plain flag and the next word is still a file.
 */
const PATTERN_OPTIONS = new Set(["-e", "--regexp", "--expression", "-pattern", "-f", "--file"]);
/**
 * PowerShell parameters whose value is a file (`-Path .env`, `-LiteralPath:.env`,
 * and the aliases `-LP` / `-PSPath`), any case.
 */
const POWERSHELL_PATH_RE = /^-(?:path|literalpath|lp|pspath)(?::(.*))?$/i;
/** sed in-place options (`-i`, `-i.bak`, `-Ei`, `--in-place`, `--in-place=.bak`): the file is written, not shown. */
const SED_IN_PLACE_RE = /^(?:-[A-Za-z]*i.*|--in-place(?:=.*)?)$/;
/** Wrappers skipped before the command name. */
const PREFIX_WORDS = new Set(["sudo", "env", "command", "exec", "time", "nice", "nohup"]);

interface ToolEvent {
  toolName: string;
  input?: Record<string, unknown>;
}
interface ToolResultEvent extends ToolEvent {
  content?: Array<{ type: string; text?: string }>;
  details?: unknown;
  isError?: boolean;
}

function pathApi(platform: NodeJS.Platform): typeof path.posix {
  return platform === "win32" ? path.win32 : path.posix;
}

function caseInsensitive(platform: NodeJS.Platform): boolean {
  return platform === "darwin" || platform === "win32";
}

// ---------------------------------------------------------------------------
// Matcher
// ---------------------------------------------------------------------------

/** Parses gitignore text into rules, in file order. Pure. */
export function parseIgnore(text: string): Rule[] {
  const rules: Rule[] = [];
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    // Trailing spaces are ignored unless escaped with "\".
    let line = raw.replace(/(?<!\\)\s+$/, "");
    if (line === "" || line.startsWith("#")) continue;
    let negated = false;
    if (line.startsWith("!")) {
      negated = true;
      line = line.slice(1);
    } else if (line.startsWith("\\!") || line.startsWith("\\#")) {
      line = line.slice(1);
    }
    let dirOnly = false;
    if (line.endsWith("/")) {
      dirOnly = true;
      line = line.replace(/\/+$/, "");
    }
    let anchored = line.includes("/");
    if (line.startsWith("/")) {
      anchored = true;
      line = line.replace(/^\/+/, "");
    }
    if (line === "") continue;
    rules.push({ pattern: line, negated, dirOnly, anchored, source: raw.trim() });
  }
  return rules;
}

function globToRegexSource(pattern: string): string {
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "*") {
      if (pattern[i + 1] === "*") {
        const atStart = i === 0 || pattern[i - 1] === "/";
        const atEnd = i + 2 === pattern.length || pattern[i + 2] === "/";
        if (atStart && atEnd) {
          if (i + 2 === pattern.length) {
            out += ".*"; // "x/**": everything inside
          } else {
            out += "(?:.*/)?"; // "**/" or "/**/": zero or more folders
            i++; // the "/" after "**"
          }
          i++;
          continue;
        }
        i++;
        out += "[^/]*";
        continue;
      }
      out += "[^/]*";
    } else if (c === "?") {
      out += "[^/]";
    } else if (c === "[") {
      const end = pattern.indexOf("]", i + 2);
      if (end === -1) {
        out += "\\[";
      } else {
        let body = pattern.slice(i + 1, end);
        if (body.startsWith("!")) body = `^${body.slice(1)}`;
        out += `[${body.replace(/\\/g, "\\\\")}]`;
        i = end;
      }
    } else if (c === "\\" && i + 1 < pattern.length) {
      i++;
      out += pattern[i].replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
    } else {
      out += c.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
    }
  }
  return out;
}

const regexCache = new WeakMap<Rule, Map<boolean, RegExp>>();

function ruleRegex(rule: Rule, ci: boolean): RegExp {
  let byCase = regexCache.get(rule);
  if (!byCase) {
    byCase = new Map();
    regexCache.set(rule, byCase);
  }
  let re = byCase.get(ci);
  if (!re) {
    re = new RegExp(`^${globToRegexSource(rule.pattern.normalize("NFC"))}$`, ci ? "i" : "");
    byCase.set(ci, re);
  }
  return re;
}

function ruleMatches(rule: Rule, relPath: string, isDir: boolean, ci: boolean): boolean {
  if (rule.dirOnly && !isDir) return false;
  const subject = rule.anchored ? relPath : relPath.slice(relPath.lastIndexOf("/") + 1);
  return ruleRegex(rule, ci).test(subject);
}

/** Last match wins for one path, without the parent-folder check. */
function lastMatch(rules: readonly Rule[], relPath: string, isDir: boolean, ci: boolean): Match {
  let result: Match = { excluded: false };
  for (const rule of rules) {
    if (ruleMatches(rule, relPath, isDir, ci)) {
      result = rule.negated ? { excluded: false } : { excluded: true, rule: rule.source };
    }
  }
  return result;
}

/**
 * Matches a project-relative "/" path. A path inside an excluded folder is
 * excluded with that folder's rule, and a negation cannot re-include it. Pure.
 */
export function matchPath(rules: readonly Rule[], relPath: string, isDir: boolean, caseInsensitive: boolean): Match {
  const rel = relPath.normalize("NFC").replace(/^\.\/+/, "").replace(/\/+$/, "");
  if (rules.length === 0 || rel === "" || rel === ".") return { excluded: false };
  const segments = rel.split("/");
  for (let i = 1; i < segments.length; i++) {
    const parent = segments.slice(0, i).join("/");
    const m = lastMatch(rules, parent, true, caseInsensitive);
    if (m.excluded) return { ...m, path: rel };
  }
  const m = lastMatch(rules, rel, isDir, caseInsensitive);
  return m.excluded ? { ...m, path: rel } : m;
}

type CacheEntry = { key: string; rules: Rule[] };
const rulesCache = new Map<string, CacheEntry>();

/** Rules of <root>/.piignore, cached by size and modification time. Missing file -> []. */
export function loadRules(root: string): Rule[] {
  const file = path.join(root, IGNORE_FILE);
  let key: string;
  try {
    const stat = fs.statSync(file, { bigint: true });
    if (!stat.isFile()) return [];
    key = `${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}:${stat.ino}`;
  } catch {
    rulesCache.delete(file);
    return [];
  }
  const cached = rulesCache.get(file);
  if (cached && cached.key === key) return cached.rules;
  let rules: Rule[] = [];
  try {
    rules = parseIgnore(fs.readFileSync(file, "utf8"));
  } catch {
    rules = [];
  }
  rulesCache.set(file, { key, rules });
  return rules;
}

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

/** Pi's normalizeWindowsShellPath: Git Bash, MSYS, Cygwin and WSL drive paths to native. Pure. */
function normalizeWindowsShellPath(filePath: string): string {
  if (!filePath.startsWith("/") || filePath.startsWith("//") || filePath.includes("\\")) return filePath;
  const match = filePath.match(/^\/(?:mnt\/|cygdrive\/)?([a-z])(?:\/(.*))?$/i);
  if (!match) return filePath;
  const suffix = match[2]?.replaceAll("/", "\\");
  return `${match[1].toUpperCase()}:\\${suffix ?? ""}`;
}

/**
 * Pi's normalizePath steps in Pi's order (Unicode spaces, "@", win32 shell drive
 * paths, "~" and win32 "~\", file:// URLs), with the injected platform and home,
 * then resolved against cwd. Pure.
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

function exists(target: string): boolean {
  try {
    fs.accessSync(target, fs.constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/** The file Pi's read tool would open: Pi's resolveReadPath variants, in Pi's order. */
export function resolvePiReadPath(absPath: string): string {
  if (exists(absPath)) return absPath;
  const amPm = absPath.replace(/ (AM|PM)\./gi, `${NARROW_NO_BREAK_SPACE}$1.`);
  if (amPm !== absPath && exists(amPm)) return amPm;
  const nfd = absPath.normalize("NFD");
  if (nfd !== absPath && exists(nfd)) return nfd;
  const curly = absPath.replace(/'/g, "\u2019");
  if (curly !== absPath && exists(curly)) return curly;
  const nfdCurly = nfd.replace(/'/g, "\u2019");
  if (nfdCurly !== absPath && exists(nfdCurly)) return nfdCurly;
  return absPath;
}

/**
 * Text rules before matching: strip "\\?\" (and "\\?\UNC\"), turn "\" into "/";
 * on win32 also strip an NTFS stream suffix and trailing dots and spaces of every
 * segment ("." and ".." stay). Pure.
 */
export function normalizeForPlatform(input: string, platform: NodeJS.Platform): string {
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

/** "/" path of abs inside root, "" for the root itself, or null when outside. Pure. */
function relativeInside(root: string, abs: string, ci: boolean): string | null {
  const r = path.posix.normalize(root).replace(/(.)\/+$/, "$1");
  const a = path.posix.normalize(abs);
  const rk = ci ? r.toLowerCase() : r;
  const ak = ci ? a.toLowerCase() : a;
  if (ak === rk) return "";
  const prefix = rk.endsWith("/") ? rk : `${rk}/`;
  return ak.startsWith(prefix) ? a.slice(prefix.length).replace(/\/+$/, "") : null;
}

function nativeRealpath(target: string): string | null {
  try {
    return fs.realpathSync.native(target);
  } catch {
    return null;
  }
}

/** Real path; a missing target uses its nearest existing ancestor's real path plus the rest. */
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

function openedPath(config: Config, cwd: string, input: string): string {
  return resolvePiReadPath(normalizePiPath(input, config, cwd));
}

function pathsFromAbs(config: Config, abs: string): string[] {
  const { platform } = config;
  const api = pathApi(platform);
  const ci = caseInsensitive(platform);
  const out: string[] = [];
  const lexical = relativeInside(
    normalizeForPlatform(api.resolve(config.root), platform),
    normalizeForPlatform(abs, platform),
    ci,
  );
  if (lexical !== null) out.push(lexical);
  const realRoot = nativeRealpath(config.root);
  const realAbs = realPathWithAncestor(abs, api);
  if (realRoot !== null && realAbs !== null) {
    const real = relativeInside(normalizeForPlatform(realRoot, platform), normalizeForPlatform(realAbs, platform), ci);
    if (real !== null && !out.includes(real)) out.push(real);
  }
  return out;
}

/**
 * Lexical and real project-relative paths of a tool path that lie inside the
 * root (0-2 entries, "/" separators, "" for the root itself).
 */
export function projectPaths(config: Config, cwd: string, input: string): string[] {
  return pathsFromAbs(config, openedPath(config, cwd, input));
}

function isDirectory(target: string): boolean {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

/** Excluded when any projectPaths entry matches. A missing isDir is read from disk. */
export function isExcludedPath(rules: readonly Rule[], config: Config, cwd: string, input: string, isDir: boolean): Match {
  if (rules.length === 0) return { excluded: false };
  const abs = openedPath(config, cwd, input);
  const dir = isDir || isDirectory(abs);
  const ci = caseInsensitive(config.platform);
  for (const rel of pathsFromAbs(config, abs)) {
    const m = matchPath(rules, rel, dir, ci);
    if (m.excluded) return m;
  }
  return { excluded: false };
}

/** dev + ino as bigint, or null when the file cannot be read. */
export function fileIdentity(target: string): FileIdentity | null {
  try {
    const stat = fs.statSync(target, { bigint: true });
    return { dev: stat.dev, ino: stat.ino };
  } catch {
    return null;
  }
}

/** True when both identities are known, non-zero and equal (bigint compare). */
export function sameIdentity(a: FileIdentity | null, b: FileIdentity | null): boolean {
  return a !== null && b !== null && a.ino !== 0n && a.dev === b.dev && a.ino === b.ino;
}

function protectedFiles(root: string): string[] {
  const files = [path.join(root, IGNORE_FILE)];
  const dir = path.join(root, ".pi", "extensions");
  try {
    for (const name of fs.readdirSync(dir)) {
      if (/^eversis-.*\.ts$/i.test(name)) files.push(path.join(dir, name));
    }
  } catch {
    // No extensions folder: only .piignore.
  }
  return files;
}

/**
 * True for .piignore and .pi/extensions/eversis-*.ts: by the two-path rule with
 * case folding, or by file identity (a hard link under another name).
 */
export function isProtectedPath(config: Config, cwd: string, input: string): boolean {
  const ci = caseInsensitive(config.platform);
  const abs = openedPath(config, cwd, input);
  for (const rel of pathsFromAbs(config, abs)) {
    const subject = rel.normalize("NFC");
    if (ci ? PROTECTED_RE.test(subject.toLowerCase()) : PROTECTED_RE.test(subject)) return true;
  }
  const target = fileIdentity(abs);
  if (target === null) return false;
  return protectedFiles(config.root).some((file) => sameIdentity(target, fileIdentity(file)));
}

// ---------------------------------------------------------------------------
// Reasons
// ---------------------------------------------------------------------------

const LOCKFILES = new Set([
  "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb", "composer.lock",
  "gemfile.lock", "poetry.lock", "cargo.lock", "go.sum",
]);
const BUILD_RULES = new Set([
  "node_modules/", "dist/", "build/", ".next/", "coverage/", "out/", "target/", ".turbo/", ".cache/",
  "*.map", "*.min.js", "*.min.css",
]);
const LOG_RULES = new Set(["*.log", "logs/"]);
const MEDIA_RE = /^\*\.(png|jpe?g|gif|webp|ico|mp4|mov|mp3|pdf|zip|tar|gz|tgz|7z|rar)$/i;
const SECRET_RE = /^(\.env.*|\*\.secret|\*\.pem|\*\.key|\*\.p12|\*\.pfx|id_rsa\*)$/i;

/**
 * Short block reason: the path, the rule and a better action. Never file
 * contents, never a claim of full protection. Pure.
 */
export function blockReason(relPath: string, rule: string, action: "read" | "write" = "read"): string {
  const r = rule.replace(/^\//, "").toLowerCase();
  const base = relPath.slice(relPath.lastIndexOf("/") + 1).toLowerCase();
  const head = `${relPath} is excluded from the agent by .piignore (rule \`${rule}\`)`;
  if (PROTECTED_RE.test(relPath)) return `${head}. ${PROTECTED_REASON}`;
  if (r.startsWith(".cursor")) return `${head}: Cursor packaging; Pi uses .pi/.`;
  if (LOCKFILES.has(r) || LOCKFILES.has(base)) {
    return action === "write"
      ? `${head}: lockfile. Change package.json and let the package manager update the lockfile.`
      : `${head}: lockfile. Use \`npm ls <pkg>\` (or your package manager's equivalent) or read package.json instead.`;
  }
  if (BUILD_RULES.has(r)) {
    return action === "write"
      ? `${head}: build output or generated file. Change the source file or run the build instead.`
      : `${head}: build output, dependency or generated file. Read the source file instead.`;
  }
  if (LOG_RULES.has(r)) return `${head}: log file. Ask the person for the relevant lines.`;
  if (MEDIA_RE.test(r)) return `${head}: media or archive file. Ask the person to describe what you need from it.`;
  if (SECRET_RE.test(r)) return `${head}: secret file. Ask the person for the specific value you need.`;
  return `${head}. Ask the person if you need this file.`;
}

// ---------------------------------------------------------------------------
// Shell heuristic
// ---------------------------------------------------------------------------

/** Splits a command into parts (;, &&, ||, |, &, newline, subshells) of unquoted tokens. */
function splitShell(command: string, tool: "bash" | "powershell"): string[][] {
  const escape = tool === "powershell" ? "`" : "\\";
  const parts: string[][] = [];
  let tokens: string[] = [];
  let current = "";
  let hasToken = false;
  let quote: string | null = null;
  const endToken = () => {
    if (hasToken) tokens.push(current);
    current = "";
    hasToken = false;
  };
  const endPart = () => {
    endToken();
    if (tokens.length > 0) parts.push(tokens);
    tokens = [];
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote !== null) {
      if (c === quote) quote = null;
      else if (quote === '"' && c === escape && i + 1 < command.length) current += command[++i];
      else current += c;
      continue;
    }
    if (c === escape && i + 1 < command.length) {
      current += command[++i];
      hasToken = true;
    } else if (c === "'" || c === '"') {
      quote = c;
      hasToken = true;
    } else if (c === "&" && (current.endsWith(">") || command[i + 1] === ">")) {
      current += c; // 2>&1, &>file
      hasToken = true;
    } else if (c === ";" || c === "\n" || c === "|" || c === "&" || c === "(" || c === ")" || (c === "`" && tool === "bash")) {
      endPart();
    } else if (/\s/.test(c)) {
      endToken();
    } else {
      current += c;
      hasToken = true;
    }
  }
  endPart();
  return parts;
}

/**
 * File arguments of one command part, or [] when it is not a read command.
 * PowerShell `-Path` / `-LiteralPath` values are files and never taken for the
 * Select-String pattern, wherever they appear in the command.
 */
function readArguments(tokens: string[], tool: "bash" | "powershell"): string[] {
  let i = 0;
  while (i < tokens.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i]) || PREFIX_WORDS.has(tokens[i]))) i++;
  if (i >= tokens.length) return [];
  const name = tokens[i].replace(/^.*[\\/]/, "").toLowerCase();
  if (NEVER_BLOCKED.has(name)) return [];
  const readers = tool === "powershell" ? POWERSHELL_READERS : POSIX_READERS;
  if (!readers.has(name)) return [];
  const args = tokens.slice(i + 1);
  // sed prints the file unless it edits in place (also without -n).
  if (name === "sed" && args.some((a) => SED_IN_PLACE_RE.test(a))) return [];
  const positionals: string[] = [];
  const namedFiles: string[] = [];
  let patternGiven = false;
  for (let j = 0; j < args.length; j++) {
    const arg = args[j];
    const lower = arg.toLowerCase();
    if (/^\d*>>?&\d*-?$/.test(arg) || /^(?:\d*|&)>>?\S+$/.test(arg)) continue; // 2>&1, >out.log
    if (/^(?:\d*|&)>>?$/.test(arg) || arg === "<<" || arg === "<<<") {
      j++; // the write target or here-doc word is not a read
      continue;
    }
    if (arg === "<") continue;
    if (arg.startsWith("<")) {
      positionals.push(arg.slice(1));
      continue;
    }
    const pathParam = tool === "powershell" ? POWERSHELL_PATH_RE.exec(arg) : null;
    if (pathParam) {
      if (pathParam[1] !== undefined) namedFiles.push(pathParam[1]);
      else if (j + 1 < args.length) namedFiles.push(args[++j]);
      continue;
    }
    if (PATTERN_FIRST.has(name) && (PATTERN_OPTIONS.has(lower) || (name === "sed" && /^-[A-Za-z]*[ef]$/.test(arg)))) {
      patternGiven = true;
      j++;
      continue;
    }
    if (name === "awk" && (arg === "-F" || arg === "-v")) {
      j++;
      continue;
    }
    if (arg.startsWith("-") && arg.length > 1) continue;
    positionals.push(arg);
  }
  if (PATTERN_FIRST.has(name) && !patternGiven) positionals.shift();
  const files = [...namedFiles, ...positionals];
  // PowerShell takes "a,b" as an array of paths.
  return tool === "powershell" ? files.flatMap((f) => f.split(",")).map((f) => f.trim()).filter((f) => f !== "") : files;
}

/**
 * Heuristic: the first excluded path argument of a common read command, after
 * splitting the command into parts. Each path token goes through the same
 * normalizePiPath / isExcludedPath rule as the read tool.
 */
export function findShellRead(
  tool: "bash" | "powershell",
  command: string,
  rules: readonly Rule[],
  config: Config,
  cwd: string,
): Match & { path?: string } {
  if (rules.length === 0 || typeof command !== "string") return { excluded: false };
  for (const part of splitShell(command, tool)) {
    for (const arg of readArguments(part, tool)) {
      if (arg === "") continue;
      const m = isExcludedPath(rules, config, cwd, arg, false);
      if (m.excluded) return m;
    }
  }
  return { excluded: false };
}

// ---------------------------------------------------------------------------
// Result filter
// ---------------------------------------------------------------------------

const NOTICE_RE = /\n\n(\[[^\n]*\])$/;
const GREP_SPLIT_RE = /([:-])(\d+)\1 /g;

/** Index of the path end in a grep line, or -1. Prefers a split whose path exists. */
function grepPathEnd(line: string, base: string, api: typeof path.posix): number {
  const candidates: number[] = [];
  for (const m of line.matchAll(GREP_SPLIT_RE)) {
    if (m.index !== undefined && m.index > 0) candidates.push(m.index);
  }
  if (candidates.length === 0) return -1;
  for (const idx of candidates) {
    if (exists(api.join(base, line.slice(0, idx)))) return idx;
  }
  return candidates[0];
}

/**
 * Drops grep / find / ls result lines whose path is excluded, judged with the
 * same isExcludedPath as read. Keeps Pi's trailing notice block and appends
 * "[N results hidden by .piignore]". hidden counts grep matches, find paths and
 * ls entries.
 */
export function filterResult(
  tool: "grep" | "find" | "ls",
  text: string,
  rules: readonly Rule[],
  config: Config,
  cwd: string,
  input: unknown,
): { text: string; hidden: number } {
  if (rules.length === 0 || typeof text !== "string" || text === "") return { text, hidden: 0 };
  const api = pathApi(config.platform);
  const inputPath = (input as { path?: unknown } | null | undefined)?.path;
  const requested = typeof inputPath === "string" && inputPath !== "" ? inputPath : ".";
  const base = resolvePiReadPath(normalizePiPath(requested, config, cwd));
  const baseIsFile = tool === "grep" && exists(base) && !isDirectory(base);

  const noticeMatch = NOTICE_RE.exec(text);
  const notice = noticeMatch ? noticeMatch[1] : null;
  const body = noticeMatch ? text.slice(0, noticeMatch.index) : text;
  const kept: string[] = [];
  let hidden = 0;
  const verdicts = new Map<string, boolean>();
  const excluded = (rel: string, isDir: boolean): boolean => {
    const key = `${rel}\0${isDir}`;
    let v = verdicts.get(key);
    if (v === undefined) {
      const target = baseIsFile ? base : api.join(base, rel);
      v = isExcludedPath(rules, config, cwd, target, isDir).excluded;
      verdicts.set(key, v);
    }
    return v;
  };

  for (const line of body.split("\n")) {
    if (tool === "grep") {
      const end = grepPathEnd(line, base, api);
      if (end === -1) {
        kept.push(line);
        continue;
      }
      if (excluded(line.slice(0, end), false)) {
        if (line[end] === ":") hidden++;
        continue;
      }
      kept.push(line);
    } else {
      if (line === "") {
        kept.push(line);
        continue;
      }
      const isDir = line.endsWith("/");
      if (excluded(line.replace(/\/+$/, ""), isDir)) {
        hidden++;
        continue;
      }
      kept.push(line);
    }
  }
  if (hidden === 0) return { text, hidden: 0 };
  const blocks = [kept.join("\n").replace(/\n+$/, ""), notice, `[${hidden} results hidden by ${IGNORE_FILE}]`];
  return { text: blocks.filter((b): b is string => b !== null && b !== "").join("\n\n"), hidden };
}

// ---------------------------------------------------------------------------
// MCP file readers (pdf-reader) and the PDF redirect
// ---------------------------------------------------------------------------

/** Default reader server name in the framework catalog (templates/mcp.json). */
export const READER_SERVER = "pdf-reader";
/** Packages that make a server a file reader, matched in its command / args. */
export const READER_PACKAGES: readonly string[] = ["@sylphx/pdf-reader-mcp", "@sylphx/anymd"];
/** pdf-reader 8.5.13 (alias of @sylphx/anymd) tools, from its README and tool schema. */
export const READER_TOOLS: readonly string[] = ["outline", "read", "search", "inspect"];
/** Argument fields that never carry a path; every other string value is checked. */
export const NON_PATH_FIELDS: ReadonlySet<string> = new Set([
  "query", "pages", "mode", "format", "max_tokens", "cursor", "ocr", "images",
  "revisions", "transcript", "max_results", "operation", "glob",
  // Free text / flags in the anymd tool schema; never file paths.
  "node", "quote", "download_asr_model",
]);
/** Pi's generic MCP resource tools; they take { server, uri }. */
const RESOURCE_TOOLS = new Set(["read_mcp_resource", "list_mcp_resources", "list_mcp_resource_templates"]);
/** Pi keeps 64 - 9 characters before a "_<8 hex>" hash suffix. */
const MCP_PREFIX_LIMIT = 55;
const AGENT_DIR_ENV = "PI_CODING_AGENT_DIR";
const URL_RE = /^https?:\/\//i;
const GLOB_CHAR_RE = /[*?[]/;
const PDF_CLASS_PATTERNS = new Set(["*.pdf", "**/*.pdf"]);

/** Pi's createMcpToolName without the collision / length hash. Pure. */
export function createMcpToolName(server: string, tool: string): string {
  return `mcp__${server}__${tool}`.replace(/[^A-Za-z0-9_]/g, "_");
}

/** "mcp__<server>__" as Pi sanitizes it, cut to 55 characters when longer. Pure. */
export function mcpToolPrefix(server: string): string {
  const prefix = createMcpToolName(server, "");
  return prefix.length > MCP_PREFIX_LIMIT ? prefix.slice(0, MCP_PREFIX_LIMIT) : prefix;
}

/** Pi's agent folder: $PI_CODING_AGENT_DIR (with "~"), else <home>/.pi/agent. */
function agentDir(config: Config): string {
  const fromEnv = config.env[AGENT_DIR_ENV];
  if (fromEnv) {
    if (fromEnv === "~") return config.home;
    if (fromEnv.startsWith("~/")) return path.join(config.home, fromEnv.slice(2));
    return fromEnv;
  }
  return path.join(config.home, ".pi", "agent");
}

type ServersEntry = { key: string; servers: string[] };
const serversCache = new Map<string, ServersEntry>();

function isReaderEntry(name: string, value: unknown): boolean {
  if (name === READER_SERVER) return true;
  if (value === null || typeof value !== "object") return false;
  const { command, args } = value as { command?: unknown; args?: unknown };
  const texts = [command, ...(Array.isArray(args) ? args : [])].filter((v): v is string => typeof v === "string");
  return texts.some((text) => READER_PACKAGES.some((pkg) => text.includes(pkg)));
}

/** Reader server names in one mcp.json ("mcpServers" key), cached by mtime. */
function readerServersIn(file: string): string[] {
  let key: string;
  try {
    const stat = fs.statSync(file, { bigint: true });
    if (!stat.isFile()) return [];
    key = `${stat.size}:${stat.mtimeNs}:${stat.ino}`;
  } catch {
    serversCache.delete(file);
    return [];
  }
  const cached = serversCache.get(file);
  if (cached && cached.key === key) return cached.servers;
  let servers: string[] = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { mcpServers?: unknown };
    const entries = parsed?.mcpServers;
    if (entries && typeof entries === "object" && !Array.isArray(entries)) {
      servers = Object.entries(entries as Record<string, unknown>)
        .filter(([name, value]) => isReaderEntry(name, value))
        .map(([name]) => name);
    }
  } catch {
    servers = [];
  }
  serversCache.set(file, { key, servers });
  return servers;
}

/**
 * Reader servers configured for Pi: the project <root>/.pi/mcp.json, the
 * <cwd>/.pi/mcp.json Pi itself reads (when cwd differs from the root) and the
 * user-level mcp.json in Pi's agent folder.
 */
export function readerServers(config: Config, cwd?: string): string[] {
  const files = [path.join(config.root, ".pi", "mcp.json")];
  if (cwd && path.resolve(cwd) !== path.resolve(config.root)) files.push(path.join(cwd, ".pi", "mcp.json"));
  files.push(path.join(agentDir(config), "mcp.json"));
  const names = new Set<string>();
  for (const file of files) for (const name of readerServersIn(file)) names.add(name);
  return [...names];
}

function readerCandidates(readers: readonly string[]): string[] {
  const all = [...new Set([...readers, READER_SERVER])];
  // Longest prefix first, so "mcp__pdf_reader_x__" is not taken for "pdf-reader".
  return all.sort((a, b) => mcpToolPrefix(b).length - mcpToolPrefix(a).length);
}

/**
 * The reader server and tool a Pi tool name belongs to; tool null for an
 * unknown (or hash-suffixed) tool of a reader; null for any other tool. Pure.
 */
export function classifyMcpTool(toolName: string, readers: readonly string[]): { server: string; tool: string | null } | null {
  for (const server of readerCandidates(readers)) {
    if (!toolName.startsWith(mcpToolPrefix(server))) continue;
    const tool = READER_TOOLS.find((t) => createMcpToolName(server, t) === toolName) ?? null;
    return { server, tool };
  }
  return null;
}

/** Every string / string[] value at any depth, except NON_PATH_FIELDS keys. Pure. */
export function stringArgs(input: unknown): string[] {
  const out: string[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === "string") out.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value !== null && typeof value === "object") {
      for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
        if (!NON_PATH_FIELDS.has(key)) walk(inner);
      }
    }
  };
  walk(input);
  return out;
}

/**
 * True for a .pdf path that the rules exclude, and that no rule but a pure PDF
 * class rule ("*.pdf", "**\/*.pdf") excludes.
 */
export function isPdfClassOnly(rules: readonly Rule[], config: Config, cwd: string, input: string): boolean {
  const abs = normalizePiPath(input, config, cwd);
  const name = caseInsensitive(config.platform) ? abs.toLowerCase() : abs;
  if (!name.endsWith(".pdf")) return false;
  if (!isExcludedPath(rules, config, cwd, input, false).excluded) return false;
  const withoutPdf = rules.filter((r) => r.negated || !PDF_CLASS_PATTERNS.has(r.pattern.toLowerCase()));
  return !isExcludedPath(withoutPdf, config, cwd, input, false).excluded;
}

function preferredReader(readers: readonly string[]): string {
  return readers.includes(READER_SERVER) ? READER_SERVER : readers[0];
}

/** Block reason that sends a PDF read to the pdf-reader MCP. Pure. */
export function pdfRedirectReason(relPath: string, readers: readonly string[]): string {
  const head = `${relPath} is excluded from built-in reads by .piignore (PDF class): read PDFs through the pdf-reader MCP.`;
  if (readers.length === 0) {
    return (
      `${head} No pdf-reader MCP server is configured for Pi. Ask the person to enable it ` +
      "(re-run the installer with --mcp-servers …,pdf-reader, or add it to the user-level Pi mcp.json)."
    );
  }
  const server = preferredReader(readers);
  const outline = createMcpToolName(server, "outline");
  const read = createMcpToolName(server, "read");
  const search = createMcpToolName(server, "search");
  return (
    `${head} Call \`${outline}\` from codemode (find it with \`searchTools()\`), then \`${read}\` with \`pages\`, ` +
    `or \`${search}\`, with this file as the source.`
  );
}

function mcpBlock(reason: string): { block: true; reason: string } {
  return { block: true, reason: `pdf-reader call blocked: ${reason}` };
}

/**
 * Exact check of a pdf-reader MCP call (direct or nested from codemode), or of a
 * Pi resource tool aimed at a reader server. undefined = not blocked.
 */
export function checkMcpCall(
  toolName: string,
  input: unknown,
  rules: readonly Rule[],
  config: Config,
  cwd: string,
  readers: readonly string[] = readerServers(config, cwd),
): { block: true; reason: string } | undefined {
  const candidates = readerCandidates(readers);
  if (RESOURCE_TOOLS.has(toolName)) {
    const server = (input as { server?: unknown } | null | undefined)?.server;
    if (typeof server === "string" && candidates.includes(server)) {
      return mcpBlock(
        `MCP resources of the file reader "${server}" are not allowed; call \`${createMcpToolName(server, "read")}\` with a file path instead.`,
      );
    }
    return undefined;
  }
  const kind = classifyMcpTool(toolName, readers);
  if (kind === null) return undefined;
  if (kind.tool === null) {
    return mcpBlock(
      `${toolName} is not a known tool of the file reader "${kind.server}" (known: ${READER_TOOLS.join(", ")}), so it is not allowed.`,
    );
  }
  if (kind.tool === "search") {
    const sources = (input as { sources?: unknown } | null | undefined)?.sources;
    const empty = sources === undefined || sources === null || sources === "" || (Array.isArray(sources) && sources.length === 0);
    if (empty) return mcpBlock("search without `sources` searches the whole working folder; pass the PDF file paths in `sources`.");
  }
  // normalizePiPath (inside openedPath / isExcludedPath) also turns file:// URLs into paths.
  for (const value of stringArgs(input)) {
    // An empty source may mean "the working folder" to the reader: fail closed.
    if (value.trim() === "") return mcpBlock("an empty path is not allowed; pass exact PDF file paths instead.");
    if (URL_RE.test(value)) continue;
    if (GLOB_CHAR_RE.test(value)) {
      return mcpBlock(`\`${value}\` contains a glob character (*, ?, [); pass exact PDF file paths instead.`);
    }
    const abs = openedPath(config, cwd, value);
    if (isDirectory(abs)) {
      return mcpBlock(`\`${value}\` is a folder, and the reader would read every file in it; pass exact PDF file paths instead.`);
    }
    const m = isExcludedPath(rules, config, cwd, value, false);
    if (m.excluded && !isPdfClassOnly(rules, config, cwd, value)) {
      return mcpBlock(blockReason(m.path ?? value, m.rule ?? ""));
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

function notify(ctx: ExtensionContext | undefined, message: string): void {
  if (ctx?.hasUI) ctx.ui.notify(message, "warning");
}

/** Wires the handlers. Separate from the default export so tests can pass a config. */
export function register(pi: ExtensionAPI, config: Config): void {
  const warnMode = (): boolean => (config.env[MODE_ENV] ?? "").trim().toLowerCase() === "warn";

  pi.on("tool_call", (event: ToolEvent, ctx: ExtensionContext) => {
    const input = event.input ?? {};
    const cwd = ctx?.cwd ?? config.root;
    const tool = event.toolName;
    const toolPath = typeof input.path === "string" ? input.path : null;

    if ((tool === "edit" || tool === "write") && toolPath !== null && isProtectedPath(config, cwd, toolPath)) {
      return { block: true, reason: PROTECTED_REASON };
    }
    const rules = loadRules(config.root);
    if (rules.length === 0) return undefined;

    if ((tool === "read" || tool === "edit" || tool === "write" || tool === "grep" || tool === "ls") && toolPath !== null) {
      const m = isExcludedPath(rules, config, cwd, toolPath, false);
      if (m.excluded) {
        const action = tool === "edit" || tool === "write" ? "write" : "read";
        if (action === "read" && isPdfClassOnly(rules, config, cwd, toolPath)) {
          return { block: true, reason: pdfRedirectReason(m.path ?? toolPath, readerServers(config, cwd)) };
        }
        return { block: true, reason: blockReason(m.path ?? toolPath, m.rule ?? "", action) };
      }
      return undefined;
    }
    // MCP file readers (direct or nested from codemode): exact check, no warn mode.
    if (tool.startsWith("mcp__") || RESOURCE_TOOLS.has(tool)) {
      return checkMcpCall(tool, input, rules, config, cwd);
    }
    if ((tool === "bash" || tool === "powershell") && typeof input.command === "string") {
      const m = findShellRead(tool, input.command, rules, config, cwd);
      if (!m.excluded) return undefined;
      const reason = `Shell read blocked: ${blockReason(m.path ?? "", m.rule ?? "")}`;
      if (warnMode()) {
        notify(ctx, `Agent Collections file exclusions (warn mode, not blocked): ${reason}`);
        return undefined;
      }
      return { block: true, reason };
    }
    return undefined;
  });

  pi.on("tool_result", (event: ToolResultEvent, ctx: ExtensionContext) => {
    const tool = event.toolName;
    if (tool !== "grep" && tool !== "find" && tool !== "ls") return undefined;
    if (event.isError || !Array.isArray(event.content)) return undefined;
    const rules = loadRules(config.root);
    if (rules.length === 0) return undefined;
    const cwd = ctx?.cwd ?? config.root;
    let hidden = 0;
    const content = event.content.map((block) => {
      if (block.type !== "text" || typeof block.text !== "string") return block;
      const filtered = filterResult(tool, block.text, rules, config, cwd, event.input);
      hidden += filtered.hidden;
      return filtered.hidden > 0 ? { ...block, text: filtered.text } : block;
    });
    if (hidden === 0) return undefined;
    const result: { content: typeof content; details?: unknown } = { content };
    const details = event.details as { truncation?: { content?: unknown } } | undefined;
    if (details && typeof details === "object" && typeof details.truncation?.content === "string") {
      const truncationText = filterResult(tool, details.truncation.content, rules, config, cwd, event.input).text;
      result.details = { ...details, truncation: { ...details.truncation, content: truncationText } };
    }
    return result as never;
  });
}

export default function eversisFileExclusions(pi: ExtensionAPI): void {
  register(pi, {
    // This file sits at <root>/.pi/extensions/.
    root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", ".."),
    home: os.homedir(),
    platform: process.platform,
    env: process.env,
  });
}
