#!/usr/bin/env bash
# mcp-merge.test.sh — unit tests for mcp-merge.sh host branching (Cursor vs
# Claude Code) and the Claude-native syntax transform in mcp-merge.mjs.
# Covers the vendored Claude Code entry (one direct docker call, identical on
# every OS) including a runtime start and Compose resolution of its paths.
# Also covers the Pi host: .pi/mcp.json bash -c locator entries and
# Pi failure isolation.
#
# Usage (from repo root):
#   bash scripts/lib/setup-agent-collections/mcp-merge.test.sh

set -euo pipefail

LIB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${LIB_DIR}/../../.." && pwd)"
WRAPPER_TEMPLATE="${REPO_ROOT}/templates/run-eversis-collections-mcp.sh"

PASS=0
FAIL=0

_pass() { echo "  ✓ $1"; PASS=$(( PASS + 1 )); }
_fail() { echo "  ✗ $1"; FAIL=$(( FAIL + 1 )); exit 1; }

# Asserts the "eversis-collections" entry in $1 is a Docker Compose stdio
# invocation: command "docker", args exactly
# [compose, -f, $2, run, --rm, -T, eversis-collections], and
# env.CONSUMER_PROJECT_ROOT === $3 (host token for the /workspace bind).
_assert_docker_entry() {
  local file="$1" expected_fpath="$2" expected_root="$3" label="$4"
  if node -e '
      const fs = require("fs");
      const [file, expectedFpath, expectedRoot] = process.argv.slice(1);
      const j = JSON.parse(fs.readFileSync(file, "utf8"));
      const e = j.mcpServers["eversis-collections"];
      if (!e) process.exit(1);
      if (e.command !== "docker") process.exit(1);
      const expectedArgs = ["compose", "-f", expectedFpath, "run", "--rm", "-T", "eversis-collections"];
      if (JSON.stringify(e.args) !== JSON.stringify(expectedArgs)) process.exit(1);
      if (e.type !== "stdio") process.exit(1);
      if (!e.env || e.env.CONSUMER_PROJECT_ROOT !== expectedRoot) process.exit(1);
    ' "$file" "$expected_fpath" "$expected_root"; then
    _pass "$label"
  else
    _fail "$label"
  fi
}

# Asserts the vendored Claude Code entry in $1 is exactly the one shared by
# every OS: a direct docker call with the project-relative -f and
# CONSUMER_PROJECT_ROOT "../.." in env, no other keys, keys in the order the
# installer writes them, and no ${...} token anywhere (Claude Code expands
# those at config time).
_assert_claude_vendored_entry() {
  local file="$1" label="$2"
  if node -e '
      const fs = require("fs");
      const e = JSON.parse(fs.readFileSync(process.argv[1], "utf8")).mcpServers["eversis-collections"];
      const expected = {
        command: "docker",
        args: ["compose", "-f", "vendor/agent-collections/docker-compose.yml", "run", "--rm", "-T", "eversis-collections"],
        type: "stdio",
        env: { CONSUMER_PROJECT_ROOT: "../.." },
      };
      if (!e) process.exit(2);
      if (JSON.stringify(e) !== JSON.stringify(expected)) process.exit(3);
      if (JSON.stringify(e).includes("${")) process.exit(4);
    ' "$file"; then
    _pass "$label"
  else
    _fail "$label (shape check exit $?)"
  fi
}

_assert_wrapper_script_copied() {
  local target="$1" label="$2"
  local copied="${target}/scripts/run-eversis-collections-mcp.sh"
  if [[ -f "$copied" ]] && cmp -s "$WRAPPER_TEMPLATE" "$copied"; then
    _pass "$label"
  else
    _fail "$label"
  fi
}

# Asserts that the path $1 does not exist (a helper file the installer must
# not write).
_assert_absent() {
  local path="$1" label="$2"
  if [[ ! -e "$path" ]]; then
    _pass "$label"
  else
    _fail "$label"
  fi
}

# Minimal env for sourcing mcp-merge.sh — COLLECTIONS_HOME points at this
# repo so templates/mcp.json and mcp-server-list.json resolve without a
# built MCP server (the Docker image is never checked by the merge).
COLLECTIONS_HOME="$REPO_ROOT"
TARGET_DIR="$(mktemp -d)"
trap 'rm -rf "$TARGET_DIR"' EXIT

# shellcheck source=common.sh
source "${LIB_DIR}/common.sh"
# shellcheck source=mcp-merge.sh
source "${LIB_DIR}/mcp-merge.sh"
# shellcheck source=mcp-user-overlap.sh
source "${LIB_DIR}/mcp-user-overlap.sh"
# Pi failure isolation (mark_pi_stage_failed) lives with the Pi stage.
FAILED_STEPS=()
record_fail() { FAILED_STEPS+=("$1"); }
# shellcheck source=link-framework.sh
source "${LIB_DIR}/link-framework.sh"

echo "mcp-merge.sh unit tests"
echo ""

# Case 1: SELECTED_AGENTS unset — defaults to cursor-only (no regression for
# callers that never set SELECTED_AGENTS). Cursor + absolute mode.
unset SELECTED_AGENTS MCP_SELECTED_IDS VENDOR_MODE 2>/dev/null || true
merge_mcp_json
if [[ -f "${TARGET_DIR}/.cursor/mcp.json" ]] && [[ ! -f "${TARGET_DIR}/.mcp.json" ]]; then
  _pass "default (no SELECTED_AGENTS) writes only .cursor/mcp.json"
else
  _fail "default (no SELECTED_AGENTS) writes only .cursor/mcp.json"
fi
_assert_docker_entry "${TARGET_DIR}/.cursor/mcp.json" '${env:AGENT_COLLECTIONS_HOME}/docker-compose.yml' \
  '${workspaceFolder}' \
  "cursor (absolute) eversis-collections entry is docker compose -f \${env:AGENT_COLLECTIONS_HOME}/docker-compose.yml with env.CONSUMER_PROJECT_ROOT=\${workspaceFolder}"
if [[ ! -f "${TARGET_DIR}/scripts/run-eversis-collections-mcp.sh" ]]; then
  _pass "cursor absolute mode does not copy the wrapper script"
else
  _fail "cursor absolute mode does not copy the wrapper script"
fi

# Case 1b: cursor + vendored (copy) — relative -f path, same consumer-root token.
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/scripts"
unset SELECTED_AGENTS MCP_SELECTED_IDS
VENDOR_MODE="copy"
merge_mcp_json
_assert_docker_entry "${TARGET_DIR}/.cursor/mcp.json" '${workspaceFolder}/vendor/agent-collections/docker-compose.yml' \
  '${workspaceFolder}' \
  "cursor+copy vendor mode eversis-collections entry uses relative -f and env.CONSUMER_PROJECT_ROOT=\${workspaceFolder}"
if [[ ! -f "${TARGET_DIR}/scripts/run-eversis-collections-mcp.sh" ]]; then
  _pass "cursor+copy does not copy the wrapper script"
else
  _fail "cursor+copy does not copy the wrapper script"
fi

# Case 2: claude only, absolute (non-relative) mode — Claude-native syntax.
# AGENT_COLLECTIONS_HOME uses \${VAR:-default} in the -f path; CONSUMER_PROJECT_ROOT
# is a separate env block with \${CLAUDE_PROJECT_DIR:-.}.
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/scripts"
SELECTED_AGENTS="claude"
VENDOR_MODE=""
merge_mcp_json
if [[ -f "${TARGET_DIR}/.mcp.json" ]] && [[ ! -f "${TARGET_DIR}/.cursor/mcp.json" ]]; then
  _pass "claude-only writes only .mcp.json"
else
  _fail "claude-only writes only .mcp.json"
fi
if ! grep -qF '${env:' "${TARGET_DIR}/.mcp.json" && ! grep -qF 'workspaceFolder' "${TARGET_DIR}/.mcp.json"; then
  _pass "claude .mcp.json has no \${env:...} or \${workspaceFolder} syntax"
