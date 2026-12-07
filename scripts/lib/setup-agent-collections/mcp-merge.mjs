#!/usr/bin/env node
/**
 * Merge selected MCP server entries into consumer mcp.json (Agent Collections).
 */
import fs from 'node:fs';

const host = process.env.MCP_HOST || 'cursor';
const targetDir = process.env.MCP_TARGET_DIR?.replace(/\\/g, '/');
const distIndex = process.env.MCP_DIST_INDEX?.replace(/\\/g, '/');
const collections = process.env.MCP_COLLECTIONS_HOME?.replace(/\\/g, '/');
const useRelative = process.env.MCP_USE_RELATIVE === 'true';
const existingJson = process.env.MCP_EXISTING_JSON ?? '{}';
const selectedCsv = process.env.MCP_SELECTED_IDS ?? '';
const templatePath = process.env.MCP_TEMPLATE_PATH;
const serverListPath = process.env.MCP_SERVER_LIST_PATH;
// Set by load_selection_or_fail when an install record is reused without an
// explicit --mcp-servers. Anything but "true" (incl. unset) keeps the
// replace/prune behaviour that fresh installs and explicit refreshes rely on.
const preserveExisting = process.env.MCP_PRESERVE_EXISTING === 'true';
// The installer's platform decides the vendored Claude Code entry. Node's
// process.platform gives the same answer as detect_os (win32 under Git Bash,
// linux inside WSL). MCP_PLATFORM is a test seam so the tests can produce
// either entry on any OS; only "win32" means Windows.
const platform = process.env.MCP_PLATFORM || process.platform;
const isWindows = platform === 'win32';

function fail(msg) {
  console.error(`[mcp-merge] ${msg}`);
  process.exit(1);
}

if (!targetDir || !distIndex || !collections || !templatePath || !serverListPath) {
  fail('Missing required environment variables for MCP merge.');
}

const catalog = JSON.parse(fs.readFileSync(serverListPath, 'utf8'));
const allowedIds = new Set(catalog.servers);
const selected = selectedCsv
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

if (selected.length === 0) {
  fail('No MCP servers selected for merge.');
}

for (const id of selected) {
  if (!allowedIds.has(id)) {
    fail(`Unknown MCP server id: ${id}. Allowed: ${catalog.servers.join(', ')}`);
  }
}

const template = JSON.parse(fs.readFileSync(templatePath, 'utf8'));
const templateServers = template.mcpServers ?? {};
let existing;
try {
  existing = JSON.parse(existingJson);
} catch {
  fail('Existing mcp.json is not valid JSON.');
}

const picked = {};
for (const id of selected) {
  if (!templateServers[id]) {
    fail(`Server "${id}" is not defined in framework template mcpServers.`);
  }
  picked[id] = structuredClone(templateServers[id]);
}

// eversis-collections is framework-owned: in preserve mode an entry already in
// this host file is regenerated even when the record does not select it, so
// it never goes stale after a vendor-mode / COLLECTIONS_HOME change.
const regenerateEversis =
  Boolean(picked['eversis-collections']) ||
  (preserveExisting &&
    Object.prototype.hasOwnProperty.call(existing?.mcpServers ?? {}, 'eversis-collections'));
