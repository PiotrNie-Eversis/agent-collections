#!/usr/bin/env bash
# run-eversis-collections-mcp.test.sh — runtime tests for the wrapper template
# that vendored Pi execs. The Pi bash -c locator that finds the wrapper is
# covered in mcp-merge.test.sh.
#
# Usage (from repo root):
#   bash scripts/lib/setup-agent-collections/run-eversis-collections-mcp.test.sh

set -euo pipefail

LIB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${LIB_DIR}/../../.." && pwd)"
TEMPLATE="${REPO_ROOT}/templates/run-eversis-collections-mcp.sh"

PASS=0
FAIL=0

_pass() { echo "  ✓ $1"; PASS=$(( PASS + 1 )); }
_fail() { echo "  ✗ $1"; FAIL=$(( FAIL + 1 )); exit 1; }

[[ -f "$TEMPLATE" ]] || { echo "FAIL: missing template ${TEMPLATE}"; exit 1; }
if grep -qF '/Users/' "$TEMPLATE"; then
  echo "FAIL: template contains a /Users/ path"; exit 1
fi
if grep -qF 'CLAUDE_PROJECT_DIR' "$TEMPLATE"; then
  echo "FAIL: template must not read CLAUDE_PROJECT_DIR"; exit 1
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

FAKE_ROOT="${WORK}/consumer"
mkdir -p "${FAKE_ROOT}/scripts" \
  "${FAKE_ROOT}/vendor/agent-collections" \
  "${WORK}/bin"

# Stub docker first on PATH: record argv and CONSUMER_PROJECT_ROOT, exit 0.
DOCKER_LOG="${WORK}/docker.log"
cat > "${WORK}/bin/docker" <<EOF
#!/usr/bin/env bash
printf 'CONSUMER_PROJECT_ROOT=%s\n' "\${CONSUMER_PROJECT_ROOT-}" > "${DOCKER_LOG}"
printf 'ARGV=%s\n' "\$*" >> "${DOCKER_LOG}"
exit 0
EOF
chmod +x "${WORK}/bin/docker"
export PATH="${WORK}/bin:${PATH}"

# Minimal compose file so the wrapper accepts the path as a regular file.
touch "${FAKE_ROOT}/vendor/agent-collections/docker-compose.yml"

cp "$TEMPLATE" "${FAKE_ROOT}/scripts/run-eversis-collections-mcp.sh"
chmod +x "${FAKE_ROOT}/scripts/run-eversis-collections-mcp.sh"

echo "run-eversis-collections-mcp runtime tests"
echo ""

# --- Direct exec of the template in a fake tree ---
rm -f "$DOCKER_LOG"
if bash "${FAKE_ROOT}/scripts/run-eversis-collections-mcp.sh"; then
  :
else
  _fail "direct exec of wrapper exits 0 when compose file exists"
fi

if [[ -f "$DOCKER_LOG" ]]; then
  _pass "direct exec invokes stub docker"
else
  _fail "direct exec invokes stub docker"
fi

expected_f="${FAKE_ROOT}/vendor/agent-collections/docker-compose.yml"
if grep -qxF "CONSUMER_PROJECT_ROOT=${FAKE_ROOT}" "$DOCKER_LOG"; then
  _pass "CONSUMER_PROJECT_ROOT equals fake consumer root"
else
  _fail "CONSUMER_PROJECT_ROOT equals fake consumer root"
fi
if grep -qF "ARGV=compose -f ${expected_f} run --rm -T eversis-collections" "$DOCKER_LOG"; then
  _pass "-f argument is <fake>/vendor/agent-collections/docker-compose.yml"
else
  echo "  docker.log:"; cat "$DOCKER_LOG" >&2 || true
  _fail "-f argument is <fake>/vendor/agent-collections/docker-compose.yml"
fi

# --- Missing compose file: non-zero, docker not invoked ---
MISSING_ROOT="${WORK}/missing-compose"
mkdir -p "${MISSING_ROOT}/scripts"
cp "$TEMPLATE" "${MISSING_ROOT}/scripts/run-eversis-collections-mcp.sh"
chmod +x "${MISSING_ROOT}/scripts/run-eversis-collections-mcp.sh"
rm -f "$DOCKER_LOG"
set +e
bash "${MISSING_ROOT}/scripts/run-eversis-collections-mcp.sh"
missing_rc=$?
set -e
if [[ "$missing_rc" -ne 0 ]]; then
  _pass "missing compose file exits non-zero"
else
  _fail "missing compose file exits non-zero"
fi
if [[ ! -f "$DOCKER_LOG" ]]; then
  _pass "missing compose file does not invoke docker"
else
  _fail "missing compose file does not invoke docker"
fi

echo ""
echo "  ✅  All ${PASS} run-eversis-collections-mcp runtime tests passed."
