#!/usr/bin/env node
/**
 * Merge .claude/settings.json for a consumer install (Agent Collections).
 *
 * Ownership split (Q8 in docs/specs/claude-code-setup/claude-code-setup.plan.md):
 *  - First run (no existing file): seed the whole file from
 *    templates/claude-settings.json.
 *  - Every run: fully regenerate `permissions.deny` (from .claudeignore path
 *    classes — the single source of truth for path classes) and
 *    `enabledMcpjsonServers` (from the current MCP selection). Every other
 *    key in an existing file — including `permissions.allow` and anything a
 *    consumer added by hand — is left untouched.
 *  - Preserve mode (CS_PRESERVE_EXISTING=true, upgrade/sync reusing the
 *    record): `enabledMcpjsonServers` is the selection plus every catalog id
 *    already present in `.mcp.json` (CS_MCP_JSON_PATH), so servers that
 *    mcp-merge.mjs kept on disk stay enabled in Claude Code.
 *  - Every run: framework-owned hook entries keyed by (event, launcher) —
 *    three entries, one per row of FRAMEWORK_HOOK_EVENTS, each running one
 *    launcher command (framework launcher path in the command):
 *      - `hooks.PreToolUse`, matcher `Bash`, spec artifact guard
 *        (.claude/hooks/eversis-validate-spec.cjs) — records when a shell
 *        command starts, so the post hook can find spec files it changed;
 *      - `hooks.PreToolUse`, matcher `Write|Edit|MultiEdit`, research gate
 *        guard (.claude/hooks/eversis-research-gate-guard.cjs) — refuses a
 *        plan write or edit under docs/specs/ while the research gate of its
 *        task is open; a settings entry, so it runs in the main session and
 *        inside subagents;
 *      - `hooks.PostToolUse`, matcher `Write|Edit|MultiEdit|Bash`, spec
 *        artifact guard — validates spec artifacts written by an edit tool
 *        or changed by a shell command.
 *    Each entry is written only when its launcher exists in the target
 *    (CS_HOOK_LAUNCHER_PATH for the spec artifact guard,
 *    CS_GUARD_LAUNCHER_PATH for the research gate guard), and removed
 *    otherwise, so the settings never point at a missing file. The rule
 *    applies to each (event, launcher) pair on its own: a framework entry is
 *    found by its launcher path in the command within its event; a stale
 *    framework entry (for example the older single `PostToolUse` entry with
 *    matcher `Write|Edit|MultiEdit`) is replaced in place; a missing entry
 *    is appended at the end of its event array (so an existing install with
 *    only the two spec artifact entries gains the research gate entry after
 *    the `Bash` entry); and every consumer hook (other events, other entries
 *    of these two events) is kept in order. A fresh `PreToolUse` array lists
 *    the `Bash` entry first. Re-runs are byte-identical. A removal that
 *    empties `PreToolUse`, `PostToolUse` or `hooks` drops that key. A
 *    non-array `PreToolUse` or `PostToolUse` is refused before anything is
 *    changed.
 *  - Remove-hook mode (CS_MODE=remove-hook, Claude deselected): only the
 *    framework hook entries (all three) are dropped from
 *    CS_EXISTING_JSON; nothing else is regenerated and no template or
 *    .claudeignore is read. Prints nothing when there is no existing file.
 */
import fs from 'node:fs';

function fail(msg) {
  console.error(`[claude-settings-merge] ${msg}`);
  process.exit(1);
}

const existingJson = process.env.CS_EXISTING_JSON ?? '';
const templatePath = process.env.CS_TEMPLATE_PATH;
const claudeignorePath = process.env.CS_CLAUDEIGNORE_PATH;
const mcpServersCsv = process.env.CS_MCP_SERVER_IDS ?? '';
const preserveExisting = process.env.CS_PRESERVE_EXISTING === 'true';
const mcpJsonPath = process.env.CS_MCP_JSON_PATH ?? '';
const serverListPath = process.env.CS_SERVER_LIST_PATH ?? '';
const hookLauncherPath = process.env.CS_HOOK_LAUNCHER_PATH ?? '';
const guardLauncherPath = process.env.CS_GUARD_LAUNCHER_PATH ?? '';
const mode = process.env.CS_MODE ?? '';

/** Launcher locations as Claude Code sees them; each identifies its entries. */
const SPEC_HOOK_LAUNCHER = '.claude/hooks/eversis-validate-spec.cjs';
const RESEARCH_GATE_LAUNCHER = '.claude/hooks/eversis-research-gate-guard.cjs';

function launcherCommand(launcher) {
  return `node "\${CLAUDE_PROJECT_DIR}/${launcher}"`;
}

/**
 * Framework-owned entries, one row per (event, launcher), in the order they
 * are written into a new `hooks` object and a new event array. `PreToolUse`
 * on Bash records the start of a shell command (spec artifact guard);
 * `PreToolUse` on Write|Edit|MultiEdit runs the research gate guard;
 * `PostToolUse` validates what an edit tool or a shell command changed
 * (spec artifact guard).
 */