if (regenerateEversis) {
  const composeFile = 'docker-compose.yml';
  if (host === 'pi') {
    // Pi expands ${VAR} only in env / headers — never in command /
    // args — has no ${workspaceFolder} and never sets CLAUDE_PROJECT_DIR. Stdio
    // servers inherit the session directory, which may be a subdirectory, so a
    // bash -c locator walks up from $PWD to the nearest directory containing
    // .pi/ (the project root). Every ${...} below lives inside the bash script
    // string and is expanded by bash, not by Pi.
    const findRoot = [
      'd="$PWD";',
      'while [ "$d" != "/" ] && [ ! -d "$d/.pi" ]; do d="$(dirname "$d")"; done;',
      'if [ ! -d "$d/.pi" ]; then echo "eversis-collections: no .pi/ directory above $PWD" >&2; exit 1; fi;',
    ];
    let script;
    if (useRelative) {
      // Vendored: exec the committed wrapper (it derives the consumer root and
      // the vendored compose file from its own location).
      script = [
        ...findRoot,
        'if [ ! -f "$d/scripts/run-eversis-collections-mcp.sh" ]; then echo "eversis-collections: missing $d/scripts/run-eversis-collections-mcp.sh" >&2; exit 1; fi;',
        'exec "$d/scripts/run-eversis-collections-mcp.sh"',
      ].join(' ');
    } else {
      // Local: the framework checkout lives outside the repo. GUI-launched
      // shells may not inherit AGENT_COLLECTIONS_HOME, so the path resolved by
      // the installer is baked in as the bash default (escaped for a
      // double-quoted bash word).
      // A backslash cannot escape "}" inside a double-quoted ${VAR:-word}
      // (bash keeps the backslash), so a path containing "}", '"', "$", "`"
      // or "\" is first assigned, single-quoted, to ac_home and the default
      // becomes $ac_home. Plain paths keep the readable inline default.
      const needsIndirection = /[}"$`\\]/.test(collections);
      const bashDefault = needsIndirection ? '$ac_home' : collections;
      const homeAssign = needsIndirection
        ? [`ac_home='${collections.replace(/'/g, "'\\''")}';`]
        : [];
      script = [
        ...homeAssign,
        ...findRoot,
        `CONSUMER_PROJECT_ROOT="$d" exec docker compose -f "\${AGENT_COLLECTIONS_HOME:-${bashDefault}}/${composeFile}" run --rm -T eversis-collections`,
      ].join(' ');
    }
    picked['eversis-collections'] = {
      command: 'bash',
      args: ['-c', script],
      type: 'stdio',
    };
  } else if (host === 'claude' && useRelative) {
    // Vendored Claude: do not put ${CLAUDE_PROJECT_DIR:-.} in committed JSON —
    // config-time ${VAR} expansion leaves it empty on the VS Code extension.
    // Use bash -c with a bare $CLAUDE_PROJECT_DIR token (no braces) plus an
    // upward walk so the spawn env / cwd can still find the wrapper script.
    const locator = [
      'if [ -n "$CLAUDE_PROJECT_DIR" ] && [ -f "$CLAUDE_PROJECT_DIR/scripts/run-eversis-collections-mcp.sh" ]; then',
      'exec "$CLAUDE_PROJECT_DIR/scripts/run-eversis-collections-mcp.sh";',
      'fi;',
      'd="$PWD";',
      'for _ in 1 2 3 4 5 6 7 8; do',
      'if [ -f "$d/scripts/run-eversis-collections-mcp.sh" ] && [ -f "$d/vendor/agent-collections/docker-compose.yml" ]; then',
      'exec "$d/scripts/run-eversis-collections-mcp.sh";',
      'fi;',
      'd="$(dirname "$d")";',
      'done;',
      'exit 1',
    ].join(' ');
    if (isWindows) {
      // Windows: a bare "bash" on PATH is often the WSL relay
      // (WindowsApps\bash.exe), which runs the default WSL distro instead of
      // Git Bash, so the server never starts. The entry runs cmd, which calls
      // the committed scripts\mcp-bash.cmd shim; the shim finds Git Bash and
      // passes "-c <locator>" on unchanged, so the same locator runs on every
      // OS. cmd expands %CLAUDE_PROJECT_DIR% when it parses the line; when the
      // variable is not set it stays literal, the cd fails quietly (2>nul) and
      // the spawn cwd is used. The guard prints a clear message when the shim
      // is not in that folder; it holds only the message, never the locator,
      // and the message has no ( ) & | < > ^ that would end it early.
      // No element except the locator holds a space or a quote, so the
      // spawner never quotes them. After the spawner quotes the locator, its
      // &&, and every & | < > ^ in it, is inside the span cmd treats as
      // quoted; the ( ) of $(dirname "$d") fall outside that span, but no
      // ( ... ) block is open where the locator starts, so they cannot close
      // one. The locator holds no % or !.
      const notFound =
        'eversis-collections: scripts\\mcp-bash.cmd not found in %CD% - open the project root or run setup-agent-collections.sh --upgrade --sync again';
      picked['eversis-collections'] = {
        command: 'cmd',
        args: [
          '/c',
          'cd', '/d', '%CLAUDE_PROJECT_DIR%', '2>nul', '&',
          '(if', 'not', 'exist', 'scripts\\mcp-bash.cmd', 'echo', ...notFound.split(' '), '1>&2)', '&',
          'scripts\\mcp-bash.cmd', '-c', locator,
        ],
        type: 'stdio',
      };
      // Entry shape only — never config values.
      console.error(
        '[mcp-merge] claude: wrote the Windows entry (cmd /c scripts\\mcp-bash.cmd); macOS / Linux teammates need a local-scope eversis-collections entry',
      );
    } else {
      picked['eversis-collections'] = {
        command: 'bash',
        args: ['-c', locator],
        type: 'stdio',
      };
    }
  } else {
    let cmdPath;
    if (host === 'claude') {
      // Claude Code only expands ${VAR} / ${VAR:-default} — no ${env:X}. The
      // compose file hardcodes AGENT_COLLECTIONS_HOME=/repo inside the
      // container; CONSUMER_PROJECT_ROOT is a separate host env (below).
      // The *host-side* -f path in absolute mode still needs a value for
      // ${AGENT_COLLECTIONS_HOME} — GUI-launched hosts don't reliably inherit
      // shell profile exports, so the value already resolved by the installer
      // (`collections`) is baked in as the `${VAR:-default}` fallback.
      cmdPath = `\${AGENT_COLLECTIONS_HOME:-${collections}}/${composeFile}`;
    } else if (useRelative) {
      cmdPath = `\${workspaceFolder}/vendor/agent-collections/${composeFile}`;
    } else {
      cmdPath = `\${env:AGENT_COLLECTIONS_HOME}/${composeFile}`;
    }
    // CONSUMER_PROJECT_ROOT is interpolated by Compose on the host for the
    // /workspace bind. AGENT_COLLECTIONS_HOME stays hardcoded as /repo inside
    // the container. Cursor expands ${workspaceFolder}; Claude absolute mode
    // expands ${CLAUDE_PROJECT_DIR:-.} (no ${workspaceFolder}, no ${env:X}).
    const consumerRoot = host === 'claude' ? '${CLAUDE_PROJECT_DIR:-.}' : '${workspaceFolder}';
    picked['eversis-collections'] = {
      command: 'docker',
      args: ['compose', '-f', cmdPath, 'run', '--rm', '-T', 'eversis-collections'],
      type: 'stdio',
      env: {
        CONSUMER_PROJECT_ROOT: consumerRoot,
      },
    };
  }
}

