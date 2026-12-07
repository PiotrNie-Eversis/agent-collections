#!/usr/bin/env bash
# mcp-bash-cmd.test.sh — tests for the Windows shim template
# (templates/mcp-bash.cmd) that the vendored Claude Code entry runs on Windows
# so the eversis-collections MCP server starts in Git Bash, never through the
# WSL bash relay on PATH.
#
# Static checks of the template run on every OS. Runtime checks call cmd.exe
# and run only when this test itself runs under Git Bash on Windows; on other
# systems they print a "skipped:" line and the test still passes.
#
# Usage (from repo root):
#   bash scripts/lib/setup-agent-collections/mcp-bash-cmd.test.sh

set -euo pipefail

LIB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${LIB_DIR}/../../.." && pwd)"
SHIM="${REPO_ROOT}/templates/mcp-bash.cmd"

PASS=0
FAIL=0

_pass() { echo "  ✓ $1"; PASS=$(( PASS + 1 )); }
_fail() { echo "  ✗ $1"; FAIL=$(( FAIL + 1 )); exit 1; }

echo "mcp-bash.cmd shim tests"
echo ""

# --- Static checks (every OS) -------------------------------------------------

if [[ -f "$SHIM" ]]; then
  _pass "shim template exists"
else
  _fail "shim template exists"
fi

# cmd.exe parses batch files line by line and expects CRLF. Byte codes 13 / 10
# keep backslash escapes out of the inline script.
if node -e '
    const b = require("fs").readFileSync(process.argv[1]);
    if (b.length === 0 || b[b.length - 1] !== 10 || b[b.length - 2] !== 13) process.exit(1);
    for (let i = 0; i < b.length; i++) {
      if (b[i] === 10 && (i === 0 || b[i - 1] !== 13)) process.exit(1);
    }
  ' "$SHIM"; then
  _pass "every line of the shim template ends in CRLF"
else
  _fail "every line of the shim template ends in CRLF"
fi

# Code lines only: rem comments may name what the file avoids.
_shim_code="$(tr -d '\r' < "$SHIM" | grep -viE '^[[:space:]]*(@?rem([[:space:]]|$)|::)' || true)"

if ! printf '%s\n' "$_shim_code" | grep -qE '^[[:space:]]*:'; then
  _pass "shim has no labels (no line starting with :)"
else
  _fail "shim has no labels (no line starting with :)"
fi
if ! printf '%s\n' "$_shim_code" | grep -qiw 'goto'; then
  _pass "shim has no goto"
else
  _fail "shim has no goto"
fi
if ! printf '%s\n' "$_shim_code" | grep -qi 'enabledelayedexpansion'; then
  _pass "shim does not enable delayed expansion"
else
  _fail "shim does not enable delayed expansion"
fi
# A bare bash (or bash.exe) word as a command would resolve through PATH,
# where the WSL relay usually comes first. Paths such as \Git\bin\bash.exe
# are preceded by a backslash and do not match. echo lines are messages
# ("Git Bash"), not calls, and are left out.
if ! printf '%s\n' "$_shim_code" | grep -viE '(^|[[:space:]])echo[[:space:]]' \
  | grep -qiE '(^|[[:space:]@&|(])bash(\.exe)?([[:space:]]|$)'; then
  _pass "shim never calls a bare bash from PATH"
else
  _fail "shim never calls a bare bash from PATH"
fi
if printf '%s\n' "$_shim_code" | grep -qxF '"%AC_GIT_BASH%" %*'; then
  _pass "shim runs the Git Bash it found with its arguments unchanged"
else
  _fail "shim runs the Git Bash it found with its arguments unchanged"
fi
# %* must stay outside any ( ... ) block: the locator may hold a ) that cmd
# does not see as quoted.
if ! printf '%s\n' "$_shim_code" | grep -F '%*' | grep -qF '('; then
  _pass "shim keeps %* outside any parenthesised block"