const FRAMEWORK_HOOK_EVENTS = [
  { event: 'PreToolUse', matcher: 'Bash', launcher: SPEC_HOOK_LAUNCHER },
  { event: 'PreToolUse', matcher: 'Write|Edit|MultiEdit', launcher: RESEARCH_GATE_LAUNCHER },
  { event: 'PostToolUse', matcher: 'Write|Edit|MultiEdit|Bash', launcher: SPEC_HOOK_LAUNCHER },
];

/** Owned event names, in first-appearance order of FRAMEWORK_HOOK_EVENTS. */
const OWNED_EVENTS = [...new Set(FRAMEWORK_HOOK_EVENTS.map((row) => row.event))];

function frameworkHookEntry(row) {
  return {
    matcher: row.matcher,
    hooks: [{ type: 'command', command: launcherCommand(row.launcher) }],
  };
}

function runsLauncher(hook, launcher) {
  return (
    hook !== null &&
    typeof hook === 'object' &&
    typeof hook.command === 'string' &&
    hook.command.replace(/\\/g, '/').includes(launcher)
  );
}

/**
 * Bring `settings.hooks.PreToolUse` and `settings.hooks.PostToolUse` to the
 * wanted state: one framework entry per row of FRAMEWORK_HOOK_EVENTS whose
 * launcher is wanted (`wanted(launcher)` is true), none for the others.
 * Each event is handled on its own: inner hooks that run one of that
 * event's framework launchers are stripped from every entry; an entry left
 * with no hooks by that strip is dropped. A wanted framework entry goes
 * where the first entry stripped for its launcher was (or at the end of the
 * array), so re-runs are byte-identical, consumer order is kept, and an
 * older framework entry with a different matcher is upgraded in the same
 * position. An event array or a `hooks` object emptied by removal is
 * dropped. Mutates `settings`.
 */
function applyFrameworkHook(settings, wanted) {
  const anyWanted = FRAMEWORK_HOOK_EVENTS.some((row) => wanted(row.launcher));
  if (settings.hooks === undefined) {
    if (!anyWanted) return;
    settings.hooks = {};
  } else if (
    typeof settings.hooks !== 'object' ||
    settings.hooks === null ||
    Array.isArray(settings.hooks)
  ) {
    fail(
      '.claude/settings.json "hooks" is not an object — refusing to merge (fix the file by hand, then re-run).',
    );
  }
  // Check every owned event before changing any, so a refusal leaves no
  // half-merged state behind.
  for (const event of OWNED_EVENTS) {
    const value = settings.hooks[event];
    if (value !== undefined && !Array.isArray(value)) {
      fail(
        `.claude/settings.json "hooks.${event}" is not an array — refusing to merge (fix the file by hand, then re-run).`,
      );
    }
  }

  let removedAny = false;
  for (const event of OWNED_EVENTS) {
    const rows = FRAMEWORK_HOOK_EVENTS.filter((row) => row.event === event);
    if (applyFrameworkHookEvent(settings.hooks, event, rows, wanted)) removedAny = true;
  }
  if (removedAny && Object.keys(settings.hooks).length === 0) {
    delete settings.hooks;
  }
}

/**
 * Apply the framework entry rule to one event array of `hooks` for that
 * event's rows (see applyFrameworkHook). Returns true when a framework hook
 * was stripped. Mutates `hooks`.
 */
function applyFrameworkHookEvent(hooks, event, rows, wanted) {
  const hadEvent = hooks[event] !== undefined;
  const current = hadEvent ? hooks[event] : [];
  const isOwned = (hook) => rows.some((row) => runsLauncher(hook, row.launcher));

  const next = [];
  // Position in `next` of the first entry stripped for each row, or -1.
  const insertAt = rows.map(() => -1);
  let removedAny = false;
  for (const entry of current) {
    const inner = entry && typeof entry === 'object' && Array.isArray(entry.hooks) ? entry.hooks : null;
    if (!inner || !inner.some(isOwned)) {
      next.push(entry);
      continue;
    }
    removedAny = true;
    rows.forEach((row, i) => {
      if (insertAt[i] === -1 && inner.some((hook) => runsLauncher(hook, row.launcher))) {
        insertAt[i] = next.length;
      }
    });
    const kept = inner.filter((hook) => !isOwned(hook));
    if (kept.length > 0) next.push({ ...entry, hooks: kept });
  }

  // Wanted rows with a known position go back there (highest position
  // first, so earlier positions stay valid; rows that share a position keep
  // row order); the others are appended in row order.
  const placed = rows
    .map((row, i) => ({ row, i, at: insertAt[i] }))
    .filter((item) => wanted(item.row.launcher) && item.at !== -1)
    .sort((a, b) => b.at - a.at || b.i - a.i);
  for (const item of placed) next.splice(item.at, 0, frameworkHookEntry(item.row));
  rows.forEach((row, i) => {
    if (wanted(row.launcher) && insertAt[i] === -1) next.push(frameworkHookEntry(row));
  });

  if (next.length > 0 || (hadEvent && !removedAny)) {
    hooks[event] = next;
  } else {
    delete hooks[event];
  }
  return removedAny;
}