if (host === 'claude') {
  // Claude Code MVP syntax: ${env:X} isn't recognised (only ${X} / ${X:-d}),
  // and ${workspaceFolder} is a VS Code/Cursor-only variable — rewrite any
  // template-sourced server (context7, figma, aws/gcp entries, …) that still
  // uses either form. eversis-collections above is already Claude-native and
  // passes through unchanged.
  const rewriteClaudeSyntax = (value) => {
    if (typeof value === 'string') {
      return value
        .replace(/\$\{env:([^}]+)\}/g, '${$1}')
        .replace(/\$\{workspaceFolder\}/g, '${CLAUDE_PROJECT_DIR:-.}');
    }
    if (Array.isArray(value)) {
      return value.map(rewriteClaudeSyntax);
    }
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, rewriteClaudeSyntax(v)]),
      );
    }
    return value;
  };
  for (const [id, cfg] of Object.entries(picked)) {
    if (id === 'eversis-collections') continue;
    picked[id] = rewriteClaudeSyntax(cfg);
  }
}

if (host === 'pi') {
  // Other catalog servers are copied as-is for Pi. Fail instead of writing an
  // entry whose command / args still carry a host variable Pi never expands
  // there (${workspaceFolder}, ${env:X}, CLAUDE_PROJECT_DIR, any ${...}). The
  // eversis-collections bash script is exempt only for its
  // ${AGENT_COLLECTIONS_HOME:-...} default, which bash (not Pi) expands, and
  // its single-quoted ac_home='...' framework path (literal to bash).
  const offending = [];
  for (const [id, cfg] of Object.entries(picked)) {
    const values = [];
    if (typeof cfg.command === 'string') values.push(cfg.command);
    if (Array.isArray(cfg.args)) values.push(...cfg.args.filter((a) => typeof a === 'string'));
    for (const raw of values) {
      const value =
        id === 'eversis-collections'
          ? raw
              .replace(/^ac_home='(?:[^']|'\\'')*'; /, '')
              .replace(/\$\{AGENT_COLLECTIONS_HOME:-(?:\\.|[^}])*\}/g, '')
          : raw;
      if (value.includes('${') || value.includes('CLAUDE_PROJECT_DIR')) {
        offending.push(id);
        break;
      }
    }
  }
  if (offending.length > 0) {
    fail(
      `pi: command/args still contain a host variable Pi does not expand (\${workspaceFolder}, \${env:…}, CLAUDE_PROJECT_DIR) in: ${offending.join(', ')}`,
    );
  }
}

