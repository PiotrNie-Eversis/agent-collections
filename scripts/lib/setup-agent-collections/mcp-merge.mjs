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
  if ((host === 'claude' || host === 'pi') && useRelative) {
    // Vendored Claude Code and vendored Pi: one object for both hosts, so the
    // two committed files cannot drift. .mcp.json and .pi/mcp.json are
    // committed and shared by teammates on Windows, macOS and Linux, so the
    // entry must not depend on the OS of whoever ran the installer last.
    // docker is a real executable on every OS (docker.exe on Windows), so
    // calling it directly needs no shell: no bash resolved through PATH (on
    // Windows often the WSL relay) and no cmd.
    // - The relative -f is resolved by the docker process against its cwd.
    //   Claude Code sets it to the project root; a session started in a
    //   subfolder gets a Compose "no such file" error instead of a wrong mount.
    //   Pi reads .pi/mcp.json only from the session folder (no walk-up) and
    //   spawns the server there without a shell, so its cwd is always the
    //   folder that holds .pi/ — the project root.
    // - Compose resolves the relative CONSUMER_PROJECT_ROOT against the folder
    //   of the -f file (vendor/agent-collections/), so ../.. is the project
    //   root whatever the cwd.
    // - No ${...} token: Claude Code expands ${VAR} at config time, and on the
    //   VS Code extension CLAUDE_PROJECT_DIR is empty there. Pi expands only
    //   "$" in env values and "~" in command / args; this entry has neither.
    picked['eversis-collections'] = {
      command: 'docker',
      args: [
        'compose',
        '-f',
        `vendor/agent-collections/${composeFile}`,
        'run',
        '--rm',
        '-T',
        'eversis-collections',
      ],
      type: 'stdio',
      env: {
        CONSUMER_PROJECT_ROOT: '../..',
      },
    };
  } else if (host === 'pi') {
    // Local Pi: the framework checkout lives outside the repo. Pi spawns the
    // server without a shell, in the session folder (the project root, since
    // Pi reads .pi/mcp.json only from there), and never expands ${VAR} in
    // command / args. So the framework path the installer resolved is written
    // in literally: a run-time AGENT_COLLECTIONS_HOME override does not apply;
    // after moving the framework, run the installer again.
    // - CONSUMER_PROJECT_ROOT is the absolute project root: Compose would
    //   resolve a relative value against the folder of the -f file, which here
    //   is the framework checkout, not the project.
    // - Pi expands $NAME / ${NAME} in env values and reads "$$" as a literal
    //   "$", so every "$" in the path is written as "$$". Pi runs a value that
    //   starts with "!" as a shell command; an absolute path never does.
    picked['eversis-collections'] = {
      command: 'docker',
      args: ['compose', '-f', `${collections}/${composeFile}`, 'run', '--rm', '-T', 'eversis-collections'],
      type: 'stdio',
      env: {
        CONSUMER_PROJECT_ROOT: targetDir.replace(/\$/g, '$$$$'),
      },
    };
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
  // eversis-collections entry built above is skipped: it is shell-free and its
  // only variable text is the literal framework path, which Pi never expands
  // in args (a path that happens to contain "${" is not a host variable).
  const offending = [];
  for (const [id, cfg] of Object.entries(picked)) {
    if (id === 'eversis-collections') continue;
    const values = [];
    if (typeof cfg.command === 'string') values.push(cfg.command);
    if (Array.isArray(cfg.args)) values.push(...cfg.args.filter((a) => typeof a === 'string'));
    for (const value of values) {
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
