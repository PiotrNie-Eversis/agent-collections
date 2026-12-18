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
 *   (heuristic limit). Every other sed prints the file, so it is a read.
 *   Variables, globs, xargs, find -exec, scripts and many other forms get past
 *   it, and shell writes to .piignore are not caught: it is not a guarantee.
 *   EVERSIS_FILE_EXCLUSIONS=warn turns only this shell check into a notice; the
 *   file-tool blocks and the guard stay on.
 * - tool_result, grep / find / ls: result lines (grep matches and context
 *   lines, find paths, ls entries) whose path is excluded are dropped, Pi's
 *   trailing notice block is kept, and "[N results hidden by .piignore]" is
 *   appended. Hidden grep hits still count toward Pi's match limit. The text in
 *   details.truncation.content (shown in the UI, not sent to the model) is
 *   filtered the same way. When this filter fails, the result is withheld.
 * - tool_result, bash: the lines of a project search are judged, see "Project
 *   searches in bash" below. No search is refused before it runs.
 * - session_start: turns Pi's grep, find and ls tools on, because their results
 *   can be filtered exactly. Only in a new session without messages, when no
 *   settings list ("defaultTools") and no tool option on the command line chose
 *   the tools, the active built-in tools are exactly read, bash, edit and write,
 *   and .piignore has rules. Nothing else is added and nothing is removed.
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
 * Project searches in bash (grep -r, rg, git grep):
 * - A command that holds no such search keeps its result byte for byte. When
 *   one is found, anywhere in the command, the result is judged unless rule 2
 *   says otherwise. A wrong "judge" only hides lines; a wrong "raw" would leak.
 * - Rule 1, what a judged result may show, whatever printed it: a line
 *   "path:..." or "path-..." whose path is an allowed regular file that holds
 *   the rest of the line (as it is, or behind a line number and a column); the
 *   name of an allowed file, alone or with a count no larger than its lines;
 *   empty lines, "--" and "Binary file PATH matches"; "grep: PATH: Permission
 *   denied" and the like when PATH is an allowed path or a word of the command;
 *   Pi's own status lines. Every other line is hidden and counted: options,
 *   pipes, cut or mixed lines cannot make text of an excluded file pass.
 * - The allowed files that a result names are read as proof: existing regular
 *   files inside the project or a folder written in the command, checked against
 *   the list before they are opened, at most 5 MB each and 64 MB per result,
 *   never stored or logged. Network, /dev and /proc paths are not looked up. A
 *   file that the command itself wrote proves nothing. Work has fixed limits,
 *   among them 1.5 s of file lookups per result; lines beyond them are hidden.
 * - Rule 2, a result stays raw only when every search in the command is plainly
 *   written and prints nothing, prints only a count, or reaches no excluded file
 *   before and after the run (grep and rg only: git grep also reads the index).
 *   rg and git grep report broken ignore and attributes files with their text,
 *   so for them "prints nothing" and "only a count" need hidden messages too
 *   (2>/dev/null, or messages counted by wc; for rg also ignore files off).
 * - Plainly written: the options of the search and of the stages behind it are
 *   in the tables below; redirects are 2>&1, 2>/dev/null or >/dev/null only; no
 *   wrapper, assignment (except LC_ALL, LANG), variable, command substitution,
 *   wildcard or device path in its pipeline; the command sets or names nothing
 *   that changes how searches or folders work (PATH, CDPATH, BASH_ENV, config
 *   variables, functions, alias, hash, enable, source, eval) and no
 *   shellCommandPrefix is set. A command that writes files is not raw by reach.
 * - Notices count the hidden lines. When the call held another command, a notice
 *   says that its output and result are not known from this call.
 * - A cut judged result loses the path of Pi's full-output file. An error in planning
 *   or judging hides every line of a command with a search word and touches no
 *   other command.
 * - Not covered: shell reads through wildcards, variables, xargs, find -exec,
 *   bash -c, aliases and functions from outside the command, scripts and
 *   interpreters; other search tools, git show / diff / log -p, powershell;
 *   copies of excluded files and search output saved by an earlier call; files
 *   made and deleted again by the searching command; names and total counts of
 *   excluded files; what the person sees live in the terminal.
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
 * and no shell: it only reads .piignore, the Pi mcp.json files named above,
 * file metadata, and allowed files that a bash search result names (as proof).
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
/** What register() needs. Tests inject every value. argv is Pi's command line; without it the search tools are left alone. */
export type Config = {
  root: string;
  home: string;
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
  argv?: readonly string[];
};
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
/**
 * grep / rg options whose value is the next word and never a file that is read,
 * one table per tool (`-T` takes a value for rg only).
 */
const VALUE_OPTIONS: Record<string, ReadonlySet<string>> = {
  grep: new Set(["--include", "--exclude", "--exclude-dir", "-A", "-B", "-C", "-m"]),
  rg: new Set(["-g", "--glob", "--iglob", "-t", "-T", "--type", "--type-not", "-A", "-B", "-C", "-m"]),
};
/** sed in-place options (`-i`, `-i.bak`, `-Ei`, `--in-place`, `--in-place=.bak`): the file is written, not shown. */
const SED_IN_PLACE_RE = /^(?:-[A-Za-z]*i.*|--in-place(?:=.*)?)$/;
/** Wrappers skipped before the command name. */
const PREFIX_WORDS = new Set(["sudo", "env", "command", "exec", "time", "nice", "nohup"]);

interface ToolEvent {
  toolName: string;
  toolCallId?: string;
  input?: Record<string, unknown>;
}
interface ToolResultEvent extends ToolEvent {
  content?: Array<{ type: string; text?: string }>;
  details?: unknown;
  structuredContent?: unknown;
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
  return isExcludedAbs(rules, config, abs, isDir || isDirectory(abs));
}