const existingServers = existing.mcpServers ?? {};
let mergedServers;
if (preserveExisting) {
  // Preserve mode (upgrade / sync reusing the record): the record may list
  // fewer servers than this host file has (older installer, a teammate's flag
  // set, hand-added entries), so nothing already here is deleted or
  // re-templated — that would drop user env/tokens. Only eversis-collections
  // is always regenerated (its command depends on host, vendor mode and
  // COLLECTIONS_HOME); selected ids missing from this file come from the
  // template. Refresh / deselect stays the explicit --mcp-servers path.
  mergedServers = { ...existingServers };
  const keptIds = [];
  const addedIds = [];
  for (const id of Object.keys(existingServers)) {
    if (id !== 'eversis-collections') keptIds.push(id);
  }
  for (const [id, cfg] of Object.entries(picked)) {
    if (id === 'eversis-collections') {
      mergedServers[id] = cfg;
    } else if (!Object.prototype.hasOwnProperty.call(existingServers, id)) {
      mergedServers[id] = cfg;
      addedIds.push(id);
    }
  }
  // Server ids only — never config values (env may hold tokens).
  console.error(
    `[mcp-merge] ${host}: preserve mode — kept existing: ${keptIds.join(', ') || '(none)'}; ` +
      `added from template: ${addedIds.join(', ') || '(none)'}; ` +
      `regenerated: ${picked['eversis-collections'] ? 'eversis-collections' : '(none)'}`,
  );
} else {
  // Replace only selected keys; drop previous framework-managed ids that were deselected
  const frameworkManaged = new Set(catalog.servers);
  const kept = {};
  for (const [id, cfg] of Object.entries(existingServers)) {
    if (frameworkManaged.has(id) && !selected.includes(id)) {
      continue; // deselection removes unless consumer re-adds manually outside catalog
    }
    kept[id] = cfg;
  }
  mergedServers = { ...kept, ...picked };
}

// Atlassian removes the v1 endpoint on 2027-03-01. This is the one
// exception to preserve mode besides eversis-collections: an atlassian entry
// whose url is exactly the old framework default moves to v2, every other key
// (type, env, headers, …) is kept. Any other URL (self-hosted proxy, already
// v2, hand-edited) is left alone.
const ATLASSIAN_V1_URL = 'https://mcp.atlassian.com/v1/mcp';
const ATLASSIAN_V2_URL = 'https://mcp.atlassian.com/v2/mcp';
const atlassianEntry = mergedServers.atlassian;
if (
  atlassianEntry &&
  typeof atlassianEntry === 'object' &&
  !Array.isArray(atlassianEntry) &&
  atlassianEntry.url === ATLASSIAN_V1_URL
) {
  mergedServers.atlassian = { ...atlassianEntry, url: ATLASSIAN_V2_URL };
  // Host and id only — never config values (env may hold tokens).
  console.error(
    `[mcp-merge] ${host}: atlassian URL moved from v1 to v2 — authorize the Atlassian connection again`,
  );
}

const ALLOWED_TOP = new Set(['mcpServers', 'inputs']);
const cleanedTop = {};
for (const [key, value] of Object.entries(existing)) {
  if (ALLOWED_TOP.has(key)) {
    cleanedTop[key] = value;
  } else if (allowedIds.has(key)) {
    continue;
  } else {
    cleanedTop[key] = value;
  }
}

const result = {
  ...cleanedTop,
  mcpServers: mergedServers,
  inputs: cleanedTop.inputs ?? template.inputs ?? [],
};
if (host === 'claude' || host === 'pi') {
  // Claude Code's .mcp.json ignores "inputs" (a VS Code/Cursor-only key) —
  // drop it even if it survived from a pre-existing hand-edited file.
  // Pi's .pi/mcp.json has no "inputs" key either.
  delete result.inputs;
}

process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