else
  _fail "shim keeps %* outside any parenthesised block"
fi

# The six lookup steps appear in the agreed order.
_line_of() {
  printf '%s\n' "$_shim_code" | grep -nF -- "$1" | head -1 | cut -d: -f1
}
_order_ok="true"
_prev=0
for _step in \
  'if exist "%CLAUDE_CODE_GIT_BASH_PATH%"' \
  'if exist "%ProgramFiles%\Git\bin\bash.exe"' \
  'if exist "%ProgramFiles%\Git\usr\bin\bash.exe"' \
  'if exist "%ProgramFiles(x86)%\Git\bin\bash.exe"' \
  'if exist "%LOCALAPPDATA%\Programs\Git\bin\bash.exe"' \
  "('where git.exe 2^>nul')"; do
  _n="$(_line_of "$_step")"
  if [[ -z "$_n" ]] || (( _n <= _prev )); then
    echo "    lookup step missing or out of order: ${_step}"
    _order_ok="false"
    break
  fi
  _prev="$_n"
done
if [[ "$_order_ok" == "true" ]]; then
  _pass "the six Git Bash lookup steps appear in the agreed order"
else
  _fail "the six Git Bash lookup steps appear in the agreed order"
fi
# "if exist" is also true for a folder; the trailing-backslash test skips one,
# so a CLAUDE_CODE_GIT_BASH_PATH that names a folder falls through to the
# next steps instead of being run.
if printf '%s\n' "$_shim_code" | grep -F 'if exist "%CLAUDE_CODE_GIT_BASH_PATH%"' \
  | grep -qF 'if not exist "%CLAUDE_CODE_GIT_BASH_PATH%\"'; then
  _pass "CLAUDE_CODE_GIT_BASH_PATH step accepts a file only, not a folder"
else
  _fail "CLAUDE_CODE_GIT_BASH_PATH step accepts a file only, not a folder"
fi
if printf '%s\n' "$_shim_code" | grep -qF '%%~dpG..\bin\bash.exe' \
  && printf '%s\n' "$_shim_code" | grep -qF '%%~dpG..\..\bin\bash.exe'; then
  _pass "git.exe step tries both Git\\cmd and Git\\mingw64\\bin layouts"
else
  _fail "git.exe step tries both Git\\cmd and Git\\mingw64\\bin layouts"
fi

_shim_messages="$(printf '%s\n' "$_shim_code" | grep -E 'echo .* 1>&2$' || true)"
if printf '%s\n' "$_shim_messages" | grep -qF 'Git for Windows' \
  && printf '%s\n' "$_shim_messages" | grep -qF 'CLAUDE_CODE_GIT_BASH_PATH'; then
  _pass "failure text on stderr names Git for Windows and CLAUDE_CODE_GIT_BASH_PATH"
else
  _fail "failure text on stderr names Git for Windows and CLAUDE_CODE_GIT_BASH_PATH"
fi
# Message text between "echo " and " 1>&2" holds no cmd metacharacter.
if ! printf '%s\n' "$_shim_messages" | sed -e 's/^.*echo //' -e 's/ 1>&2$//' | grep -qE '[()&|<>^]'; then
  _pass "failure text holds no ( ) & | < > ^"
else
  _fail "failure text holds no ( ) & | < > ^"
fi
if ! grep -qE '/Users/|[A-Za-z]:\\Users' "$SHIM"; then
  _pass "shim template holds no user paths"
else
  _fail "shim template holds no user paths"
fi
unset _shim_code _shim_messages _order_ok _prev _step _n

# --- Runtime checks through cmd.exe (Git Bash on Windows only) ----------------

case "${OSTYPE:-}" in
  msys*|cygwin*) _on_windows="true" ;;
  *) _on_windows="false" ;;