else
  _fail "claude .mcp.json has no \${env:...} or \${workspaceFolder} syntax"
fi
_assert_docker_entry "${TARGET_DIR}/.mcp.json" "\${AGENT_COLLECTIONS_HOME:-${REPO_ROOT}}/docker-compose.yml" \
  '${CLAUDE_PROJECT_DIR:-.}' \
  "claude (absolute) eversis-collections entry is docker compose -f \${AGENT_COLLECTIONS_HOME:-<resolved>}/docker-compose.yml with env.CONSUMER_PROJECT_ROOT=\${CLAUDE_PROJECT_DIR:-.}"
if [[ ! -f "${TARGET_DIR}/scripts/run-eversis-collections-mcp.sh" ]]; then
  _pass "claude absolute mode does not copy the wrapper script"
else
  _fail "claude absolute mode does not copy the wrapper script"
fi
if ! grep -qF '"inputs"' "${TARGET_DIR}/.mcp.json"; then
  _pass "claude .mcp.json omits the inputs key"
else
  _fail "claude .mcp.json omits the inputs key"
fi
if node -e "JSON.parse(require('fs').readFileSync('${TARGET_DIR}/.mcp.json','utf8'))" 2>/dev/null; then
  _pass "claude .mcp.json is valid JSON"
else
  _fail "claude .mcp.json is valid JSON"
fi

# Case 3: claude + vendored (copy) — the direct docker entry; no helper file
# is written for Claude Code.
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/scripts"
# Leave an unrelated file in scripts/ to prove merge does not wipe the dir.
mkdir -p "${TARGET_DIR}/scripts"
echo keep > "${TARGET_DIR}/scripts/unrelated.sh"
VENDOR_MODE="copy"
merge_mcp_json
_assert_claude_vendored_entry "${TARGET_DIR}/.mcp.json" \
  "claude+copy: eversis-collections is docker compose -f vendor/agent-collections/docker-compose.yml with env.CONSUMER_PROJECT_ROOT=../.."
_assert_absent "${TARGET_DIR}/scripts/run-eversis-collections-mcp.sh" \
  "claude+copy does not write scripts/run-eversis-collections-mcp.sh"
_assert_absent "${TARGET_DIR}/scripts/mcp-bash.cmd" \
  "claude+copy does not write scripts/mcp-bash.cmd"
if [[ "$(cat "${TARGET_DIR}/scripts/unrelated.sh")" == "keep" ]]; then
  _pass "claude+copy leaves other files in scripts/ untouched"
else
  _fail "claude+copy leaves other files in scripts/ untouched"
fi

# Case 3a: helper files a consumer already committed for an older entry stay
# byte-identical: the installer neither deletes nor overwrites them.
rm -rf "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/scripts"
mkdir -p "${TARGET_DIR}/scripts"
printf 'old wrapper\n' > "${TARGET_DIR}/scripts/run-eversis-collections-mcp.sh"
printf '@echo off\r\nrem old shim\r\n' > "${TARGET_DIR}/scripts/mcp-bash.cmd"
_helpers_before="$(mktemp -d)"
cp "${TARGET_DIR}/scripts/run-eversis-collections-mcp.sh" "${TARGET_DIR}/scripts/mcp-bash.cmd" "$_helpers_before/"
merge_mcp_json
_assert_claude_vendored_entry "${TARGET_DIR}/.mcp.json" \
  "claude+copy with old helper files on disk still writes the direct docker entry"
if cmp -s "${_helpers_before}/run-eversis-collections-mcp.sh" "${TARGET_DIR}/scripts/run-eversis-collections-mcp.sh" \
  && cmp -s "${_helpers_before}/mcp-bash.cmd" "${TARGET_DIR}/scripts/mcp-bash.cmd"; then
  _pass "claude+copy leaves an existing scripts/run-eversis-collections-mcp.sh and scripts/mcp-bash.cmd byte-identical"
else
  _fail "claude+copy leaves an existing scripts/run-eversis-collections-mcp.sh and scripts/mcp-bash.cmd byte-identical"
fi
rm -rf "$_helpers_before"
unset _helpers_before

# Case 3b: claude + vendored (submodule) — same entry, same files.
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/scripts"
VENDOR_MODE="submodule"
merge_mcp_json
_assert_claude_vendored_entry "${TARGET_DIR}/.mcp.json" \
  "claude+submodule: eversis-collections is the same direct docker entry"
_assert_absent "${TARGET_DIR}/scripts/run-eversis-collections-mcp.sh" \
  "claude+submodule does not write scripts/run-eversis-collections-mcp.sh"
_assert_absent "${TARGET_DIR}/scripts/mcp-bash.cmd" \
  "claude+submodule does not write scripts/mcp-bash.cmd"

# Case 3c: the same entry for every installer platform. The code reads no
# platform; MCP_PLATFORM is exported here only to prove that a value left in
# the environment changes nothing.
_platform_runs="$(mktemp -d)"
for _platform in win32 linux unset; do
  rm -rf "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/scripts"
  if [[ "$_platform" == "unset" ]]; then
    unset MCP_PLATFORM
  else
    export MCP_PLATFORM="$_platform"
  fi
  _platform_log="$(merge_mcp_json 2>&1 >/dev/null)"
  unset MCP_PLATFORM
  cp "${TARGET_DIR}/.mcp.json" "${_platform_runs}/${_platform}.mcp.json"
  printf '%s\n' "$_platform_log" > "${_platform_runs}/${_platform}.log"
done
if cmp -s "${_platform_runs}/win32.mcp.json" "${_platform_runs}/linux.mcp.json" \
  && cmp -s "${_platform_runs}/linux.mcp.json" "${_platform_runs}/unset.mcp.json"; then
  _pass "platform independence: .mcp.json is byte-identical with MCP_PLATFORM=win32, MCP_PLATFORM=linux and unset"
else
  _fail "platform independence: .mcp.json is byte-identical with MCP_PLATFORM=win32, MCP_PLATFORM=linux and unset"
fi
_assert_claude_vendored_entry "${_platform_runs}/win32.mcp.json" \
  "platform independence: the run with MCP_PLATFORM=win32 writes the direct docker entry"
if ! grep -q 'process\.platform\|MCP_PLATFORM' "${LIB_DIR}/mcp-merge.mjs" "${LIB_DIR}/mcp-merge.sh"; then
  _pass "platform independence: mcp-merge.mjs and mcp-merge.sh read no process.platform or MCP_PLATFORM"
else
  _fail "platform independence: mcp-merge.mjs and mcp-merge.sh read no process.platform or MCP_PLATFORM"