/** isExcludedPath for an absolute path that is used exactly as it is written. */
function isExcludedAbs(rules: readonly Rule[], config: Config, abs: string, isDir: boolean): Match {
  for (const rel of pathsFromAbs(config, abs)) {
    const m = matchPath(rules, rel, isDir, caseInsensitive(config.platform));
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
    if (VALUE_OPTIONS[name]?.has(arg) && !args.slice(0, j).includes("--")) {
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
// Search tools on
// ---------------------------------------------------------------------------

/** Pi's filtered search tools, off by default. */
export const SEARCH_TOOLS: readonly string[] = ["grep", "find", "ls"];
const DEFAULT_TOOLS = ["bash", "edit", "read", "write"];
const BUILTIN_TOOLS = new Set([...DEFAULT_TOOLS, ...SEARCH_TOOLS, "powershell"]);
const TOOL_ARGUMENTS = new Set(["--tools", "-t", "--exclude-tools", "-xt", "--no-tools", "-nt", "--no-builtin-tools", "-nbt"]);

/**
 * The search tools to turn on, or [] to leave the tools alone: only in a fresh
 * session, with rules, when no setting, command-line option or other change of
 * the default tools shows that a person chose them. Pure.
 */
export function searchToolsToAdd(state: {
  reason: string;
  hasMessages: boolean;
  settings: unknown;
  argv: readonly string[];
  active: readonly string[];
  hasRules: boolean;
}): string[] {
  const { settings } = state;
  if ((state.reason !== "startup" && state.reason !== "new") || state.hasMessages || !state.hasRules) return [];
  if (settings === null || typeof settings !== "object") return [];
  if ((settings as { defaultTools?: unknown }).defaultTools !== undefined) return [];
  if (state.argv.some((arg) => TOOL_ARGUMENTS.has(arg.replace(/=.*$/s, "")))) return [];
  const builtin = state.active.filter((name) => BUILTIN_TOOLS.has(name)).sort();
  return builtin.join() === DEFAULT_TOOLS.join() ? [...SEARCH_TOOLS] : [];
}

// ---------------------------------------------------------------------------
// Project searches in bash: command reader
// ---------------------------------------------------------------------------

/** raw: as written; text: without quotes and escapes; open: holds an unquoted wildcard, brace or tilde. */
type ShellWord = { raw: string; text: string; open: boolean };
/** One simple command. redirects are written without spaces ("2>&1"); after is the operator behind it. */
type ShellPart = { words: ShellWord[]; redirects: string[]; pipe: number; piped: boolean; after: string; main: boolean };
/** compound: the output of a group, loop or condition is piped or redirected. */
type ShellScript = { parts: ShellPart[]; pipes: number; functions: boolean; compound: boolean };

const KEYWORDS = new Set(["if", "then", "elif", "else", "while", "until", "do", "!", "{", "coproc"]);
const CLOSERS = new Set(["}", "fi", "done", "esac"]);
const ASSIGNMENT_RE = /^[A-Za-z_]\w*(?:\[[^\]]*\])?\+?=/;

/**
 * Reads a bash command into simple commands, nested ones included (substitutions,
 * also in double quotes and here-documents). It only has to recognise searches:
 * in doubt it reads too much as commands, and it throws when a quote or a
 * substitution has no end, so that the caller fails closed.
 */
function readScript(src: string, start: number, nested: boolean, out: ShellScript, main = false, arithmetic = false): number {
  const fresh = (): ShellPart => ({ words: [], redirects: [], pipe: 0, piped: false, after: "", main: false });
  const groups: string[] = []; // "(" and "case"
  const heredocs: { end: string; inert: boolean; tabs: boolean }[] = [];
  let part = fresh();
  let word: ShellWord | null = null;
  let redirect: string | null = null;
  let pipe = ++out.pipes;
  let piped = false;
  let closed = false;
  let i = start;

  const add = (raw: string, text = raw, open = false): void => {
    word = { raw: (word?.raw ?? "") + raw, text: (word?.text ?? "") + text, open: (word?.open ?? false) || open };
  };
  const endWord = (): void => {
    if (word === null) return;
    if (redirect === null) part.words.push(word);
    else if (/^\d*<<-?$/.test(redirect)) {
      heredocs.push({ end: word.text, inert: word.raw !== word.text, tabs: redirect.endsWith("-") });
      part.redirects.push("<<");
    } else part.redirects.push(redirect + word.raw);
    redirect = null;
    word = null;
  };
  const endPart = (after: string): void => {
    endWord();
    redirect = null;
    const name = part.words[commandAt(part)]?.raw ?? "";
    const pipes = after === "|" || after === "|&";
    if ((pipes || part.redirects.length > 0) && ((closed && part.words.length === 0) || CLOSERS.has(part.words[0]?.raw ?? ""))) out.compound = true;
    if (part.words.length > 0 || part.redirects.length > 0) {
      out.parts.push({ ...part, pipe, piped, after, main: main && !groups.includes("(") });
    }
    if (name === "case") groups.push("case");
    else if (name === "esac" && groups.at(-1) === "case") groups.pop();
    piped = pipes;
    if (!pipes) pipe = ++out.pipes;
    closed = false;
    part = fresh();
  };
  /** The here-document bodies that follow a newline at i; a body without its end is read as commands. */
  const skipHeredocs = (): void => {
    for (const doc of heredocs.splice(0)) {
      let at = i;
      while (at < src.length) {
        const eol = src.indexOf("\n", at) === -1 ? src.length : src.indexOf("\n", at);
        const line = src.slice(at, eol);
        if ((doc.tabs ? line.replace(/^\t+/, "") : line) === doc.end) {
          if (!doc.inert) readText(src.slice(i, at), 0, "", out);
          i = Math.min(eol + 1, src.length);
          break;
        }
        at = eol + 1;
      }
    }
  };

  while (i < src.length) {
    const c = src[i];
    const rest = src.slice(i, i + 3);
    if (c === "\\") {
      if (src[i + 1] !== "\n") add(src.slice(i, i + 2), src[i + 1] ?? "");
      i += 2;
    } else if (c === "'") {
      const end = src.indexOf("'", i + 1);
      if (end === -1) throw new Error("quote without end");
      add(src.slice(i, end + 1), src.slice(i + 1, end));
      i = end + 1;
    } else if (c === '"') {
      const end = readText(src, i + 1, '"', out);
      add(src.slice(i, end), src.slice(i + 1, end - 1).replace(/\\([$`"\\])/g, "$1"));
      i = end;
    } else if (c === "$" || c === "`") {
      const end = readExpansion(src, i, false, out);
      add(src.slice(i, end));
      i = end;
    } else if (c === "#" && word === null) {
      i = src.indexOf("\n", i) === -1 ? src.length : src.indexOf("\n", i);
    } else if (c === "\n") {
      endPart("\n");
      i++;
      skipHeredocs();
    } else if (/\s/.test(c)) {
      endWord();
      i++;
    } else if (c === "(") {
      endWord();
      const empty = /^\(\s*\)/.exec(src.slice(i));
      if (empty && part.words.length > 0) out.functions = true;
      endPart("(");
      groups.push("(");
      i++;
      if (src[i] === "(") arithmetic = true; // "((": "<<" is a shift, not a here-document
    } else if (c === ")") {
      endPart(")");
      i++;
      if (groups.at(-1) === "(") {
        groups.pop();
        closed = true;
        if (!groups.includes("(")) arithmetic = false;
      } else if (groups.length === 0 && nested) return i;
    } else if ((c === "<" || c === ">") && src[i + 1] === "(") {
      const end = readScript(src, i + 2, true, out);
      add(src.slice(i, end));
      i = end;
    } else if (c === "<" || c === ">" || rest.startsWith("&>")) {
      const op = /^(?:&>>?|<<<|<<-?|<&|<>|>>|>\||>&|[<>])/.exec(rest)?.[0] ?? c;
      const fd: string = word !== null && /^(?:\d+|\{\w+\})$/.test((word as ShellWord).raw) ? (word as ShellWord).raw : "";
      if (fd !== "") word = null;
      endWord();
      redirect = arithmetic && op.startsWith("<<") ? "<" : fd + op;
      i += op.length;
    } else if (c === ";" || c === "&" || c === "|") {
      const op = /^(?:;;&|;;|;&|;|&&|&|\|\||\|&|\|)/.exec(rest)?.[0] ?? c;
      endPart(op.startsWith(";") ? ";" : op);
      i += op.length;
    } else {
      add(c, c, "*?[{~".includes(c));
      i++;
    }
  }
  if (nested) throw new Error("substitution without end");
  endPart("");
  return i;
}

/** Index of the command word of a part, behind keywords and assignments. */
function commandAt(part: ShellPart): number {
  let at = 0;
  while (at < part.words.length) {
    const raw = part.words[at].raw;
    if (KEYWORDS.has(raw) || ASSIGNMENT_RE.test(raw)) at++;
    else if (raw === "function") at += 2;
    else break;
  }
  return at;
}

/** Reads substitutions in text up to an unescaped `end` ("" = the end of src). */
function readText(src: string, start: number, end: string, out: ShellScript): number {
  let i = start;
  while (i < src.length) {
    if (src[i] === end) return i + 1;
    if (src[i] === "\\") i += 2;
    else if (src[i] === "$" || src[i] === "`") i = readExpansion(src, i, true, out);
    else i++;
  }
  if (end !== "") throw new Error("quote without end");
  return i;
}

/** Reads the "$…" or backtick expansion at i and returns the index behind it. */
function readExpansion(src: string, i: number, quoted: boolean, out: ShellScript): number {
  if (src[i] === "`") {
    const m = /^`((?:[^`\\]|\\[\s\S])*)`/.exec(src.slice(i));
    if (m === null) throw new Error("substitution without end");
    readScript(m[1].replace(quoted ? /\\([$`\\"])/g : /\\([$`\\])/g, "$1"), 0, false, out);
    return i + m[0].length;
  }
  if (src[i + 1] === "(") return readScript(src, i + 2, true, out, false, src[i + 2] === "(");
  if (src[i + 1] === "'" && !quoted) {
    const m = /^\$'(?:[^'\\]|\\[\s\S])*'/.exec(src.slice(i));
    if (m === null) throw new Error("quote without end");
    return i + m[0].length;
  }
  if (src[i + 1] !== "{") return i + 1;
  let at = i + 2;
  while (at < src.length) {
    const c = src[at];
    if (c === "}") return at + 1;
    if (c === "\\") at += 2;
    else if (c === '"') at = readText(src, at + 1, '"', out);
    else if (c === "'" && !quoted) {
      at = src.indexOf("'", at + 1) + 1;
      if (at === 0) break;
    } else if (c === "$" || c === "`") at = readExpansion(src, at, quoted, out);
    else at++;
  }
  throw new Error("expansion without end");
}

// ---------------------------------------------------------------------------
// Project searches in bash: recognition
// ---------------------------------------------------------------------------

/**
 * One recognised search. plain: every word is known (see "Plainly written" in
 * the header). prints and roots (path operands as written; empty = the folder
 * the command runs in) count only when plain. silent: its error messages
 * cannot quote text of a file.
 */
export type ShellSearch = {
  tool: "grep" | "rg" | "git-grep";
  plain: boolean;
  prints: "lines" | "count" | "nothing";
  roots: string[];
  silent: boolean;
};
/** cd: the known folder steps (null = folder not known); cds: every literal cd target; others: the call holds another command. */
export type ShellSearches = {
  searches: ShellSearch[];
  cd: string[] | null;
  cds: string[];
  words: string[];
  writesFile: boolean;
  others: boolean;
};

/** Known options of one tool: short without and with a value, long ones as 0 no value, 1 value, 2 value only after "=". */
type OptionTable = { flags: string; values: string; long: ReadonlyMap<string, 0 | 1 | 2> };
const table = (flags: string, values: string, none: string, value: string, attached = ""): OptionTable => {
  const long = new Map<string, 0 | 1 | 2>();
  [none, value, attached].forEach((names, kind) => names.split(" ").forEach((name) => long.set(name, kind as 0 | 1 | 2)));
  return { flags, values, long };
};
const COMMON_LONG = "line-number ignore-case word-regexp invert-match fixed-strings text count files-with-matches only-matching quiet";
const COMMON_VALUE = "after-context before-context max-count";
/** Options that read a file, run a program or change where the text comes from are in no table. */
const OPTIONS: Record<ShellSearch["tool"], OptionTable> = {
  grep: table(
    "rRniywxEFPGIsavclLHhoqSbT0123456789",
    "eABCmd",
    `${COMMON_LONG} recursive dereference-recursive line-regexp extended-regexp basic-regexp perl-regexp no-messages files-without-match with-filename no-filename silent line-buffered`,
    `${COMMON_VALUE} regexp include exclude exclude-dir binary-files directories`,
    "context color colour",
  ),
  rg: table(
    "nNisSwxvcloHIUFPLa.qpu0",
    "eABCmgtTMjrEd",
    `${COMMON_LONG} hidden no-ignore no-ignore-vcs no-ignore-parent no-ignore-dot no-ignore-messages no-config files files-without-match count-matches smart-case case-sensitive line-regexp no-line-number with-filename no-filename heading no-heading vimgrep column no-column trim pcre2 multiline multiline-dotall follow no-messages unrestricted pretty one-file-system crlf line-buffered`,
    `${COMMON_VALUE} context regexp glob iglob type type-not max-columns max-depth max-filesize replace color sort sortr threads encoding`,
  ),
  "git-grep": table(
    "niwvIaEFPGlLcoqhHrpW0123456789",
    "eABCm",
    `${COMMON_LONG} extended-regexp basic-regexp perl-regexp name-only files-without-match column heading break show-function function-context no-color full-name`,
    COMMON_VALUE,
    "context color",
  ),
};

/** "ggrep" is GNU grep as installed by Homebrew on macOS. */
const GREP_NAMES = new Set(["grep", "egrep", "fgrep", "rgrep", "ggrep"]);
/**
 * Recognised by name and never parsed. "eval" joins its words and reads them
 * again, so its words are split at spaces to find the search.
 */
const SEARCH_WRAPPERS = new Set([
  "sudo", "doas", "env", "command", "exec", "time", "nice", "ionice", "nohup", "setsid", "caffeinate", "timeout", "gtimeout", "stdbuf",
  "busybox", "eval",
]);
const GIT_VALUE_OPTIONS = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--super-prefix", "--attr-source"]);
const TEXT_STAGES = new Set(["grep", "egrep", "fgrep", "rg", "head", "tail", "sort", "uniq", "cut", "sed", "awk", "tr", "wc", "tee", "cat"]);
/** Builtins that leave the folder alone. */
const PLAIN_BUILTINS = new Set(["echo", "printf", "true", "false", ":", "test", "[", "pwd", "exit"]);
const OTHER_BUILTINS = new Set((
  ". source eval builtin command pushd popd cd alias unalias bg bind break caller compgen complete compopt continue declare dirs disown " +
  "enable exec export fc fg getopts hash help history jobs kill let local logout mapfile read readarray readonly return set shift shopt " +
  "suspend times trap type typeset ulimit umask unset wait"
).split(" "));
/** They can replace a command by name; ".", source and eval can do it out of sight. */
const REDEFINERS = new Set(["alias", "hash", "enable", ".", "source", "eval"]);
const COMPOUND_WORDS = new Set(["for", "select", "case", "[[", "in", ...CLOSERS]);
/** Variables that change what a search reads or prints, and where commands and folders are looked up. */
const TAINT_RE = /BASH_ENV|RIPGREP_CONFIG_PATH|GREP_OPTIONS|POSIXLY_CORRECT|\b(?:CD)?PATH\b/;
const LITERAL_RE = /^[\p{L}\p{N}_@%+=:,./-]+$/u;
const DEVICE_RE = /^\/+(?:dev|proc)(?:\/|$)/i;
const TRUSTED_NAME_RE = /^(?:\/(?:usr\/(?:local\/)?|opt\/homebrew\/)?bin\/)?[a-z]+$/;
const PLAIN_REDIRECTS = new Set(["2>&1", "2>/dev/null", ">/dev/null"]);
const WRITERS = new Set(["tee", "dd", "cp", "mv", "ln", "install"]);

/** "sort" writes a file with -o, or with words that are only known when it runs. */
function writesSorted(part: ShellPart): boolean {
  return (
    part.words.some((word) => commandName(word.text) === "sort") &&
    part.words.some((word) => /^-.*o/s.test(word.text) || /[$`*?{[~]/.test(word.raw) || commandName(word.text) === "xargs")
  );
}

function commandName(text: string): string {
  return text.replace(/^.*[\\/]/s, "").replace(/\.exe$/i, "").toLowerCase();
}

/** Splits arguments into options and operands; known is false when an option or a word is not in the table. */
function readOptions(words: readonly ShellWord[], { flags, values, long }: OptionTable) {
  const seen = new Set<string>();
  const operands: ShellWord[] = [];
  let known = true;
  let behindDash = -1; // operands.length at "--"
  for (let i = 0; i < words.length; i++) {
    const { text, open } = words[i];
    const value = (): void => {
      i++;
      if (i >= words.length || words[i].open) known = false;
    };
    if (behindDash !== -1 || text === "-" || !text.startsWith("-")) operands.push(words[i]);
    else if (text === "--") behindDash = operands.length;
    else if (text.startsWith("--")) {
      const eq = text.indexOf("=");
      const name = text.slice(2, eq === -1 ? undefined : eq);
      const kind = long.get(name);
      seen.add(name);
      if (kind === undefined || (kind === 0 && eq !== -1) || (open && eq === -1)) known = false;
      else if (kind === 1 && eq === -1) value();
    } else {
      if (open) known = false;
      for (let k = 1; k < text.length; k++) {
        seen.add(text[k]);
        if (values.includes(text[k])) {
          if (k === text.length - 1) value();
          break;
        }
        if (!flags.includes(text[k])) {
          known = false;
          break;
        }
      }
    }
  }
  if (!["e", "regexp", "files"].some((name) => seen.has(name))) {
    if (operands.shift()?.open) known = false;
    if (behindDash > 0) behindDash--;
  }
  return { known, seen, operands, behindDash };
}

/** True for `grep` arguments that search folders, read on the generous side. */
function isRecursive(name: string, args: readonly string[], taint: string): boolean {
  if (name === "rgrep" || /(?:^|\s)-(?:\w*[rR]|-(?:rec|der|d\w*=rec))/.test(taint)) return true;
  return args.some((arg, i) =>
    /^-[^-]*[rR]/.test(arg) ||
    ["--recursive", "--dereference-recursive"].some((full) => arg.length >= 5 && full.startsWith(arg)) ||
    /^(?:--d\w*=|-\w*d)recurse$/.test(arg) ||
    (arg === "recurse" && /^(?:--d\w*|-\w*d)$/.test(args[i - 1] ?? "")));
}

/** Text stages whose options are known and that read no file; undefined = not plain. */
function stageKind(part: ShellPart): "wc" | "text" | undefined {
  const [head, ...args] = part.words;
  if (head === undefined || !TRUSTED_NAME_RE.test(head.raw) || args.some((word) => word.open)) return undefined;
  const name = commandName(head.text);
  const texts = args.map((word) => word.text);
  if (name === "wc") return texts.every((text) => /^-[lwcm]+$/.test(text)) ? "wc" : undefined;
  if (name === "head" || name === "tail") return /^(?:|-\d+|-n ?\d+)$/.test(texts.join(" ")) ? "text" : undefined;
  if (name !== "grep" && name !== "egrep" && name !== "fgrep" && name !== "rg") return undefined;
  const { known, operands } = readOptions(args, { flags: name === "rg" ? "viwF" : "viwEF", values: "e", long: new Map() });
  return known && operands.length === 0 ? "text" : undefined;
}

/** What a plain pipeline that starts with a search prints, and whether its error messages stay hidden. */
function pipelinePrints(line: readonly ShellPart[], quiet: boolean): { prints: ShellSearch["prints"]; hidden: boolean } {
  let out = "";
  let err = "";
  for (const r of line[0].redirects) {
    if (r === ">/dev/null") out = "null";
    else err = r === "2>&1" ? out || "out" : "null";
  }
  if (line[0].after === "|&") err = out || "out";
  const hidden = err === "null" || (err === "out" && line.length > 1);
  if (quiet || (out === "null" && line.length === 1)) return { prints: "nothing", hidden };
  return { prints: line.length > 1 && stageKind(line[line.length - 1]) === "wc" ? "count" : "lines", hidden };
}

/**
 * Finds recursive grep, rg and git grep in a bash command, on the generous
 * side, and reads only what can be read without running a shell. Throws when
 * the command cannot be read. Pure.
 */
export function findSearches(command: string, env: Record<string, string | undefined>): ShellSearches {
  const script: ShellScript = { parts: [], pipes: 0, functions: false, compound: false };
  readScript(command, 0, false, script, true);
  const { parts } = script;
  const lines = new Map<number, ShellPart[]>();
  for (const part of parts) lines.set(part.pipe, [...(lines.get(part.pipe) ?? []), part]);

  const lead = parts.find((part) => part.main);
  const leadCd = lead !== undefined && lead.words.length === 2 && lead.words[0].raw === "cd" && LITERAL_RE.test(lead.words[1].raw) &&
    !lead.words[1].raw.startsWith("-") && lead.redirects.length === 0 && !lead.piped && ["&&", ";", "\n", ""].includes(lead.after) &&
    !parts.some((part) => part.main && part.after === "&") ? lead : undefined;

  const searches: ShellSearch[] = [];
  const searchParts = new Set<ShellPart>();
  const cds: string[] = [];
  let folderKnown = !script.functions && env.CDPATH === undefined && !/\bCDPATH\b/.test(command);
  let tainted = script.functions || script.compound || TAINT_RE.test(command) || env.BASH_ENV !== undefined || env.POSIXLY_CORRECT !== undefined;
  let others = false;
  let writesFile = parts.some((part) => writesSorted(part) || part.words.some((word) => WRITERS.has(commandName(word.text))));

  for (const part of parts) {
    const at = commandAt(part);
    const head = part.words[at];
    const name = head === undefined ? "" : commandName(head.text);
    const args = part.words.slice(at + 1);
    const line = lines.get(part.pipe) ?? [];
    const stage = line.indexOf(part);
    writesFile ||= part.redirects.some((r) => r.includes(">") && !/^\d*(?:>&(?:\d+|-)|(?:&>|>)>?\/dev\/null)$/.test(r));
    if (part.words.slice(0, at).some((word) => word.raw === "function")) {
      tainted = true;
      folderKnown = false;
    }
    if (name === "" || COMPOUND_WORDS.has(head.raw)) continue;

    const wrappedText = SEARCH_WRAPPERS.has(name) || name === "builtin"
      ? name === "eval" ? args.flatMap((word) => word.text.split(/\s+/)).filter((text) => text !== "") : args.map((word) => word.text)
      : [];
    const wrapped = wrappedText.map(commandName);
    const called = [head.text, ...wrapped];
    if (called.some((word) => REDEFINERS.has(word))) tainted = true;
    if (name === "cd" && args.length === 1 && LITERAL_RE.test(args[0].raw)) cds.push(args[0].text);
    if (part !== leadCd && (called.some((word) => OTHER_BUILTINS.has(word)) || (head.raw !== "[" && /[$`*?{[~]/.test(head.raw)))) folderKnown = false;

    if (SEARCH_WRAPPERS.has(name)) {
      const found = wrapped.findIndex((word, i) => GREP_NAMES.has(word) || word === "rg" || (word === "git" && wrapped.slice(i).includes("grep")));
      if (found === -1) others = true;
      else {
        searchParts.add(part);
        searches.push({ tool: wrapped[found] === "rg" ? "rg" : wrapped[found] === "git" ? "git-grep" : "grep", plain: false, prints: "lines", roots: [], silent: false });
        if (!wrappedText.slice(0, found).every((text) => /^(?:-.*|\d.*|.*=.*)$/s.test(text))) others = true;
      }
      continue;
    }

    let tool: ShellSearch["tool"] | undefined;
    let toolArgs = args;
    let gitPlain = true;
    if (GREP_NAMES.has(name)) {
      const taint = `${env.GREP_OPTIONS ?? ""} ${command.includes("GREP_OPTIONS") ? "-r" : ""}`;
      if (isRecursive(name, args.map((word) => word.text), taint)) tool = "grep";
    } else if (name === "rg") tool = "rg";
    else if (name === "git") {
      let sub = 0;
      for (; sub < args.length && args[sub].text.startsWith("-"); sub++) {
        if (args[sub].text !== "--no-pager" && args[sub].text !== "-P") gitPlain = false;
        if (GIT_VALUE_OPTIONS.has(args[sub].text)) sub++;
      }
      if (args[sub]?.text === "grep") {
        tool = "git-grep";
        toolArgs = args.slice(sub + 1);
      }
    }
    const options = tool === undefined ? undefined : readOptions(toolArgs, OPTIONS[tool]);
    if (tool === "rg" && part.piped && options?.known && options.operands.length === 0 && !options.seen.has("files")) tool = undefined;
    if (tool === undefined || options === undefined) {
      const textStage = TEXT_STAGES.has(name) && line.slice(0, stage).some((before) => searchParts.has(before));
      if (part !== leadCd && !textStage && !PLAIN_BUILTINS.has(head.text)) others = true;
      continue;
    }

    searchParts.add(part);
    const stages = line.slice(stage);
    const { operands, seen } = options;
    const plain =
      options.known && gitPlain && TRUSTED_NAME_RE.test(head.raw) && name !== "rgrep" &&
      part.words.slice(0, at).every((word) => KEYWORDS.has(word.raw) || /^(?:LC_ALL|LANG)=[\w.@-]*$/.test(word.raw)) &&
      (tool !== "git-grep" || operands.length === 0 || (options.behindDash !== -1 && options.behindDash <= 0)) &&
      stages.slice(1).every((next, i) => stageKind(next) === "text" || (stageKind(next) === "wc" && i === stages.length - 2)) &&
      !["|", "|&"].includes(stages[stages.length - 1].after) && // a group reads the pipe
      line.every((next) => next.words.every((word) => !/[$`]|[<>]\(/.test(word.raw) && !DEVICE_RE.test(word.text))) &&
      stages.every((next) =>
        next.redirects.every((r) => PLAIN_REDIRECTS.has(r)) &&
        env[commandName(next.words[commandAt(next)].text) === "rg" ? "RIPGREP_CONFIG_PATH" : "GREP_OPTIONS"] === undefined);
    const quiet = ["q", "quiet", "silent"].some((option) => seen.has(option));
    const { prints, hidden } = pipelinePrints(stages, quiet);
    const ignoresOff = tool === "rg" && ["u", "unrestricted", "no-ignore", "no-ignore-messages"].some((option) => seen.has(option));
    searches.push({ tool, plain, prints, roots: operands.map((word) => word.raw), silent: tool === "grep" || hidden || ignoresOff });
  }
  if (tainted) for (const search of searches) search.plain = false;
  return {
    searches,
    cd: folderKnown ? (leadCd ? [leadCd.words[1].text] : []) : null,
    cds,
    words: parts.flatMap((part) => part.words.map((word) => word.text)),
    writesFile,
    others,
  };
}

// ---------------------------------------------------------------------------
// Project searches in bash: what may stay raw
// ---------------------------------------------------------------------------

/**
 * What happens to a bash result. recheck: roots of a raw plan that depends on
 * what the search reaches; bases: folders that printed paths are read from;
 * roots: literal roots, where proof files may lie.
 */
export type SearchPlan =
  | { kind: "none" }
  | { kind: "raw" | "judge" | "hide-all"; recheck: string[]; bases: string[]; roots: string[]; words: string[]; writesFile: boolean; others: boolean };
type ActivePlan = Exclude<SearchPlan, { kind: "none" }>;

/** Entries a reach walk looks at before it counts as reaching. */
export const SEARCH_WALK_LIMIT = 20_000;
const SEARCH_WORD_RE = /(?:^|[^A-Za-z0-9])(?:[a-z]*grep|rg)(?![A-Za-z0-9])/i;

/** A shell path as an absolute path (Git Bash drive paths on win32). Pure. */
function shellAbs(config: Config, base: string, input: string): string {
  return pathApi(config.platform).resolve(base, config.platform === "win32" ? normalizeWindowsShellPath(input) : input);
}

/**
 * win32: true when a folder in front of the last ".." of a path is a link or a
 * junction, or cannot be checked. Windows (realpathSync.native too) removes
 * ".." from the text first, but Git Bash tools go up from the link's target,
 * so such a path names another folder for them.
 */
function linkBeforeUp(target: string): boolean {
  const steps = target.split(/[\\/]+/);
  const last = steps.lastIndexOf("..");
  let current = "";
  for (let i = 0; i < last; i++) {
    current = i === 0 ? `${steps[0]}\\` : path.win32.join(current, steps[i]);
    // A drive, "." and ".." name no new folder: the one above ".." was checked.
    if (i === 0 || steps[i] === "" || steps[i] === "." || steps[i] === "..") continue;
    try {
      if (fs.lstatSync(current).isSymbolicLink()) return true;
    } catch {
      return true;
    }
  }
  return false;
}

/** True when abs equals root or lies in it, as text. Pure. */
function isInside(config: Config, root: string, abs: string): boolean {
  const { platform } = config;
  return relativeInside(normalizeForPlatform(root, platform), normalizeForPlatform(abs, platform), caseInsensitive(platform)) !== null;
}

/**
 * True when a search of these folders or files can read an excluded file, or
 * when that is not known (missing or unreadable root, a parent of the project,
 * too many entries). Every entry is judged by its lexical and its real path;
 * linked folders are followed. `.git` is skipped.
 */
export function reachesExcluded(rules: readonly Rule[], config: Config, roots: readonly string[], limit: number = SEARCH_WALK_LIMIT): boolean {
  const ci = caseInsensitive(config.platform);
  const api = pathApi(config.platform);
  const realRoot = nativeRealpath(config.root) ?? config.root;
  type Folder = { abs: string; real: string; rels: string[]; up: Folder | null };
  const queue: Folder[] = [];
  let seen = 0;
  /** True = reaches. Queues a folder. `up` is the folder that holds a link. */
  const enter = (abs: string, up: Folder | null): boolean => {
    const real = nativeRealpath(abs);
    const stat = real === null ? undefined : fs.statSync(abs, { throwIfNoEntry: false });
    if (real === null || stat === undefined) return up === null; // a broken link shows nothing
    const isDir = stat.isDirectory();
    if (isExcludedAbs(rules, config, abs, isDir).excluded) return true;
    if (!isDir) return false;
    if (isInside(config, abs, config.root) || isInside(config, real, realRoot)) {
      if (abs !== config.root && real !== realRoot) return true; // a parent of the project
    }
    for (let folder = up; folder !== null; folder = folder.up) if (folder.real === real) return false;
    queue.push({ abs, real, rels: pathsFromAbs(config, abs), up });
    return false;
  };
  if (roots.some((root) => enter(root, null))) return true;
  for (let next = 0; next < queue.length; next++) {
    const folder = queue[next];
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(folder.abs, { withFileTypes: true });
    } catch {
      return true;
    }
    for (const entry of entries) {
      if (++seen > limit) return true;
      const abs = api.join(folder.abs, entry.name);
      if (entry.isSymbolicLink()) {
        if (enter(abs, folder)) return true;
        continue;
      }
      const isDir = entry.isDirectory();
      const rels = folder.rels.map((rel) => `${rel === "" ? "" : `${rel}/`}${entry.name}`.normalize("NFC"));
      // The parents are known to be allowed, so the entry itself decides.
      if (rels.some((rel) => lastMatch(rules, rel, isDir, ci).excluded)) return true;
      if (!isDir || entry.name === ".git") continue;
      if (rels.length === 0) {
        if (enter(abs, folder)) return true;
      } else queue.push({ abs, real: api.join(folder.real, entry.name), rels, up: folder });
    }
  }
  return false;
}

/**
 * The plan for a bash command: "raw" only when every condition is known, see
 * the header. Never throws: an error gives "hide-all" when the command holds a
 * search word, else "none".
 */
export function planShellSearch(command: string, rules: readonly Rule[], config: Config, cwd: string, commandPrefix = ""): SearchPlan {
  try {
    if (rules.length === 0) return { kind: "none" };
    const { searches, cd, cds, words, writesFile, others } = findSearches(command, config.env);
    if (searches.length === 0) return { kind: "none" };
    const bases = new Set([cwd, config.root]);
    for (const target of cds) {
      for (const base of [...bases].slice(0, 16)) {
        const abs = shellAbs(config, base, target);
        if (!DEVICE_RE.test(abs) && isDirectory(abs)) bases.add(abs);
      }
    }
    const literals = searches.flatMap((search) => search.roots).filter((root) => LITERAL_RE.test(root) && !/^\/\//.test(root));
    const roots = [...new Set(literals.flatMap((root) => [...bases].map((base) => shellAbs(config, base, root))))];

    let folder: string | null = cd === null ? null : cd.reduce((base, target) => shellAbs(config, base, target), cwd);
    if (folder !== null && cd !== null && cd.length > 0) {
      try {
        fs.accessSync(folder, fs.constants.R_OK | fs.constants.X_OK);
        if (!isDirectory(folder) || DEVICE_RE.test(folder)) folder = null;
      } catch {
        folder = null;
      }
    }
    /** Absolute path of a root, or null when it is not a plain literal that exists. */
    const literalRoot = (root: string): string | null => {
      if (folder === null || !LITERAL_RE.test(root) || /^\/\//.test(root)) return null;
      const abs = shellAbs(config, folder, root);
      if (DEVICE_RE.test(abs) || !exists(abs)) return null;
      // Behind a link, ".." is another folder for the tool than for this text.
      const asTool = root.startsWith("/") ? root : `${folder}/${root}`;
      if (config.platform === "win32") return linkBeforeUp(root.startsWith("/") ? normalizeWindowsShellPath(root) : asTool) ? null : abs;
      return nativeRealpath(asTool) === nativeRealpath(abs) ? abs : null;
    };
    const recheck: string[] = [];
    const isRaw = (search: ShellSearch): boolean => {
      if (!search.plain) return false;
      if (search.prints !== "lines" && search.silent) return true;
      if (search.tool === "git-grep" || folder === null) return false;
      const own = search.roots.length === 0 ? [folder] : search.roots.map(literalRoot);
      if (own.includes(null)) return false;
      recheck.push(...(own as string[]));
      return true;
    };
    const known = commandPrefix === "" && searches.every(isRaw);
    // A copy that the command itself makes of an excluded file has an allowed name.
    const raw = known && !(writesFile && recheck.length > 0) && !reachesExcluded(rules, config, recheck);
    return { kind: raw ? "raw" : "judge", recheck: raw ? recheck : [], bases: [...bases], roots, words, writesFile, others };
  } catch {
    if (!SEARCH_WORD_RE.test(command)) return { kind: "none" };
    return { kind: "hide-all", recheck: [], bases: [], roots: [], words: [], writesFile: true, others: true };
  }
}

// ---------------------------------------------------------------------------
// Project searches in bash: judging a result line by line
// ---------------------------------------------------------------------------

const LINE_CHARS = 4_096;
const LINE_CANDIDATES = 64;
const DISK_CHECKS = 100_000;
/**
 * Time for the disk checks of one result. A check costs far more on Windows
 * (about 30-60 µs) than on Linux or macOS, so the count alone can take seconds.
 */
const DISK_CHECK_MS = 1_500;
const PROOF_FILE_BYTES = 5 * 1024 * 1024;
const PROOF_TOTAL_BYTES = 64 * 1024 * 1024;
const PROOF_SEARCH_CHARS = 200_000_000;
/** File times can be a little older than the clock that started the command. */
const TIME_TOLERANCE_MS = 50;
// Pi's own last lines (dist/core/tools/bash.js), exact.
const STATUS_RE =
  /^(?:Command exited with code \d{1,3}|Command aborted|Command terminated without an exit code|Command timed out after \d{1,9}(?:\.\d{1,3})? seconds(?:\. The shell exited with code \d{1,3} after \d{1,9}(?:\.\d{1,3})? seconds, but background processes it started kept writing output until the timeout\.)?)$/;
const CUT_RE =
  /^(\[Showing (?:lines \d{1,9}-\d{1,9} of \d{1,9}(?: \(\d{1,6}(?:\.\d)?[KM]?B limit\))?|last \d{1,9}(?:\.\d)?[KM]?B of line \d{1,9} \(line is \d{1,9}(?:\.\d)?[KM]?B\)))\. Full output: [^\n]*\]$/;
const TOOL_MESSAGE_RE =
  /^(?:[ef]?grep|rg): (?:(.+): IO error for operation on )?(.+): (?:Permission denied|No such file or directory|Is a directory)(?: \(os error \d{1,3}\))?$/;
const UNPROVEN_HINT =
  "they could not be matched to an allowed file. Use the grep tool, or run the search on its own with file names, " +
  "for example: grep -rnH PATTERN FOLDER; run other commands separately";
const OTHERS_NOTICE =
  "[This call also ran another command. Its output and its result are not shown, and the exit code may not be its own. " +
  "Do not report its result from this call. A check, such as tests or lint, can be run again on its own. " +
  "A command that changes something must not be repeated before you know whether it ran]";

type Found = { abs: string; file: boolean; own: boolean; excluded: boolean; size: number };
type Proof = { content: string; lines: string[]; whole?: Set<string> };

/** Proof of printed lines for one result: which files they name, and whether their text stands there. */
class Proofs {
  private found = new Map<string, Found[]>();
  private verdicts = new Map<string, boolean>();
  private proofs = new Map<string, Proof | null>();
  private disk = DISK_CHECKS;
  private diskUntil = performance.now() + DISK_CHECK_MS;
  private bytes = PROOF_TOTAL_BYTES;
  private chars = PROOF_SEARCH_CHARS;
  private zones: string[];
  private plan: ActivePlan;
  private rules: readonly Rule[];
  private config: Config;
  private startedAt: number;

  constructor(plan: ActivePlan, rules: readonly Rule[], config: Config, startedAt: number) {
    this.plan = plan;
    this.rules = rules;
    this.config = config;
    this.startedAt = startedAt;
    this.zones = [config.root, nativeRealpath(config.root) ?? config.root, ...plan.roots];
  }

  /** What a printed path names, in every base folder. Only project files and literal roots are looked up. */
  look(printed: string): Found[] {
    // Once the disk budget (count or time) is spent no line can be proven, so skip the work.
    if (this.disk <= 0 || printed === "" || printed.length > LINE_CHARS || /^(?:\/\/|\\)|\0/.test(printed)) return [];
    // ".." may only lead: "x/../a" would show "x" without a check.
    const steps = printed.split(/[\\/]+/);
    const first = steps.findIndex((step) => !["", ".", ".."].includes(step));
    if (first !== -1 && steps.lastIndexOf("..") > first) return [];
    const known = this.found.get(printed);
    if (known) return known;
    const out: Found[] = [];
    for (const abs of new Set(this.plan.bases.map((base) => shellAbs(this.config, base, printed)))) {
      if (DEVICE_RE.test(abs) || !this.zones.some((zone) => isInside(this.config, zone, abs))) continue;
      if (this.disk-- <= 0 || performance.now() > this.diskUntil) {
        this.disk = 0;
        return [];
      }
      let stat: fs.Stats | undefined;
      try {
        stat = fs.statSync(abs, { throwIfNoEntry: false });
      } catch {
        stat = undefined;
      }
      if (stat === undefined) continue;
      let excluded = this.verdicts.get(abs);
      if (excluded === undefined) {
        excluded = isExcludedAbs(this.rules, this.config, abs, stat.isDirectory()).excluded;
        this.verdicts.set(abs, excluded);
      }
      const own = this.plan.writesFile && Math.max(stat.mtimeMs, stat.ctimeMs) >= this.startedAt - TIME_TOLERANCE_MS;
      out.push({ abs, file: stat.isFile(), own, excluded, size: stat.size });
    }
    this.found.set(printed, out);
    return out;
  }

  private proof(file: Found): Proof | null {
    let proof = this.proofs.get(file.abs);
    if (proof !== undefined) return proof;
    proof = null;
    if (file.size <= PROOF_FILE_BYTES && file.size <= this.bytes) {
      this.bytes -= file.size;
      try {
        const content = fs.readFileSync(file.abs, "utf8");
        const lines = content.split("\n").map((line) => line.replace(/\r$/, ""));
        if (lines.at(-1) === "") lines.pop();
        proof = { content, lines };
      } catch {
        // Unreadable or gone: no proof.
      }
    }
    this.proofs.set(file.abs, proof);
    return proof;
  }

  /** True when the text behind "path:" or "path-" stands in the file, as it is or behind a line number and a column. */
  stands(file: Found, text: string): boolean {
    const proof = this.proof(file);
    if (proof === null) return false;
    const rest = text.replace(/\r$/, "");
    if (/^(?:0|[1-9]\d{0,8})$/.test(rest) && Number(rest) <= proof.lines.length) return true;
    const numbered = /^([1-9]\d{0,8})[:-](.*)$/s.exec(rest);
    const line = numbered === null ? undefined : proof.lines[Number(numbered[1]) - 1];
    if (numbered !== null && line !== undefined) {
      if (line.includes(numbered[2])) return true;
      const column = /^([1-9]\d{0,8}):(.*)$/s.exec(numbered[2]);
      if (column !== null && Number(column[1]) <= Buffer.byteLength(line) + 1 && line.includes(column[2])) return true;
    }
    proof.whole ??= new Set(proof.lines);
    if (proof.whole.has(rest)) return true;
    this.chars -= proof.content.length;
    return this.chars >= 0 && proof.content.includes(rest);
  }

  /** "kept", "excluded" (the line names an excluded file) or "unproven". */
  judge(line: string): "kept" | "excluded" | "unproven" {
    if (this.plan.kind === "hide-all") return line === "" ? "kept" : "unproven";
    if (line === "" || line === "--") return "kept";
    let excluded = false;
    const allowed = (printed: string, anyKind = false): Found | undefined => {
      const found = this.look(printed).filter((file) => anyKind || file.file);
      if (found.some((file) => file.excluded)) excluded = true;
      return found.find((file) => !file.excluded && !file.own);
    };
    const binary = /^Binary file (.+) matches$/.exec(line);
    if (binary !== null && allowed(binary[1])) return "kept";
    const message = TOOL_MESSAGE_RE.exec(line);
    if (message !== null && (message[1] === undefined || message[1] === message[2])) {
      if (this.plan.words.includes(message[2]) || (allowed(message[2], true) && !excluded)) return "kept";
    }
    // "path:" and "path-" first: their path is looked up once for all its lines,
    // while the whole line as a name costs a disk check for every line.
    let candidates = 0;
    const separator = /[:-]/g;
    for (let m = separator.exec(line); m !== null && m.index < LINE_CHARS; m = separator.exec(line)) {
      if (m.index === 0 || (m.index === 1 && this.config.platform === "win32" && /^[A-Za-z]:/.test(line))) continue;
      if (++candidates > LINE_CANDIDATES) break;
      for (const file of this.look(line.slice(0, m.index))) {
        if (!file.file) continue;
        if (file.excluded) excluded = true;
        else if (!file.own && this.stands(file, line.slice(m.index + 1))) return "kept";
      }
    }
    if (allowed(line)) return "kept";
    return excluded ? "excluded" : "unproven";
  }
}

/**
 * Shows only what is proven harmless: names of allowed files, numbers bounded
 * by them, text that stands in the allowed file it is printed for, and fixed
 * wording. Everything else is hidden and counted. Pi's status lines at the end
 * stay; the path of Pi's full-output file is removed.
 */
export function judgeSearchText(
  text: string,
  plan: SearchPlan,
  rules: readonly Rule[],
  config: Config,
  startedAt: number,
  proofs?: Proofs,
): { text: string; excluded: number; unproven: number } {
  if (plan.kind === "none") return { text, excluded: 0, unproven: 0 };
  const judge = proofs ?? new Proofs(plan, rules, config, startedAt);
  let body = text;
  let tail = "";
  const status: string[] = [];
  while (status.length < 2) {
    const at = body.lastIndexOf("\n\n");
    const last = at === -1 ? body : body.slice(at + 2);
    const cut = CUT_RE.exec(last);
    if (cut === null && !STATUS_RE.test(last)) break;
    status.unshift(cut === null ? last : `${cut[1]}]`);
    tail = `${at === -1 ? "" : "\n\n"}${status[0]}${tail}`;
    body = at === -1 ? "" : body.slice(0, at);
  }
  let excluded = 0;
  let unproven = 0;
  const kept: string[] = [];
  for (const raw of body === "(no output)" ? [] : body.split("\n")) {
    const line = raw.replace(/\x1b\[[0-9;]*[mK]/g, "");
    const verdict = judge.judge(line);
    if (verdict === "kept") kept.push(line);
    else if (verdict === "excluded") excluded++;
    else unproven++;
  }
  if (excluded + unproven === 0) return { text: `${kept.length === 0 ? body : kept.join("\n")}${tail}`, excluded, unproven };
  const blocks = [
    kept.join("\n").replace(/\n+$/, ""),
    excluded > 0 ? `[${excluded} lines hidden by ${IGNORE_FILE}]` : "",
    unproven > 0 ? `[${unproven} lines hidden: ${UNPROVEN_HINT}]` : "",
    plan.others ? OTHERS_NOTICE : "",
    ...status,
  ];
  return { text: blocks.filter((block) => block !== "").join("\n\n"), excluded, unproven };
}

/**
 * Judges every text of a bash result: content, details.truncation.content and
 * structuredContent.output, and removes the path of Pi's full-output file.
 * undefined = nothing to change.
 */
export function judgeSearchResult(
  event: ToolResultEvent,
  plan: SearchPlan,
  rules: readonly Rule[],
  config: Config,
  startedAt: number,
): { content: unknown; details?: unknown; structuredContent?: unknown } | undefined {
  if (plan.kind === "none") return undefined;
  const proofs = new Proofs(plan, rules, config, startedAt);
  let changed = false;
  const judged = (text: string): string => {
    const result = judgeSearchText(text, plan, rules, config, startedAt, proofs).text;
    if (result !== text) changed = true;
    return result;
  };
  /** A copy without the full-output path; undefined stays undefined. */
  const without = (value: unknown, key: string): Record<string, unknown> | undefined => {
    if (value === null || typeof value !== "object") return undefined;
    const { [key]: removed, ...rest } = value as Record<string, unknown>;
    if (removed !== undefined) changed = true;
    return rest;
  };
  const content = (event.content ?? []).map((block) =>
    block.type === "text" && typeof block.text === "string" ? { ...block, text: judged(block.text) } : block);
  const details = without(event.details, "fullOutputPath");
  const truncation = details?.truncation as { content?: unknown } | undefined;
  if (details && typeof truncation?.content === "string") details.truncation = { ...truncation, content: judged(truncation.content) };
  const structuredContent = without(event.structuredContent, "full_output_path");
  if (typeof structuredContent?.output === "string") structuredContent.output = judged(structuredContent.output);
  if (!changed) return undefined;
  return { content, ...(details ? { details } : {}), ...(structuredContent ? { structuredContent } : {}) };
}

/** The result shown when the filter itself failed: notices only. */
function withheldResult(others: boolean): { content: unknown; details: unknown } {
  const text = [`[All lines hidden: ${UNPROVEN_HINT}]`, others ? OTHERS_NOTICE : ""].filter((block) => block !== "").join("\n\n");
  return { content: [{ type: "text", text }], details: {} };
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

/** Stored plans of bash calls; the newest are kept. */
const STORED_PLANS = 1_000;
type StoredPlan = { plan: SearchPlan; rules: readonly Rule[]; startedAt: number };

/** Wires the handlers. Separate from the default export so tests can pass a config. */
export function register(pi: ExtensionAPI, config: Config): void {
  const warnMode = (): boolean => (config.env[MODE_ENV] ?? "").trim().toLowerCase() === "warn";
  const plans = new Map<string, StoredPlan>();

  /** Pi's shellCommandPrefix; "unknown" when it cannot be read, so that no result stays raw. */
  const commandPrefix = (): string => {
    try {
      const prefix = (pi.getSettings() as { shellCommandPrefix?: unknown }).shellCommandPrefix;
      return prefix === undefined || prefix === "" ? "" : "set";
    } catch {
      return "unknown";
    }
  };

  pi.on("session_start", (event: { reason: string }, ctx: ExtensionContext) => {
    try {
      const active = pi.getActiveTools();
      const add = searchToolsToAdd({
        reason: event.reason,
        hasMessages: ctx.sessionManager.getBranch().some((entry) => /message|compaction|summary/.test(entry.type)),
        settings: pi.getSettings(),
        argv: config.argv ?? ["--tools"], // unknown command line: leave the tools alone
        active,
        hasRules: loadRules(config.root).length > 0,
      });
      if (add.length > 0) pi.setActiveTools([...active, ...add]);
    } catch {
      // The tools stay as they are.
    }
  });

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
      if (m.excluded) {
        const reason = `Shell read blocked: ${blockReason(m.path ?? "", m.rule ?? "")}`;
        if (!warnMode()) return { block: true, reason };
        notify(ctx, `Agent Collections file exclusions (warn mode, not blocked): ${reason}`);
      }
      if (tool === "bash" && event.toolCallId !== undefined) {
        const plan = planShellSearch(input.command, rules, config, cwd, commandPrefix());
        plans.set(event.toolCallId, { plan, rules, startedAt: Date.now() });
        if (plans.size > STORED_PLANS) plans.delete(plans.keys().next().value as string);
      }
    }
    return undefined;
  });

  /** A bash result: judged with the plan of its call. */
  const bashResult = (event: ToolResultEvent, cwd: string): object | undefined => {
    const command = event.input?.command;
    if (typeof command !== "string") return undefined;
    const id = event.toolCallId ?? "";
    let stored = plans.get(id);
    plans.delete(id);
    if (stored === undefined) {
      const rules = loadRules(config.root);
      stored = { plan: planShellSearch(command, rules, config, cwd, "unknown"), rules, startedAt: 0 };
    }
    const { plan, rules, startedAt } = stored;
    if (plan.kind === "none") return undefined;
    try {
      if (plan.kind !== "raw") return judgeSearchResult(event, plan, rules, config, startedAt);
      // Raw by reach: the command may have made excluded files.
      if (plan.recheck.length === 0 || !reachesExcluded(rules, config, plan.recheck)) return undefined;
      return judgeSearchResult(event, { ...plan, kind: "judge" }, rules, config, startedAt);
    } catch {
      return withheldResult(plan.others);
    }
  };

  pi.on("tool_result", (event: ToolResultEvent, ctx: ExtensionContext) => {
    const tool = event.toolName;
    const cwd = ctx?.cwd ?? config.root;
    if (tool === "bash") return bashResult(event, cwd) as never;
    if (tool !== "grep" && tool !== "find" && tool !== "ls") return undefined;
    if (event.isError || !Array.isArray(event.content)) return undefined;
    const rules = loadRules(config.root);
    if (rules.length === 0) return undefined;
    try {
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
    } catch {
      return { content: [{ type: "text", text: `[Result withheld: it could not be checked against ${IGNORE_FILE}]` }], details: {} } as never;
    }
  });
}

export default function eversisFileExclusions(pi: ExtensionAPI): void {
  register(pi, {
    // This file sits at <root>/.pi/extensions/.
    root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", ".."),
    home: os.homedir(),
    platform: process.platform,
    env: process.env,
    argv: process.argv,
  });
}