esac
if [[ "$_on_windows" != "true" ]] || ! command -v cmd.exe >/dev/null 2>&1 \
  || ! command -v cygpath >/dev/null 2>&1; then
  echo "  skipped: runtime checks through cmd.exe need Git Bash on Windows"
  echo ""
  echo "  ✅  All ${PASS} mcp-bash.cmd shim tests passed (runtime checks: skipped)."
  exit 0
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# Helper run by node: spawns cmd.exe with the real argument quoting of
# child_process (no MSYS argument conversion). Usage:
#   node runtime.mjs shim <cwd> <git-root> <env-mode> <expect>
#   node runtime.mjs entry <mcp.json> <cwd> <git-root> <project-dir|-> <expect>
# env-mode: given (CLAUDE_CODE_GIT_BASH_PATH set, nothing else found),
# none (nothing found), folder (CLAUDE_CODE_GIT_BASH_PATH names a folder,
# nothing else found), gitcmd / gitmingw (only git.exe on PATH).
# expect: ok (stdout has the marker, exit 0) or missing-bash / missing-shim
# (non-zero exit and the matching stderr text).
cat > "${WORK}/runtime.mjs" <<'EOF'
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [mode, ...rest] = process.argv.slice(2);
const win = (p) => path.win32.normalize(p);
const empty = win(fs.mkdtempSync(path.join(process.env.TEMP || process.env.TMP || '.', 'ac-empty-')));

function baseEnv(extraPath) {
  const sysroot = process.env.SystemRoot || 'C:\\Windows';
  return {
    SystemRoot: sysroot,
    ComSpec: process.env.ComSpec || `${sysroot}\\System32\\cmd.exe`,
    PATH: [`${sysroot}\\System32`, ...extraPath].join(';'),
    ProgramFiles: empty,
    'ProgramFiles(x86)': empty,
    LOCALAPPDATA: empty,
    TEMP: process.env.TEMP || '',
    TMP: process.env.TMP || '',
  };
}

function check(r, expect, marker) {
  const out = r.stdout || '';
  const err = r.stderr || '';
  let ok;
  if (expect === 'ok') {
    ok = r.status === 0 && out.includes(marker);
  } else if (expect === 'missing-bash') {
    ok = r.status !== 0 && err.includes('Git for Windows') && err.includes('CLAUDE_CODE_GIT_BASH_PATH');
  } else if (expect === 'missing-shim') {
    ok = r.status !== 0 && err.includes('scripts\\mcp-bash.cmd not found in') && !err.includes('was unexpected');
  } else {
    ok = false;
  }
  if (!ok) {
    console.error(`    status=${r.status} error=${r.error ? r.error.message : ''}`);
    console.error(`    stdout=${JSON.stringify(out)}`);
    console.error(`    stderr=${JSON.stringify(err)}`);
  }
  fs.rmSync(empty, { recursive: true, force: true });
  process.exit(ok ? 0 : 1);
}