fi
if ! cat "${_platform_runs}"/*.log | grep -q 'Windows entry\|local-scope'; then
  _pass "vendored Claude merge prints no Windows-entry or local-scope note on stderr"
else
  cat "${_platform_runs}"/*.log
  _fail "vendored Claude merge prints no Windows-entry or local-scope note on stderr"
fi
rm -rf "$_platform_runs"
unset _platform_runs _platform _platform_log

# Case 4: both agents selected together — independent, non-interfering outputs.
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/scripts"
SELECTED_AGENTS="cursor,claude"
VENDOR_MODE=""
merge_mcp_json
if [[ -f "${TARGET_DIR}/.cursor/mcp.json" ]] && [[ -f "${TARGET_DIR}/.mcp.json" ]]; then
  _pass "cursor,claude writes both .cursor/mcp.json and .mcp.json"
else
  _fail "cursor,claude writes both .cursor/mcp.json and .mcp.json"
fi
_assert_docker_entry "${TARGET_DIR}/.cursor/mcp.json" '${env:AGENT_COLLECTIONS_HOME}/docker-compose.yml' \
  '${workspaceFolder}' \
  "cursor mcp.json keeps \${env:...} syntax unchanged (no regression)"
_assert_docker_entry "${TARGET_DIR}/.mcp.json" "\${AGENT_COLLECTIONS_HOME:-${REPO_ROOT}}/docker-compose.yml" \
  '${CLAUDE_PROJECT_DIR:-.}' \
  "claude mcp.json (paired with cursor) still resolves the absolute-mode docker entry correctly"

# Case 4b: cursor,claude + vendored copy — Cursor keeps its own docker entry;
# Claude gets the direct docker entry.
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/scripts"
SELECTED_AGENTS="cursor,claude"
VENDOR_MODE="copy"
merge_mcp_json
_assert_docker_entry "${TARGET_DIR}/.cursor/mcp.json" '${workspaceFolder}/vendor/agent-collections/docker-compose.yml' \
  '${workspaceFolder}' \
  "cursor,claude+copy keeps Cursor on docker + \${workspaceFolder}"
_assert_claude_vendored_entry "${TARGET_DIR}/.mcp.json" \
  "cursor,claude+copy puts Claude on the direct docker entry"
_assert_absent "${TARGET_DIR}/scripts/run-eversis-collections-mcp.sh" \
  "cursor,claude+copy writes no wrapper script"

# Case 4c: submodule pin without the wrapper template (COLLECTIONS_HOME is
# only the pin). Claude needs no template, so the merge must not fail.
_pinned="$(mktemp -d)"
mkdir -p "${_pinned}/templates"
cp "${REPO_ROOT}/templates/mcp.json" "${_pinned}/templates/mcp.json"
_saved_home="$COLLECTIONS_HOME"
COLLECTIONS_HOME="$_pinned"
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/scripts"
SELECTED_AGENTS="claude"
VENDOR_MODE="submodule"
unset MCP_SELECTED_IDS
if ( merge_mcp_json ) >/dev/null 2>&1; then
  _assert_claude_vendored_entry "${TARGET_DIR}/.mcp.json" \
    "claude+submodule with a stale pin (no templates in the pin) still writes the direct docker entry"
else
  _fail "claude+submodule with a stale pin (no templates in the pin) does not fail the merge"
fi
COLLECTIONS_HOME="$_saved_home"
rm -rf "$_pinned"
unset _pinned _saved_home

# Case 5: AWS API pins MCP Python SDK < 2; AWS docs requires SDK 2 (do not pin).
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json"
unset SELECTED_AGENTS VENDOR_MODE
MCP_SELECTED_IDS="eversis-collections,awslabs.aws-api-mcp-server,awslabs.aws-documentation-mcp-server"
merge_mcp_json
if node -e '
    const fs = require("fs");
    const j = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const api = j.mcpServers["awslabs.aws-api-mcp-server"] && j.mcpServers["awslabs.aws-api-mcp-server"].args;
    const docs = j.mcpServers["awslabs.aws-documentation-mcp-server"] && j.mcpServers["awslabs.aws-documentation-mcp-server"].args;
    const apiExpected = ["--with", "mcp<2", "awslabs.aws-api-mcp-server@latest"];
    const docsExpected = ["awslabs.aws-documentation-mcp-server@latest"];
    if (JSON.stringify(api) !== JSON.stringify(apiExpected)) process.exit(1);
    if (JSON.stringify(docs) !== JSON.stringify(docsExpected)) process.exit(1);
  ' "${TARGET_DIR}/.cursor/mcp.json"; then
  _pass "AWS API uvx pins mcp<2; AWS docs server stays unpinned"
else
  _fail "AWS API uvx pins mcp<2; AWS docs server stays unpinned"
fi

# Case 6: preserve mode — upgrade/sync reusing the record without
# --mcp-servers. Existing entries are kept byte-equal (custom env included),
# eversis-collections is regenerated, missing selected ids come from the
# template, nothing is deleted.
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/scripts"
mkdir -p "${TARGET_DIR}/.cursor"
cat > "${TARGET_DIR}/.cursor/mcp.json" <<'EOF'
{
  "mcpServers": {
    "atlassian": { "url": "https://mcp.atlassian.com/v2/mcp", "type": "http", "env": { "TOKEN": "${env:MY_ATLASSIAN_TOKEN}" } },
    "eversis-collections": { "command": "stale", "args": [] },
    "my-private-server": { "command": "node", "args": ["./tools/mcp.js"] }
  },
  "inputs": [{ "id": "keep-me" }]
}
EOF
_preserve_before="$(cat "${TARGET_DIR}/.cursor/mcp.json")"
SELECTED_AGENTS="cursor"
VENDOR_MODE=""
MCP_SELECTED_IDS="eversis-collections,context7"
MCP_PRESERVE_EXISTING="true"
merge_mcp_json 2>/dev/null
if node -e '
    const fs = require("fs");
    const before = JSON.parse(process.argv[1]).mcpServers;
    const after = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).mcpServers;
    if (JSON.stringify(after.atlassian) !== JSON.stringify(before.atlassian)) process.exit(1);
  ' "$_preserve_before" "${TARGET_DIR}/.cursor/mcp.json"; then
  _pass "preserve: unselected catalog id (atlassian, custom env) kept byte-equal"
else
  _fail "preserve: unselected catalog id (atlassian, custom env) kept byte-equal"
fi
_assert_docker_entry "${TARGET_DIR}/.cursor/mcp.json" '${env:AGENT_COLLECTIONS_HOME}/docker-compose.yml' \
  '${workspaceFolder}' \
  "preserve: eversis-collections is still regenerated"
if node -e '
    const fs = require("fs");
    const j = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const t = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).mcpServers;
    if (JSON.stringify(j.mcpServers.context7) !== JSON.stringify(t.context7)) process.exit(1);
  ' "${TARGET_DIR}/.cursor/mcp.json" "${REPO_ROOT}/templates/mcp.json"; then
  _pass "preserve: selected id missing from the file (context7) added from template"
else
  _fail "preserve: selected id missing from the file (context7) added from template"
fi
if node -e '
    const fs = require("fs");
    const j = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    if (!j.mcpServers["my-private-server"]) process.exit(1);
    if (JSON.stringify(j.inputs) !== JSON.stringify([{ id: "keep-me" }])) process.exit(1);
  ' "${TARGET_DIR}/.cursor/mcp.json"; then
  _pass "preserve: custom non-catalog server and existing inputs kept"
else
  _fail "preserve: custom non-catalog server and existing inputs kept"
fi

# Case 6b: a recorded (selected) id already in the file is not re-templated.
cat > "${TARGET_DIR}/.cursor/mcp.json" <<'EOF'
{ "mcpServers": { "context7": { "command": "npx", "args": ["-y", "@upstash/context7-mcp@1.0.0"], "env": { "CONTEXT7_API_KEY": "secret" } } } }
EOF
_preserve_before="$(cat "${TARGET_DIR}/.cursor/mcp.json")"
MCP_SELECTED_IDS="eversis-collections,context7"
MCP_PRESERVE_EXISTING="true"
merge_mcp_json 2>/dev/null
if node -e '
    const fs = require("fs");
    const before = JSON.parse(process.argv[1]).mcpServers;
    const after = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).mcpServers;
    if (JSON.stringify(after.context7) !== JSON.stringify(before.context7)) process.exit(1);
  ' "$_preserve_before" "${TARGET_DIR}/.cursor/mcp.json"; then
  _pass "preserve: selected id already in the file keeps its customised config"
else
  _fail "preserve: selected id already in the file keeps its customised config"
fi

# Case 6c: regression guard — preserve false still prunes deselected catalog ids.
cat > "${TARGET_DIR}/.cursor/mcp.json" <<'EOF'
{ "mcpServers": { "atlassian": { "url": "https://mcp.atlassian.com/v2/mcp", "type": "http" }, "my-private-server": { "command": "node" } } }
EOF
MCP_SELECTED_IDS="eversis-collections"
MCP_PRESERVE_EXISTING="false"
merge_mcp_json
if node -e '
    const fs = require("fs");
    const j = JSON.parse(fs.readFileSync(process.argv[1], "utf8")).mcpServers;
    if (j.atlassian) process.exit(1);
    if (!j["my-private-server"] || !j["eversis-collections"]) process.exit(1);
  ' "${TARGET_DIR}/.cursor/mcp.json"; then
  _pass "preserve=false: deselected catalog id removed, custom server kept"
else
  _fail "preserve=false: deselected catalog id removed, custom server kept"
fi

# Case 6d: claude host preserve — existing entries are not touched by the
# Claude syntax rewrite; only template-sourced additions are rewritten.
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/scripts"
cat > "${TARGET_DIR}/.mcp.json" <<'EOF'
{ "mcpServers": { "figma": { "url": "https://mcp.figma.com/mcp", "type": "http", "headers": { "X-Root": "${workspaceFolder}", "X-Key": "${env:FIGMA_KEY}" } } } }
EOF
_preserve_before="$(cat "${TARGET_DIR}/.mcp.json")"
SELECTED_AGENTS="claude"
MCP_SELECTED_IDS="eversis-collections,context7"
MCP_PRESERVE_EXISTING="true"
merge_mcp_json 2>/dev/null
if node -e '
    const fs = require("fs");
    const before = JSON.parse(process.argv[1]).mcpServers;
    const after = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
    if (JSON.stringify(after.mcpServers.figma) !== JSON.stringify(before.figma)) process.exit(1);
    if (!after.mcpServers.context7 || !after.mcpServers["eversis-collections"]) process.exit(1);
    if (after.inputs !== undefined) process.exit(1);
  ' "$_preserve_before" "${TARGET_DIR}/.mcp.json"; then
  _pass "claude preserve: existing entry not re-written by the Claude syntax rewrite"
else
  _fail "claude preserve: existing entry not re-written by the Claude syntax rewrite"
fi
_assert_docker_entry "${TARGET_DIR}/.mcp.json" "\${AGENT_COLLECTIONS_HOME:-${REPO_ROOT}}/docker-compose.yml" \
  '${CLAUDE_PROJECT_DIR:-.}' \
  "claude preserve: eversis-collections regenerated with Claude-native syntax"

# Case 6e (review S2): preserve mode regenerates an existing eversis-collections
# entry even when the record does not select it (framework-owned, may be stale
# after a vendor-mode change), and names it in the preserve log line.
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/scripts"
mkdir -p "${TARGET_DIR}/.cursor"
cat > "${TARGET_DIR}/.cursor/mcp.json" <<'EOF'
{ "mcpServers": { "eversis-collections": { "command": "docker", "args": ["compose", "-f", "${workspaceFolder}/vendor/agent-collections/docker-compose.yml"] }, "context7": { "command": "npx" } } }
EOF
SELECTED_AGENTS="cursor"
VENDOR_MODE=""
MCP_SELECTED_IDS="context7"
MCP_PRESERVE_EXISTING="true"
_preserve_log="$(merge_mcp_json 2>&1 >/dev/null)"
_assert_docker_entry "${TARGET_DIR}/.cursor/mcp.json" '${env:AGENT_COLLECTIONS_HOME}/docker-compose.yml' \
  '${workspaceFolder}' \
  "preserve: unselected existing eversis-collections is regenerated for the current vendor mode"
if echo "$_preserve_log" | grep -qF 'regenerated: eversis-collections'; then
  _pass "preserve: log line names the regenerated eversis-collections entry"
else
  _fail "preserve: log line names the regenerated eversis-collections entry"
fi

# Case 6f: preserve mode does not add eversis-collections when it is neither
# selected nor already in the file.
cat > "${TARGET_DIR}/.cursor/mcp.json" <<'EOF'
{ "mcpServers": { "context7": { "command": "npx" } } }
EOF
MCP_SELECTED_IDS="context7"
MCP_PRESERVE_EXISTING="true"
merge_mcp_json 2>/dev/null
if node -e '
    const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).mcpServers;
    if (j["eversis-collections"]) process.exit(1);
  ' "${TARGET_DIR}/.cursor/mcp.json"; then
  _pass "preserve: eversis-collections not added when unselected and absent"
else
  _fail "preserve: eversis-collections not added when unselected and absent"
fi

# Case 6g: Atlassian removes the v1 endpoint on 2027-03-01. Preserve
# mode moves an atlassian entry whose url is exactly the v1 URL to v2 on every
# host and keeps all other keys; any other URL is left byte-equal.
_atlassian_v2='https://mcp.atlassian.com/v2/mcp'
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/.pi" "${TARGET_DIR}/scripts"
mkdir -p "${TARGET_DIR}/.cursor"
cat > "${TARGET_DIR}/.cursor/mcp.json" <<'EOF'
{ "mcpServers": { "atlassian": { "url": "https://mcp.atlassian.com/v1/mcp", "type": "http", "env": { "TOKEN": "${env:MY_ATLASSIAN_TOKEN}" } } } }
EOF
_preserve_before="$(cat "${TARGET_DIR}/.cursor/mcp.json")"
SELECTED_AGENTS="cursor"
VENDOR_MODE=""
MCP_SELECTED_IDS="context7"
MCP_PRESERVE_EXISTING="true"
_preserve_log="$(merge_mcp_json 2>&1 >/dev/null)"
if node -e '
    const fs = require("fs");
    const [beforeJson, file, v2] = process.argv.slice(1);
    const before = JSON.parse(beforeJson).mcpServers.atlassian;
    const after = JSON.parse(fs.readFileSync(file, "utf8")).mcpServers.atlassian;
    if (!after || after.url !== v2) process.exit(1);
    if (after.type !== before.type) process.exit(1);
    if (JSON.stringify(after.env) !== JSON.stringify(before.env)) process.exit(1);
    if (JSON.stringify({ ...after, url: before.url }) !== JSON.stringify(before)) process.exit(1);
  ' "$_preserve_before" "${TARGET_DIR}/.cursor/mcp.json" "$_atlassian_v2" \
  && echo "$_preserve_log" | grep -qF '[mcp-merge] cursor: atlassian URL moved from v1 to v2 — authorize the Atlassian connection again' \
  && ! echo "$_preserve_log" | grep -qF 'MY_ATLASSIAN_TOKEN'; then
  _pass "preserve: exact v1 atlassian url moved to v2, type/env kept, stderr notice without config values"
else
  _fail "preserve: exact v1 atlassian url moved to v2, type/env kept, stderr notice without config values"
fi

cat > "${TARGET_DIR}/.cursor/mcp.json" <<'EOF'
{ "mcpServers": { "atlassian": { "url": "https://atlassian-proxy.example.com/mcp", "type": "http", "env": { "TOKEN": "${env:MY_ATLASSIAN_TOKEN}" } } } }
EOF
_preserve_before="$(cat "${TARGET_DIR}/.cursor/mcp.json")"
_preserve_log="$(merge_mcp_json 2>&1 >/dev/null)"
if node -e '
    const fs = require("fs");
    const before = JSON.parse(process.argv[1]).mcpServers;
    const after = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).mcpServers;
    if (JSON.stringify(after.atlassian) !== JSON.stringify(before.atlassian)) process.exit(1);
  ' "$_preserve_before" "${TARGET_DIR}/.cursor/mcp.json" \
  && ! echo "$_preserve_log" | grep -qF 'atlassian URL moved'; then
  _pass "preserve: custom atlassian url (proxy) kept byte-equal, no v1→v2 notice"
else
  _fail "preserve: custom atlassian url (proxy) kept byte-equal, no v1→v2 notice"
fi

rm -rf "${TARGET_DIR}/.cursor"
cat > "${TARGET_DIR}/.mcp.json" <<'EOF'
{ "mcpServers": { "atlassian": { "url": "https://mcp.atlassian.com/v1/mcp", "type": "http", "headers": { "X-Custom": "keep" } } } }
EOF
SELECTED_AGENTS="claude"
_preserve_log="$(merge_mcp_json 2>&1 >/dev/null)"
if node -e '
    const a = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).mcpServers.atlassian;
    if (!a || a.url !== process.argv[2] || a.type !== "http") process.exit(1);
    if (JSON.stringify(a.headers) !== JSON.stringify({ "X-Custom": "keep" })) process.exit(1);
  ' "${TARGET_DIR}/.mcp.json" "$_atlassian_v2" \
  && echo "$_preserve_log" | grep -qF '[mcp-merge] claude: atlassian URL moved from v1 to v2'; then
  _pass "claude preserve: exact v1 atlassian url in .mcp.json moved to v2, headers kept, stderr notice"
else
  _fail "claude preserve: exact v1 atlassian url in .mcp.json moved to v2, headers kept, stderr notice"
fi

rm -f "${TARGET_DIR}/.mcp.json"
mkdir -p "${TARGET_DIR}/.pi"
cat > "${TARGET_DIR}/.pi/mcp.json" <<'EOF'
{ "mcpServers": { "atlassian": { "url": "https://mcp.atlassian.com/v1/mcp", "type": "http", "headers": { "X-Custom": "keep" } } } }
EOF
SELECTED_AGENTS="pi"
PI_STAGE_FAILED="false"
_preserve_log="$(merge_mcp_json 2>&1 >/dev/null)"
if [[ "$PI_STAGE_FAILED" == "false" ]] && node -e '
    const a = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).mcpServers.atlassian;
    if (!a || a.url !== process.argv[2] || a.type !== "http") process.exit(1);
    if (JSON.stringify(a.headers) !== JSON.stringify({ "X-Custom": "keep" })) process.exit(1);
  ' "${TARGET_DIR}/.pi/mcp.json" "$_atlassian_v2" \
  && echo "$_preserve_log" | grep -qF '[mcp-merge] pi: atlassian URL moved from v1 to v2'; then
  _pass "pi preserve: exact v1 atlassian url in .pi/mcp.json moved to v2, headers kept, stderr notice"
else
  _fail "pi preserve: exact v1 atlassian url in .pi/mcp.json moved to v2, headers kept, stderr notice"
fi

# Replace mode (preserve=false) with an old framework template whose atlassian
# url is still v1: the written entry must carry the v2 url. COLLECTIONS_HOME
# points at a temp tree holding only the modified template (as in Case 4b).
rm -rf "${TARGET_DIR}/.pi" "${TARGET_DIR}/.cursor"
_old_home="$(mktemp -d)"
mkdir -p "${_old_home}/templates"
node -e '
    const fs = require("fs");
    const [src, dst] = process.argv.slice(1);
    const t = JSON.parse(fs.readFileSync(src, "utf8"));
    if (!t.mcpServers || !t.mcpServers.atlassian) process.exit(1);
    t.mcpServers.atlassian.url = "https://mcp.atlassian.com/v1/mcp";
    fs.writeFileSync(dst, JSON.stringify(t, null, 2) + "\n");
  ' "${REPO_ROOT}/templates/mcp.json" "${_old_home}/templates/mcp.json"
_saved_home="$COLLECTIONS_HOME"
_saved_ids="$MCP_SELECTED_IDS"
COLLECTIONS_HOME="$_old_home"
SELECTED_AGENTS="cursor"
MCP_SELECTED_IDS="eversis-collections,atlassian"
MCP_PRESERVE_EXISTING="false"
merge_mcp_json 2>/dev/null
if node -e '
    const a = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).mcpServers.atlassian;
    if (!a || a.url !== process.argv[2]) process.exit(1);
  ' "${TARGET_DIR}/.cursor/mcp.json" "$_atlassian_v2"; then
  _pass "replace: old template with v1 atlassian url writes the v2 url"
else
  _fail "replace: old template with v1 atlassian url writes the v2 url"
fi
COLLECTIONS_HOME="$_saved_home"
MCP_SELECTED_IDS="$_saved_ids"
MCP_PRESERVE_EXISTING="true"
rm -rf "$_old_home"
unset _old_home _saved_home _saved_ids
rm -rf "${TARGET_DIR}/.pi" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/.cursor" "${TARGET_DIR}/scripts"
PI_STAGE_FAILED="false"
PI_STAGE_FAILURE_REASON=""
SELECTED_AGENTS="cursor"
unset _atlassian_v2
unset MCP_PRESERVE_EXISTING _preserve_before _preserve_log

# --- Vendored Claude Code: upgrade, other hosts, runtime ----------------------
# The vendored Claude entry is the same on every OS, so these cases need no
# platform toggle.

# Case V1: preserve mode (upgrade) — an older bash -c locator entry and an
# older Windows cmd entry are each regenerated to the direct docker entry;
# other entries are kept and the selected id is added.
_old_entries="$(mktemp -d)"
cat > "${_old_entries}/bash.mcp.json" <<'JSON'
{
  "mcpServers": {
    "eversis-collections": {
      "command": "bash",
      "args": ["-c", "d=\"$PWD\"; for _ in 1 2 3 4 5 6 7 8; do if [ -f \"$d/scripts/run-eversis-collections-mcp.sh\" ]; then exec \"$d/scripts/run-eversis-collections-mcp.sh\"; fi; d=\"$(dirname \"$d\")\"; done; exit 1"],
      "type": "stdio"
    },
    "my-private-server": { "command": "node", "args": ["./tools/mcp.js"] }
  }
}
JSON
cat > "${_old_entries}/cmd.mcp.json" <<'JSON'
{
  "mcpServers": {
    "eversis-collections": {
      "command": "cmd",
      "args": ["/c", "cd", "/d", "%CLAUDE_PROJECT_DIR%", "2>nul", "&", "scripts\\mcp-bash.cmd", "-c", "exit 1"],
      "type": "stdio"
    },
    "my-private-server": { "command": "node", "args": ["./tools/mcp.js"] }
  }
}
JSON
SELECTED_AGENTS="claude"
VENDOR_MODE="copy"
MCP_SELECTED_IDS="context7"
MCP_PRESERVE_EXISTING="true"
for _old in bash cmd; do
  rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/scripts"
  cp "${_old_entries}/${_old}.mcp.json" "${TARGET_DIR}/.mcp.json"
  merge_mcp_json 2>/dev/null
  _assert_claude_vendored_entry "${TARGET_DIR}/.mcp.json" \
    "preserve: an older ${_old} entry is regenerated to the direct docker entry"
  if node -e '
      const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).mcpServers;
      if (JSON.stringify(j["my-private-server"]) !== JSON.stringify({ command: "node", args: ["./tools/mcp.js"] })) process.exit(1);
      if (!j.context7) process.exit(1);
    ' "${TARGET_DIR}/.mcp.json"; then
    _pass "preserve from an older ${_old} entry: my-private-server kept, selected id added"
  else
    _fail "preserve from an older ${_old} entry: my-private-server kept, selected id added"
  fi
done
rm -rf "$_old_entries"
unset _old_entries _old MCP_SELECTED_IDS MCP_PRESERVE_EXISTING

# Case V2: pi + claude + copy — the Pi entry keeps its bash -c locator and
# the wrapper is copied because Pi execs it; Claude gets the direct entry.
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/.pi" "${TARGET_DIR}/scripts"
SELECTED_AGENTS="claude,pi"
VENDOR_MODE="copy"
PI_STAGE_FAILED="false"
merge_mcp_json
_assert_claude_vendored_entry "${TARGET_DIR}/.mcp.json" \
  "claude,pi+copy: Claude gets the direct docker entry"
if [[ "$PI_STAGE_FAILED" == "false" ]] && node -e '
    const e = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).mcpServers["eversis-collections"];
    if (!e || e.command !== "bash" || e.args[0] !== "-c") process.exit(1);
    if (!e.args[1].includes("exec \"$d/scripts/run-eversis-collections-mcp.sh\"")) process.exit(1);
  ' "${TARGET_DIR}/.pi/mcp.json"; then
  _pass "claude,pi+copy: Pi entry stays the bash -c locator that execs the wrapper"
else
  _fail "claude,pi+copy: Pi entry stays the bash -c locator that execs the wrapper"
fi
_assert_wrapper_script_copied "$TARGET_DIR" \
  "claude,pi+copy copies run-eversis-collections-mcp.sh for Pi"
_assert_absent "${TARGET_DIR}/scripts/mcp-bash.cmd" \
  "claude,pi+copy does not write scripts/mcp-bash.cmd"

# Case V3: pi-only + copy — wrapper copied, no shim.
rm -rf "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/.pi" "${TARGET_DIR}/scripts"
SELECTED_AGENTS="pi"
merge_mcp_json
_assert_wrapper_script_copied "$TARGET_DIR" \
  "pi-only+copy copies run-eversis-collections-mcp.sh"
_assert_absent "${TARGET_DIR}/scripts/mcp-bash.cmd" \
  "pi-only+copy does not write scripts/mcp-bash.cmd"

# Case V4: Cursor and the absolute (non-vendored) Claude entry are unchanged,
# and an absolute Claude install writes no helper file.
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/.pi" "${TARGET_DIR}/scripts"
SELECTED_AGENTS="cursor,claude"
VENDOR_MODE=""
merge_mcp_json 2>/dev/null
_assert_docker_entry "${TARGET_DIR}/.cursor/mcp.json" '${env:AGENT_COLLECTIONS_HOME}/docker-compose.yml' \
  '${workspaceFolder}' \
  "Cursor (absolute) entry unchanged"
_assert_docker_entry "${TARGET_DIR}/.mcp.json" "\${AGENT_COLLECTIONS_HOME:-${REPO_ROOT}}/docker-compose.yml" \
  '${CLAUDE_PROJECT_DIR:-.}' \
  "absolute (non-vendored) Claude entry unchanged"
_assert_absent "${TARGET_DIR}/scripts/mcp-bash.cmd" \
  "absolute Claude install does not write scripts/mcp-bash.cmd"
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json"
SELECTED_AGENTS="cursor"
VENDOR_MODE="copy"
merge_mcp_json 2>/dev/null
_assert_docker_entry "${TARGET_DIR}/.cursor/mcp.json" '${workspaceFolder}/vendor/agent-collections/docker-compose.yml' \
  '${workspaceFolder}' \
  "Cursor vendored entry unchanged"

# Case V5: runtime — start the merged entry the way an MCP client does (no
# shell, argv only, its env added, cwd = project root) with a fake docker
# first on PATH that logs its argv, physical cwd and CONSUMER_PROJECT_ROOT.
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/scripts"
SELECTED_AGENTS="claude"
VENDOR_MODE="copy"
merge_mcp_json
_run_root="$(mktemp -d)"
_fake_bin="$(mktemp -d)"
mkdir -p "${_run_root}/vendor/agent-collections"
cp "${REPO_ROOT}/docker-compose.yml" "${_run_root}/vendor/agent-collections/docker-compose.yml"
cat > "${_fake_bin}/docker" <<'STUB'
#!/usr/bin/env bash
{
  for a in "$@"; do printf 'arg=%s\n' "$a"; done
  printf 'cwd=%s\n' "$(pwd -P)"
  printf 'root=%s\n' "${CONSUMER_PROJECT_ROOT:-<unset>}"
} > "$FAKE_DOCKER_LOG"
STUB
chmod +x "${_fake_bin}/docker"
# Node on Windows joins PATH with ";" and cannot spawn the extensionless bash
# stub (it needs a .exe or .cmd), so the spawn is skipped there. The platform
# comes from Node itself because Node does the spawn; uname and MCP_PLATFORM
# can disagree with it under Git Bash. The setup above still runs because
# Case V6 reuses the temp project root.
_node_platform="$(node -p process.platform)"
if [[ "$_node_platform" == "win32" ]]; then
  echo "  skipped: runtime fake-docker spawn (Node on Windows cannot spawn the extensionless bash stub)"
elif node -e '
    const fs = require("fs");
    const { spawnSync } = require("child_process");
    const [file, root, fakeBin, log] = process.argv.slice(1);
    const e = JSON.parse(fs.readFileSync(file, "utf8")).mcpServers["eversis-collections"];
    const env = { ...process.env, ...e.env, PATH: fakeBin + ":" + process.env.PATH, FAKE_DOCKER_LOG: log };
    delete env.CLAUDE_PROJECT_DIR;
    const r = spawnSync(e.command, e.args, { cwd: root, env, shell: false, stdio: "inherit" });
    process.exit(r.status === 0 ? 0 : 1);
  ' "${TARGET_DIR}/.mcp.json" "$_run_root" "$_fake_bin" "${_fake_bin}/docker.log"; then
  _expected_log="$(printf 'arg=%s\n' compose -f vendor/agent-collections/docker-compose.yml run --rm -T eversis-collections
    printf 'cwd=%s\n' "$(cd "$_run_root" && pwd -P)"
    printf 'root=../..\n')"
  if [[ "$(cat "${_fake_bin}/docker.log")" == "$_expected_log" ]]; then
    _pass "runtime: the entry starts docker without a shell with the seven args, cwd = project root, CONSUMER_PROJECT_ROOT=../.."
  else
    cat "${_fake_bin}/docker.log"
    _fail "runtime: the entry starts docker without a shell with the seven args, cwd = project root, CONSUMER_PROJECT_ROOT=../.."
  fi
else
  _fail "runtime: the entry starts the fake docker from the project root"
fi

# Case V6: Compose resolution with the real Docker CLI — Compose resolves the
# relative CONSUMER_PROJECT_ROOT against the compose file's folder, so the
# /workspace source is the project root, and the project name stays
# agent-collections (the name the built image is tagged with). docker compose
# config needs no running daemon; without the CLI the case is skipped.
if docker compose version >/dev/null 2>&1; then
  mkdir -p "${_run_root}/vendor/agent-collections/mcp/eversis-collections-mcp"
  _compose_json="$(cd "$_run_root" && env -u COMPOSE_PROJECT_NAME -u COMPOSE_FILE CONSUMER_PROJECT_ROOT=../.. \
    docker compose -f vendor/agent-collections/docker-compose.yml config --format json 2>&1)" || true
  # The node exit code is captured before the check so the failure message
  # names which assertion failed; $? inside the else branch would be the
  # status of the if, not of node.
  _compose_rc=0
  node -e '
      const [raw, physical, logical] = process.argv.slice(1);
      let c;
      try { c = JSON.parse(raw); } catch { process.exit(2); }
      if (c.name !== "agent-collections") process.exit(3);
      const vols = (c.services["eversis-collections"] || {}).volumes || [];
      const ws = vols.find((v) => v.target === "/workspace");
      if (!ws) process.exit(4);
      if (ws.source !== physical && ws.source !== logical) process.exit(5);
    ' "$_compose_json" "$(cd "$_run_root" && pwd -P)" "$_run_root" || _compose_rc=$?
  if [[ "$_compose_rc" -eq 0 ]]; then
    _pass "compose: with CONSUMER_PROJECT_ROOT=../.. the /workspace source is the project root and the project name is agent-collections"
  else
    echo "    got: ${_compose_json}"
    _fail "compose: with CONSUMER_PROJECT_ROOT=../.. the /workspace source is the project root and the project name is agent-collections (exit ${_compose_rc})"
  fi
else
  echo "  skipped: compose resolution of CONSUMER_PROJECT_ROOT=../.. (docker compose is not available)"
fi
rm -rf "$_run_root" "$_fake_bin" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/scripts" "${TARGET_DIR}/.pi"
PI_STAGE_FAILED="false"
SELECTED_AGENTS="cursor"
unset _run_root _fake_bin _expected_log _compose_json _compose_rc _node_platform

# --- Pi host ----------------------------------------------------------------
# Asserts the Pi eversis-collections entry is a bash -c locator that walks up
# to the nearest .pi/ and that the file has no inputs and no host variable Pi
# cannot expand in any command / args value.
_assert_pi_mcp_shape() {
  local file="$1" mode="$2" label="$3"
  if node -e '
      const fs = require("fs");
      const [file, mode, home] = process.argv.slice(1);
      const j = JSON.parse(fs.readFileSync(file, "utf8"));
      if (j.inputs !== undefined) process.exit(1);
      const e = j.mcpServers["eversis-collections"];
      if (!e || e.command !== "bash" || !Array.isArray(e.args) || e.args[0] !== "-c") process.exit(2);
      if (e.type !== "stdio" || e.env !== undefined) process.exit(3);
      const script = e.args[1] || "";
      if (!script.includes("[ ! -d \"$d/.pi\" ]")) process.exit(4);
      if (mode === "vendored") {
        if (!script.includes("exec \"$d/scripts/run-eversis-collections-mcp.sh\"")) process.exit(5);
        if (script.includes("${")) process.exit(6);
      } else {
        if (!script.includes("CONSUMER_PROJECT_ROOT=\"$d\" exec docker compose -f \"${AGENT_COLLECTIONS_HOME:-" + home + "}/docker-compose.yml\" run --rm -T eversis-collections")) process.exit(7);
      }
      for (const [id, cfg] of Object.entries(j.mcpServers)) {
        const vals = [cfg.command, ...(cfg.args || [])].filter((v) => typeof v === "string");
        for (let v of vals) {
          if (id === "eversis-collections") v = v.replace(/\$\{AGENT_COLLECTIONS_HOME:-[^}]*\}/g, "");
          if (v.includes("${workspaceFolder}") || v.includes("${env:") || v.includes("CLAUDE_PROJECT_DIR") || v.includes("${")) process.exit(8);
        }
      }
    ' "$file" "$mode" "$REPO_ROOT"; then
    _pass "$label"
  else
    _fail "$label (shape check exit $?)"
  fi
}

# Case 7: pi + vendored (copy) — locator execs the committed wrapper; only
# .pi/mcp.json is written; other catalog servers copied as-is.
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/.pi" "${TARGET_DIR}/scripts"
SELECTED_AGENTS="pi"
VENDOR_MODE="copy"
MCP_SELECTED_IDS="eversis-collections,context7,figma"
PI_STAGE_FAILED="false"
merge_mcp_json
if [[ -f "${TARGET_DIR}/.pi/mcp.json" ]] && [[ ! -f "${TARGET_DIR}/.cursor/mcp.json" ]] && [[ ! -f "${TARGET_DIR}/.mcp.json" ]]; then
  _pass "pi-only writes only .pi/mcp.json"
else
  _fail "pi-only writes only .pi/mcp.json"
fi
_assert_pi_mcp_shape "${TARGET_DIR}/.pi/mcp.json" vendored \
  "pi+copy: eversis-collections is a bash -c .pi/ walk-up locator exec'ing the wrapper; no inputs, no host variables"
_assert_wrapper_script_copied "$TARGET_DIR" \
  "pi+copy copies run-eversis-collections-mcp.sh matching the template"
if node -e '
    const fs = require("fs");
    const j = JSON.parse(fs.readFileSync(process.argv[1], "utf8")).mcpServers;
    const t = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).mcpServers;
    if (JSON.stringify(j.context7) !== JSON.stringify(t.context7)) process.exit(1);
    if (JSON.stringify(j.figma) !== JSON.stringify(t.figma)) process.exit(1);
  ' "${TARGET_DIR}/.pi/mcp.json" "${REPO_ROOT}/templates/mcp.json"; then
  _pass "pi: other catalog servers are copied as-is from the template"
else
  _fail "pi: other catalog servers are copied as-is from the template"
fi
# The locator finds the project root from a subdirectory (Pi spawns stdio
# servers in the session directory). A stub wrapper prints its own location.
mkdir -p "${TARGET_DIR}/src/deep/dir"
printf '#!/usr/bin/env bash\necho "wrapper:$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"\n' \
  > "${TARGET_DIR}/scripts/run-eversis-collections-mcp.sh"
_pi_locator="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).mcpServers["eversis-collections"].args[1])' "${TARGET_DIR}/.pi/mcp.json")"
_pi_out="$(cd "${TARGET_DIR}/src/deep/dir" && bash -c "$_pi_locator" 2>&1)" || true
if [[ "$_pi_out" == "wrapper:$(cd "$TARGET_DIR" && pwd)" ]]; then
  _pass "pi vendored locator walks up from a subdirectory to the .pi/ project root"
else
  echo "    got: ${_pi_out}"
  _fail "pi vendored locator walks up from a subdirectory to the .pi/ project root"
fi

# Case 7b: pi + local mode — docker compose with the resolved framework path
# as the bash default and CONSUMER_PROJECT_ROOT from the .pi/ walk-up.
rm -rf "${TARGET_DIR}/.pi" "${TARGET_DIR}/scripts"
VENDOR_MODE=""
MCP_SELECTED_IDS="eversis-collections"
merge_mcp_json
_assert_pi_mcp_shape "${TARGET_DIR}/.pi/mcp.json" local \
  "pi local: eversis-collections bash -c locator runs docker compose with \${AGENT_COLLECTIONS_HOME:-<resolved>} inside the bash script"
if [[ ! -f "${TARGET_DIR}/scripts/run-eversis-collections-mcp.sh" ]]; then
  _pass "pi local mode does not copy the wrapper script"
else
  _fail "pi local mode does not copy the wrapper script"
fi
_fake_bin="$(mktemp -d)"
printf '#!/usr/bin/env bash\necho "docker root=$CONSUMER_PROJECT_ROOT args=$*"\n' > "${_fake_bin}/docker"
chmod +x "${_fake_bin}/docker"
_pi_locator="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).mcpServers["eversis-collections"].args[1])' "${TARGET_DIR}/.pi/mcp.json")"
_pi_out="$(cd "${TARGET_DIR}/src/deep/dir" && env -u AGENT_COLLECTIONS_HOME PATH="${_fake_bin}:${PATH}" bash -c "$_pi_locator" 2>&1)" || true
if [[ "$_pi_out" == "docker root=$(cd "$TARGET_DIR" && pwd) args=compose -f ${REPO_ROOT}/docker-compose.yml run --rm -T eversis-collections" ]]; then
  _pass "pi local locator sets CONSUMER_PROJECT_ROOT to the .pi/ root and falls back to the resolved framework path"
else
  echo "    got: ${_pi_out}"
  _fail "pi local locator sets CONSUMER_PROJECT_ROOT to the .pi/ root and falls back to the resolved framework path"
fi
rm -rf "$_fake_bin" "${TARGET_DIR}/src"
unset _fake_bin _pi_locator _pi_out

# Case 7b2: pi + local mode with a framework path containing characters that
# would break a double-quoted ${VAR:-word} default (} " $ ` and ' plus a
# space). With AGENT_COLLECTIONS_HOME unset the locator must hand docker the
# exact path; the Pi host-variable check must not flag the baked-in path.
_weird_parent="$(mktemp -d)"
_weird_home="${_weird_parent}/fw }\"\$HOME\`x\`'q {a}"
mkdir -p "${_weird_home}/templates"
cp "${REPO_ROOT}/templates/mcp.json" "${_weird_home}/templates/mcp.json"
_saved_home="$COLLECTIONS_HOME"
COLLECTIONS_HOME="$_weird_home"
rm -rf "${TARGET_DIR}/.pi" "${TARGET_DIR}/scripts"
SELECTED_AGENTS="pi"
VENDOR_MODE=""
MCP_SELECTED_IDS="eversis-collections"
PI_STAGE_FAILED="false"
merge_mcp_json
COLLECTIONS_HOME="$_saved_home"
if [[ "$PI_STAGE_FAILED" == "false" ]] && [[ -f "${TARGET_DIR}/.pi/mcp.json" ]]; then
  _pass "pi local: special-character framework path passes the Pi host-variable check"
else
  _fail "pi local: special-character framework path passes the Pi host-variable check"
fi
_fake_bin="$(mktemp -d)"
printf '#!/usr/bin/env bash\nprintf "%%s\\n" "$3"\n' > "${_fake_bin}/docker"
chmod +x "${_fake_bin}/docker"
mkdir -p "${TARGET_DIR}/src/deep/dir"
_pi_locator="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).mcpServers["eversis-collections"].args[1])' "${TARGET_DIR}/.pi/mcp.json")"
_pi_out="$(cd "${TARGET_DIR}/src/deep/dir" && env -u AGENT_COLLECTIONS_HOME PATH="${_fake_bin}:${PATH}" bash -c "$_pi_locator" 2>&1)" || true
if [[ "$_pi_out" == "${_weird_home}/docker-compose.yml" ]]; then
  _pass "pi local: framework path with } \" \$ \` ' reaches docker compose -f byte-exact (AGENT_COLLECTIONS_HOME unset)"
else
  echo "    expected: ${_weird_home}/docker-compose.yml"
  echo "    got:      ${_pi_out}"
  _fail "pi local: framework path with } \" \$ \` ' reaches docker compose -f byte-exact (AGENT_COLLECTIONS_HOME unset)"
fi
_pi_out="$(cd "${TARGET_DIR}/src/deep/dir" && AGENT_COLLECTIONS_HOME=/override PATH="${_fake_bin}:${PATH}" bash -c "$_pi_locator" 2>&1)" || true
if [[ "$_pi_out" == "/override/docker-compose.yml" ]]; then
  _pass "pi local: exported AGENT_COLLECTIONS_HOME still overrides the special-character default"
else
  echo "    got: ${_pi_out}"
  _fail "pi local: exported AGENT_COLLECTIONS_HOME still overrides the special-character default"
fi
rm -rf "$_fake_bin" "$_weird_parent" "${TARGET_DIR}/src" "${TARGET_DIR}/.pi"
unset _fake_bin _pi_locator _pi_out _weird_parent _weird_home _saved_home

# Case 7c: cursor,claude,pi together — Cursor / Claude files unchanged by Pi.
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/.pi" "${TARGET_DIR}/scripts"
SELECTED_AGENTS="cursor,claude,pi"
VENDOR_MODE=""
merge_mcp_json
_assert_docker_entry "${TARGET_DIR}/.cursor/mcp.json" '${env:AGENT_COLLECTIONS_HOME}/docker-compose.yml' \
  '${workspaceFolder}' \
  "cursor,claude,pi: Cursor entry unchanged"
_assert_docker_entry "${TARGET_DIR}/.mcp.json" "\${AGENT_COLLECTIONS_HOME:-${REPO_ROOT}}/docker-compose.yml" \
  '${CLAUDE_PROJECT_DIR:-.}' \
  "cursor,claude,pi: Claude entry unchanged"
_assert_pi_mcp_shape "${TARGET_DIR}/.pi/mcp.json" local "cursor,claude,pi: Pi entry written"

# Case 7d: malformed existing .pi/mcp.json → Pi failure recorded (no die),
# Cursor file still written, Pi file left untouched.
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.mcp.json" "${TARGET_DIR}/.pi"
mkdir -p "${TARGET_DIR}/.pi"
echo '{not-json' > "${TARGET_DIR}/.pi/mcp.json"
SELECTED_AGENTS="cursor,pi"
PI_STAGE_FAILED="false"
PI_STAGE_FAILURE_REASON=""
FAILED_STEPS=()
_rc=0
_pi_log="$(merge_mcp_json 2>&1)" || _rc=$?
# merge_mcp_json ran in a subshell above; re-run in this shell for the flags.
PI_STAGE_FAILED="false"
FAILED_STEPS=()
merge_mcp_json >/dev/null 2>&1 || _rc=$?
if [[ "$_rc" -eq 0 ]] && [[ "$PI_STAGE_FAILED" == "true" ]] \
  && [[ " ${FAILED_STEPS[*]-} " == *" pi "* ]] \
  && [[ "$PI_STAGE_FAILURE_REASON" == *".pi/mcp.json merge failed"* ]] \
  && echo "$_pi_log" | grep -qF "pi: .pi/mcp.json merge failed"; then
  _pass "malformed .pi/mcp.json: Pi failure recorded (flag, reason, record_fail pi), merge_mcp_json returns 0"
else
  echo "$_pi_log"
  _fail "malformed .pi/mcp.json: Pi failure recorded (flag, reason, record_fail pi), merge_mcp_json returns 0"
fi
if [[ -f "${TARGET_DIR}/.cursor/mcp.json" ]] && [[ "$(cat "${TARGET_DIR}/.pi/mcp.json")" == "{not-json" ]]; then
  _pass "malformed .pi/mcp.json: .cursor/mcp.json still written, .pi/mcp.json left as it was"
else
  _fail "malformed .pi/mcp.json: .cursor/mcp.json still written, .pi/mcp.json left as it was"
fi

# Case 7e: Pi stage already failed → .pi/mcp.json merge skipped.
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.pi"
PI_STAGE_FAILED="true"
merge_mcp_json 2>/dev/null
if [[ -f "${TARGET_DIR}/.cursor/mcp.json" ]] && [[ ! -e "${TARGET_DIR}/.pi/mcp.json" ]]; then
  _pass "Pi stage already failed: .pi/mcp.json merge skipped, Cursor still written"
else
  _fail "Pi stage already failed: .pi/mcp.json merge skipped, Cursor still written"
fi
PI_STAGE_FAILED="false"
PI_STAGE_FAILURE_REASON=""

# Case 7f: a catalog server whose command / args carry a host variable Pi
# never expands there (here ${workspaceFolder}) fails the Pi merge instead of
# writing an entry that cannot start.
_pinned="$(mktemp -d)"
mkdir -p "${_pinned}/templates"
node -e '
  const fs = require("fs");
  const t = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  t.mcpServers.context7.args = ["-y", "@upstash/context7-mcp@latest", "--root", "${workspaceFolder}"];
  fs.writeFileSync(process.argv[2], JSON.stringify(t, null, 2));
' "${REPO_ROOT}/templates/mcp.json" "${_pinned}/templates/mcp.json"
_saved_home="$COLLECTIONS_HOME"
COLLECTIONS_HOME="$_pinned"
rm -rf "${TARGET_DIR}/.cursor" "${TARGET_DIR}/.pi"
SELECTED_AGENTS="cursor,pi"
MCP_SELECTED_IDS="eversis-collections,context7"
FAILED_STEPS=()
_pi_log="$(merge_mcp_json 2>&1)" || true
merge_mcp_json >/dev/null 2>&1 || true
if [[ "$PI_STAGE_FAILED" == "true" ]] && [[ ! -e "${TARGET_DIR}/.pi/mcp.json" ]] \
  && echo "$_pi_log" | grep -qF "host variable Pi does not expand" \
  && echo "$_pi_log" | grep -qF "context7"; then
  _pass "pi: \${workspaceFolder} in a catalog server's args fails the Pi merge (no .pi/mcp.json written)"
else
  echo "$_pi_log"
  _fail "pi: \${workspaceFolder} in a catalog server's args fails the Pi merge (no .pi/mcp.json written)"
fi
COLLECTIONS_HOME="$_saved_home"
rm -rf "$_pinned"
PI_STAGE_FAILED="false"
PI_STAGE_FAILURE_REASON=""
unset _pinned _saved_home
unset SELECTED_AGENTS VENDOR_MODE MCP_SELECTED_IDS _rc _pi_log

echo ""
echo "  ✅  All ${PASS} mcp-merge unit tests passed."