if (mode === 'remove-hook') {
  if (!existingJson.trim()) process.exit(0);
  let parsed;
  try {
    parsed = JSON.parse(existingJson);
  } catch {
    fail('Existing .claude/settings.json is not valid JSON.');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    fail('Existing .claude/settings.json is not a JSON object.');
  }
  applyFrameworkHook(parsed, () => false);
  process.stdout.write(`${JSON.stringify(parsed, null, 2)}\n`);
  process.exit(0);
} else if (mode !== '') {
  fail(`Unknown CS_MODE: ${mode}`);
}

if (!templatePath || !claudeignorePath) {
  fail('Missing required environment variables for Claude settings merge.');
}

/**
 * Translate .claudeignore's gitignore-style path classes into Claude Code
 * `permissions.deny` Read() globs. Mirrors gitignore anchoring: a pattern
 * with an internal "/" (before any trailing slash) is root-anchored;
 * everything else matches at any depth.
 */
function denyPatternsFromClaudeignore(path) {
  if (!fs.existsSync(path)) return [];
  const lines = fs.readFileSync(path, 'utf8').split(/\r?\n/);
  const patterns = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('!')) {
      // Gitignore negation (re-allow) has no equivalent in Claude Code's
      // permissions.deny — it's a flat deny list, not an ordered set of
      // rules. Skip rather than emit a literal "!"-prefixed glob, which
      // would never match anything and silently look like it worked.
      continue;
    }

    const isDir = line.endsWith('/');
    // A leading "/" is gitignore's own root-anchor marker (e.g. "/dist/")
    // — strip it before checking for an *internal* "/", otherwise it both
    // double-counts as anchoring evidence and survives into the glob as a
    // literal ".//dist/**" (a malformed double slash that may not match).
    const bodyWithLeadingSlash = isDir ? line.slice(0, -1) : line;
    const body = bodyWithLeadingSlash.replace(/^\//, '');
    const anchored = body.includes('/') || bodyWithLeadingSlash.startsWith('/');

    let glob;
    if (anchored) {
      glob = isDir ? `./${body}/**` : `./${body}`;
    } else {
      glob = isDir ? `./**/${body}/**` : `./**/${body}`;
    }
    patterns.push(`Read(${glob})`);
  }
  return [...new Set(patterns)];
}

let existing;
try {
  existing = existingJson.trim() ? JSON.parse(existingJson) : null;
} catch {
  fail('Existing .claude/settings.json is not valid JSON.');
}

let result;
if (existing) {
  result = existing;
} else {
  if (!fs.existsSync(templatePath)) {
    fail(`Template not found: ${templatePath}`);
  }
  result = JSON.parse(fs.readFileSync(templatePath, 'utf8'));
}

if (result.permissions === undefined) {
  result.permissions = {};
} else if (
  typeof result.permissions !== 'object' ||
  result.permissions === null ||
  Array.isArray(result.permissions)
) {
  fail(
    '.claude/settings.json "permissions" is not an object — refusing to merge (fix the file by hand, then re-run).',
  );
}

result.permissions.deny = denyPatternsFromClaudeignore(claudeignorePath);

/**
 * Catalog ids present in the consumer's `.mcp.json`, in file order. Any
 * problem (no path, missing / invalid file or catalog) yields [] so preserve
 * mode silently falls back to the selection — never a failed install.
 */
function catalogIdsInMcpJson(mcpPath, listPath) {
  if (!mcpPath || !listPath) return [];
  try {
    const catalogIds = new Set(JSON.parse(fs.readFileSync(listPath, 'utf8')).servers ?? []);
    const servers = JSON.parse(fs.readFileSync(mcpPath, 'utf8')).mcpServers;
    if (!servers || typeof servers !== 'object' || Array.isArray(servers)) return [];
    return Object.keys(servers).filter((id) => catalogIds.has(id));
  } catch {
    return [];
  }
}

const enabled = mcpServersCsv
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
if (preserveExisting) {
  // Selection order first, then preserved ids not already listed.
  for (const id of catalogIdsInMcpJson(mcpJsonPath, serverListPath)) {
    if (!enabled.includes(id)) enabled.push(id);
  }
}
result.enabledMcpjsonServers = enabled;

const launcherPresent = {
  [SPEC_HOOK_LAUNCHER]: Boolean(hookLauncherPath) && fs.existsSync(hookLauncherPath),
  [RESEARCH_GATE_LAUNCHER]: Boolean(guardLauncherPath) && fs.existsSync(guardLauncherPath),
};
applyFrameworkHook(result, (launcher) => launcherPresent[launcher] === true);

process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