if (mode === 'shim') {
  const [cwd, gitRoot, envMode, expect] = rest;
  const bashExe = win(path.win32.join(gitRoot, 'bin', 'bash.exe'));
  let env;
  if (envMode === 'given') {
    env = { ...baseEnv([]), CLAUDE_CODE_GIT_BASH_PATH: bashExe };
  } else if (envMode === 'none') {
    env = baseEnv([]);
  } else if (envMode === 'folder') {
    env = { ...baseEnv([]), CLAUDE_CODE_GIT_BASH_PATH: win(path.win32.join(gitRoot, 'bin')) };
  } else if (envMode === 'gitcmd') {
    env = baseEnv([win(path.win32.join(gitRoot, 'cmd'))]);
  } else if (envMode === 'gitmingw') {
    env = baseEnv([win(path.win32.join(gitRoot, 'mingw64', 'bin'))]);
  } else {
    process.exit(2);
  }
  const r = spawnSync('cmd', ['/c', 'scripts\\mcp-bash.cmd', '-c', 'echo shim-ok'], {
    cwd: win(cwd),
    env,
    encoding: 'utf8',
  });
  check(r, expect, 'shim-ok');
} else if (mode === 'entry') {
  const [mcpJson, cwd, gitRoot, projectDir, expect] = rest;
  const entry = JSON.parse(fs.readFileSync(mcpJson, 'utf8')).mcpServers['eversis-collections'];
  // Only the Windows entry counts: a bash entry would pass here through the
  // Git Bash that runs this test, not through the shim.
  if (!entry || entry.command !== 'cmd' || !Array.isArray(entry.args) || entry.args[0] !== '/c') {
    console.error(`    not the Windows entry: ${JSON.stringify(entry && entry.command)}`);
    fs.rmSync(empty, { recursive: true, force: true });
    process.exit(1);
  }
  const env = { ...process.env };
  // The test may itself run inside Claude Code; drop any inherited value.
  for (const key of Object.keys(env)) {
    if (key.toUpperCase() === 'CLAUDE_PROJECT_DIR') delete env[key];
  }
  env.CLAUDE_CODE_GIT_BASH_PATH = win(path.win32.join(gitRoot, 'bin', 'bash.exe'));
  if (projectDir !== '-') env.CLAUDE_PROJECT_DIR = win(projectDir);
  const r = spawnSync(entry.command, entry.args, { cwd: win(cwd), env, encoding: 'utf8' });
  check(r, expect, 'wrapper-ok');
} else {
  process.exit(2);
}
EOF

GIT_ROOT_W="$(cygpath -w /)"
_runtime() { node "$(cygpath -w "${WORK}/runtime.mjs")" "$@"; }

SHIM_DIR="${WORK}/shim-copy"
mkdir -p "${SHIM_DIR}/scripts"
cp "$SHIM" "${SHIM_DIR}/scripts/mcp-bash.cmd"
SHIM_DIR_W="$(cygpath -w "$SHIM_DIR")"

# (1) CLAUDE_CODE_GIT_BASH_PATH wins even when no other location exists.
if _runtime shim "$SHIM_DIR_W" "$GIT_ROOT_W" given ok; then
  _pass "runtime: with CLAUDE_CODE_GIT_BASH_PATH the shim runs -c in Git Bash and exits 0"
else
  _fail "runtime: with CLAUDE_CODE_GIT_BASH_PATH the shim runs -c in Git Bash and exits 0"
fi

# (2) Nothing found: non-zero exit and the Git for Windows message on stderr.
if _runtime shim "$SHIM_DIR_W" "$GIT_ROOT_W" none missing-bash; then
  _pass "runtime: without any Git Bash the shim exits non-zero and names Git for Windows and CLAUDE_CODE_GIT_BASH_PATH"
else
  _fail "runtime: without any Git Bash the shim exits non-zero and names Git for Windows and CLAUDE_CODE_GIT_BASH_PATH"
fi

# CLAUDE_CODE_GIT_BASH_PATH naming a folder (Git's bin folder, which holds
# bash.exe) is skipped; with nothing else found the clear message follows.
if _runtime shim "$SHIM_DIR_W" "$GIT_ROOT_W" folder missing-bash; then
  _pass "runtime: CLAUDE_CODE_GIT_BASH_PATH naming a folder is skipped and the Git for Windows message follows"
else
  _fail "runtime: CLAUDE_CODE_GIT_BASH_PATH naming a folder is skipped and the Git for Windows message follows"
fi

# git.exe on PATH, in either layout Git for Windows puts on PATH.
if [[ -f "/cmd/git.exe" ]]; then
  if _runtime shim "$SHIM_DIR_W" "$GIT_ROOT_W" gitcmd ok; then
    _pass "runtime: Git Bash found from git.exe in Git\\cmd on PATH"
  else
    _fail "runtime: Git Bash found from git.exe in Git\\cmd on PATH"
  fi
else
  echo "  note: no Git\\cmd\\git.exe in this Git for Windows install; that layout not checked"
fi
if [[ -f "/mingw64/bin/git.exe" ]]; then
  if _runtime shim "$SHIM_DIR_W" "$GIT_ROOT_W" gitmingw ok; then
    _pass "runtime: Git Bash found from git.exe in Git\\mingw64\\bin on PATH"
  else
    _fail "runtime: Git Bash found from git.exe in Git\\mingw64\\bin on PATH"
  fi
else
  echo "  note: no Git\\mingw64\\bin\\git.exe in this Git for Windows install; that layout not checked"
fi

# (3) An LF-only copy still runs (no labels, no goto).
LF_DIR="${WORK}/shim-lf"
mkdir -p "${LF_DIR}/scripts"
tr -d '\r' < "$SHIM" > "${LF_DIR}/scripts/mcp-bash.cmd"
if _runtime shim "$(cygpath -w "$LF_DIR")" "$GIT_ROOT_W" given ok; then
  _pass "runtime: an LF-only copy of the shim still runs"
else
  _fail "runtime: an LF-only copy of the shim still runs"
fi

# (4) End to end: the entry the merge writes for Windows, spawned the way an
# MCP host spawns it, reaches the committed wrapper through the shim. The
# consumer path holds a space on purpose.
# shellcheck source=common.sh
source "${LIB_DIR}/common.sh"
# shellcheck source=mcp-merge.sh
source "${LIB_DIR}/mcp-merge.sh"
# shellcheck source=mcp-user-overlap.sh
source "${LIB_DIR}/mcp-user-overlap.sh"

CONSUMER="${WORK}/consumer dir"
OUTSIDE="${WORK}/outside"
mkdir -p "${CONSUMER}/vendor/agent-collections" "$OUTSIDE"
touch "${CONSUMER}/vendor/agent-collections/docker-compose.yml"
COLLECTIONS_HOME="$REPO_ROOT"
TARGET_DIR="$CONSUMER"
SELECTED_AGENTS="claude"
VENDOR_MODE="copy"
MCP_PLATFORM="win32"
unset MCP_SELECTED_IDS MCP_PRESERVE_EXISTING INSTALLER_FRAMEWORK_HOME 2>/dev/null || true
merge_mcp_json >/dev/null 2>&1 || _fail "runtime: merge with platform win32 writes the consumer files"
# Stub wrapper: proves the locator reached it without starting Docker.
printf '#!/usr/bin/env bash\necho wrapper-ok\n' > "${CONSUMER}/scripts/run-eversis-collections-mcp.sh"
chmod +x "${CONSUMER}/scripts/run-eversis-collections-mcp.sh"
CONSUMER_W="$(cygpath -w "$CONSUMER")"
OUTSIDE_W="$(cygpath -w "$OUTSIDE")"
MCP_JSON_W="$(cygpath -w "${CONSUMER}/.mcp.json")"

if _runtime entry "$MCP_JSON_W" "$OUTSIDE_W" "$GIT_ROOT_W" "$CONSUMER_W" ok; then
  _pass "runtime: Windows entry with CLAUDE_PROJECT_DIR set starts the wrapper from another cwd"
else
  _fail "runtime: Windows entry with CLAUDE_PROJECT_DIR set starts the wrapper from another cwd"
fi
if _runtime entry "$MCP_JSON_W" "$CONSUMER_W" "$GIT_ROOT_W" - ok; then
  _pass "runtime: Windows entry without CLAUDE_PROJECT_DIR starts the wrapper from the project cwd"
else
  _fail "runtime: Windows entry without CLAUDE_PROJECT_DIR starts the wrapper from the project cwd"
fi
if _runtime entry "$MCP_JSON_W" "$OUTSIDE_W" "$GIT_ROOT_W" - missing-shim; then
  _pass "runtime: Windows entry outside the project prints the shim-not-found message and exits non-zero"
else
  _fail "runtime: Windows entry outside the project prints the shim-not-found message and exits non-zero"
fi

echo ""
echo "  ✅  All ${PASS} mcp-bash.cmd shim tests passed (runtime checks: ran on Windows)."
