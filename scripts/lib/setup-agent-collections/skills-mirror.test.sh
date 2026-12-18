#!/usr/bin/env bash
# skills-mirror.test.sh — skills mirror manifest hash and the vendored
# Claude / Cursor mirror (always a copy, with backup and manifest).
#
# Three parts:
#   1. pi-skills-manifest.mjs: the same text content hashes the same with LF
#      and CRLF line endings, a manifest with the raw (pre-normalisation) hash
#      still matches, binary files are hashed raw, LF hashes are unchanged.
#   2. link-framework.sh functions against a fake framework home: vendored
#      mirrors are copies, local mirrors follow the link mode (including
#      Windows junctions, also on a repeated run), a failed link is copied
#      with one warning per mirror naming the first error, migration from
#      symlinks, backups, manifests, the typed-symlink warning, and manifests
#      that do not change with the line endings of the checkout.
#   3. One full installer cycle: a vendored copy install with
#      --link-mode=symlink, upgrades that leave no mirror diff, and the
#      migration of a symlinked mirror to copies.
#
# Usage (from repo root):
#   bash scripts/lib/setup-agent-collections/skills-mirror.test.sh

set -euo pipefail

LIB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "${LIB_DIR}/../../.." && pwd)"
HELPER="${LIB_DIR}/pi-skills-manifest.mjs"

PASS=0
FAIL=0

_pass() { echo "  ✓ $1"; PASS=$(( PASS + 1 )); }
_fail() { echo "  ✗ $1"; FAIL=$(( FAIL + 1 )); exit 1; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

TARGET_DIR="${WORK}/unset-target"
COLLECTIONS_HOME="${WORK}/unset-home"
VENDOR_MODE=""
SELECTED_AGENTS="claude,cursor"
EFFECTIVE_LINK_MODE="symlink"
ARG_LINK_MODE="auto"
ARG_LINK_MODE_PASSED="false"

# shellcheck source=common.sh
source "${LIB_DIR}/common.sh"
# shellcheck source=link-framework.sh
source "${LIB_DIR}/link-framework.sh"
detect_os

SKILL_NAMES="eversis-alpha eversis-beta eversis-gamma"

# Converts every LF not already preceded by CR to CRLF in each regular file
# under the given paths (a stand-in for a Windows checkout with
# core.autocrlf=true). Node, not sed -i, so it behaves the same on GNU and BSD.
_to_crlf() {
  node -e '
    const fs = require("fs");
    const path = require("path");
    const walk = (p) => {
      const st = fs.lstatSync(p);
      if (st.isDirectory()) { for (const c of fs.readdirSync(p)) walk(path.join(p, c)); return; }
      if (!st.isFile()) return;
      const text = fs.readFileSync(p, "latin1");
      fs.writeFileSync(p, text.replace(/\r?\n/g, "\r\n"), "latin1");
    };
    for (const p of process.argv.slice(1)) walk(p);
  ' "$@"
}

# Prints the skill names in a manifest, sorted, space-separated.
_manifest_names() {
  node -e '
    const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    console.log(Object.keys(j.skills).sort().join(" "));
  ' "$1"
}

# Prints the recorded hash of one name in a manifest.
_manifest_hash() {
  node -e '
    const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    console.log(j.skills[process.argv[2]] || "");
  ' "$1" "$2"
}

# Fresh fake framework home with three skills (LF text files).
_new_framework() {
  COLLECTIONS_HOME="${WORK}/fw-$1"
  local name
  for name in $SKILL_NAMES; do
    mkdir -p "${COLLECTIONS_HOME}/.ai/skills/${name}/references"
    printf '# %s\n\nFramework skill body.\n' "$name" > "${COLLECTIONS_HOME}/.ai/skills/${name}/SKILL.md"
    printf 'reference for %s\n' "$name" > "${COLLECTIONS_HOME}/.ai/skills/${name}/references/notes.md"
  done
}

# Fresh empty project dir.
_new_target() {
  TARGET_DIR="${WORK}/target-$1"
  mkdir -p "$TARGET_DIR"
}

# Runs the Claude and Cursor mirror steps, log in $1. Fails the test when a
# step returns non-zero.
_mirror_editors() {
  local log="$1"
  : > "$log"
  _link_claude_skills >> "$log" 2>&1 || _fail "Claude mirror step failed: $(cat "$log")"
  _link_cursor_skills >> "$log" 2>&1 || _fail "Cursor mirror step failed: $(cat "$log")"
}

# True when every skill of the fake framework is a real directory (no link)
# with a SKILL.md in <dst_rel>.
_all_copies() {
  local dst_rel="$1" name entry
  for name in $SKILL_NAMES; do
    entry="${TARGET_DIR}/${dst_rel}/${name}"
    [[ -d "$entry" && ! -L "$entry" && -f "${entry}/SKILL.md" ]] || return 1
  done
  return 0
}

# True when every skill of the fake framework is a symlink in <dst_rel>.
_all_links() {
  local dst_rel="$1" name
  for name in $SKILL_NAMES; do
    [[ -L "${TARGET_DIR}/${dst_rel}/${name}" ]] || return 1
  done
  return 0
}

echo "skills mirror unit tests"
echo ""

# ---------------------------------------------------------------------------
# 1. Manifest helper
# ---------------------------------------------------------------------------
echo "manifest helper"

H="${WORK}/helper"
mkdir -p "${H}/lf/eversis-alpha/sub" "${H}/crlf/eversis-alpha/sub"
printf 'line one\nline two\n' > "${H}/lf/eversis-alpha/SKILL.md"
printf 'nested\n' > "${H}/lf/eversis-alpha/sub/notes.md"
printf 'line one\r\nline two\r\n' > "${H}/crlf/eversis-alpha/SKILL.md"
printf 'nested\r\n' > "${H}/crlf/eversis-alpha/sub/notes.md"

# Hash of this fixed LF tree as written by the helper before line endings
# were normalised; LF content must keep exactly this hash.
LF_TREE_HASH="sha256:9b8372319b71a50b7d03828cb2285e2984e3bca8f55e1178ef4d7ab2bf94255e"
# Raw hash of the CRLF tree as written before the normalisation (what a
# manifest written on Windows holds).
CRLF_RAW_HASH="sha256:25a0f8e70bbd1fd56bf74a75c0e61604c07e1e36bd44b1aca1ca2a6110ceca27"

node "$HELPER" write "${H}/lf.json" "${H}/lf" eversis-alpha
node "$HELPER" write "${H}/crlf.json" "${H}/crlf" eversis-alpha
if [[ "$(_manifest_hash "${H}/lf.json" eversis-alpha)" == "$LF_TREE_HASH" ]]; then
  _pass "LF content keeps the hash it had before line endings were normalised"
else
  _fail "LF content keeps the hash it had before line endings were normalised (got $(_manifest_hash "${H}/lf.json" eversis-alpha))"
fi

if cmp -s "${H}/lf.json" "${H}/crlf.json" \
  && node "$HELPER" match "${H}/lf.json" eversis-alpha "${H}/crlf/eversis-alpha" \
  && node "$HELPER" match "${H}/crlf.json" eversis-alpha "${H}/lf/eversis-alpha"; then
  _pass "the same text with LF and CRLF line endings gives the same manifest and matches both ways"
else
  _fail "the same text with LF and CRLF line endings gives the same manifest and matches both ways"
fi

printf '{\n  "version": 1,\n  "skills": {\n    "eversis-alpha": "%s"\n  }\n}\n' "$CRLF_RAW_HASH" > "${H}/raw.json"
if node "$HELPER" match "${H}/raw.json" eversis-alpha "${H}/crlf/eversis-alpha"; then
  _pass "a manifest holding the raw hash of CRLF files (written before the change) still matches"
else
  _fail "a manifest holding the raw hash of CRLF files (written before the change) still matches"
fi
if node "$HELPER" match "${H}/raw.json" eversis-alpha "${H}/lf/eversis-alpha"; then
  _fail "the raw CRLF hash does not match different bytes (LF tree)"
else
  _pass "the raw CRLF hash does not match different bytes (LF tree)"
fi

mkdir -p "${H}/bin-crlf/eversis-bin" "${H}/bin-lf/eversis-bin"
printf 'head\000tail\r\nmore\r\n' > "${H}/bin-crlf/eversis-bin/data.bin"
printf 'head\000tail\nmore\n' > "${H}/bin-lf/eversis-bin/data.bin"
node "$HELPER" write "${H}/bin.json" "${H}/bin-crlf" eversis-bin
if node "$HELPER" match "${H}/bin.json" eversis-bin "${H}/bin-lf/eversis-bin"; then
  _fail "a file with a NUL byte in its first 8000 bytes is hashed raw (CRLF not normalised)"
else
  _pass "a file with a NUL byte in its first 8000 bytes is hashed raw (CRLF not normalised)"
fi

echo ""

# ---------------------------------------------------------------------------
# 2. Mirror functions (sourced lib, fake framework home)
# ---------------------------------------------------------------------------
echo "mirror functions"

# (a) vendored copy install with symlink link mode → copies and manifests.
_new_framework a
_new_target a
VENDOR_MODE="copy"
EFFECTIVE_LINK_MODE="symlink"
_mirror_editors "${WORK}/a.log"
if _all_copies .claude/skills && _all_copies .cursor/skills; then
  _pass "vendored copy install: Claude and Cursor mirrors are folders, not links, with link mode symlink"
else
  _fail "vendored copy install: Claude and Cursor mirrors are folders, not links, with link mode symlink"
fi
if [[ "$(_manifest_names "${TARGET_DIR}/.agent-collections/claude-skills-mirror.json")" == "$SKILL_NAMES" ]] \
  && [[ "$(_manifest_names "${TARGET_DIR}/.agent-collections/cursor-skills-mirror.json")" == "$SKILL_NAMES" ]]; then
  _pass "vendored copy install: both mirror manifests list exactly the framework skills"
else
  _fail "vendored copy install: both mirror manifests list exactly the framework skills"
fi
[[ "$EFFECTIVE_LINK_MODE" == "symlink" ]] \
  && _pass "the effective link mode is left as it was" \
  || _fail "the effective link mode is left as it was"

# (b) the same with a submodule vendor.
_new_framework b
_new_target b
VENDOR_MODE="submodule"
_mirror_editors "${WORK}/b.log"
if _all_copies .claude/skills && _all_copies .cursor/skills \
  && [[ "$(_manifest_names "${TARGET_DIR}/.agent-collections/claude-skills-mirror.json")" == "$SKILL_NAMES" ]] \
  && [[ "$(_manifest_names "${TARGET_DIR}/.agent-collections/cursor-skills-mirror.json")" == "$SKILL_NAMES" ]]; then
  _pass "vendored submodule install: mirrors are folders with both manifests"
else
  _fail "vendored submodule install: mirrors are folders with both manifests"
fi

# (c) local install keeps symlinks and drops a leftover manifest. On Windows
# the links are directory junctions, which Git Bash reports as symlinks.
_new_framework c
_new_target c
VENDOR_MODE=""
EFFECTIVE_LINK_MODE="symlink"
mkdir -p "${TARGET_DIR}/.agent-collections"
echo '{"version":1,"skills":{}}' > "${TARGET_DIR}/.agent-collections/claude-skills-mirror.json"
echo '{"version":1,"skills":{}}' > "${TARGET_DIR}/.agent-collections/cursor-skills-mirror.json"
_mirror_editors "${WORK}/c.log"
if _all_links .claude/skills && _all_links .cursor/skills; then
  _pass "local install: mirrors still follow link mode symlink"
else
  _fail "local install: mirrors still follow link mode symlink: $(cat "${WORK}/c.log")"
fi
if [[ ! -e "${TARGET_DIR}/.agent-collections/claude-skills-mirror.json" ]] \
  && [[ ! -e "${TARGET_DIR}/.agent-collections/cursor-skills-mirror.json" ]]; then
  _pass "local install: no mirror manifest, a leftover one is removed"
else
  _fail "local install: no mirror manifest, a leftover one is removed"
fi
# A second run is the path --upgrade --sync takes: every link is unlinked and
# made again, and the framework files behind the links must stay.
_mirror_editors "${WORK}/c2.log"
if _all_links .claude/skills && _all_links .cursor/skills \
  && ! grep -qF 'Could not link' "${WORK}/c.log" \
  && ! grep -qF 'Could not link' "${WORK}/c2.log"; then
  _pass "local install, repeated run: mirrors are still links with no link failure"
else
  _fail "local install, repeated run: mirrors are still links with no link failure: $(cat "${WORK}/c2.log")"
fi
_fw_count="$(find "${COLLECTIONS_HOME}/.ai/skills" -name SKILL.md | wc -l | tr -d ' ')"
if [[ "$_fw_count" == "3" ]] && [[ -f "${COLLECTIONS_HOME}/.ai/skills/eversis-alpha/references/notes.md" ]]; then
  _pass "local install, repeated run: every framework skill file is still present"
else
  _fail "local install, repeated run: every framework skill file is still present (SKILL.md count ${_fw_count})"
fi

# (k) a link that fails is copied, with one warning per mirror naming the
# first error. An ln stub fails the macOS / Linux link; a node wrapper fails
# only the Windows junction helper and runs the real node for everything else.
_new_framework k
_new_target k
VENDOR_MODE=""
EFFECTIVE_LINK_MODE="symlink"
_k_real_node="$(command -v node)"
_k_bin="${WORK}/k-bin"
mkdir -p "$_k_bin"
printf '#!/bin/sh\necho "ln: stub failure" >&2\nexit 1\n' > "${_k_bin}/ln"
{
  echo '#!/bin/sh'
  echo 'case "$1" in'
  echo '  */make-junction.mjs) echo "[make-junction] stub failure" >&2; exit 1 ;;'
  echo 'esac'
  echo "exec \"${_k_real_node}\" \"\$@\""
} > "${_k_bin}/node"
chmod +x "${_k_bin}/ln" "${_k_bin}/node"
_k_saved_path="$PATH"
PATH="${_k_bin}:${PATH}"
_mirror_editors "${WORK}/k.log"
PATH="$_k_saved_path"
if _all_copies .claude/skills && _all_copies .cursor/skills; then
  _pass "a failed link: every entry of both mirrors is copied"
else
  _fail "a failed link: every entry of both mirrors is copied: $(cat "${WORK}/k.log")"
fi
if [[ "$(grep -c 'Could not link' "${WORK}/k.log")" == "2" ]] \
  && [[ "$(grep 'Could not link' "${WORK}/k.log" | grep -c '3 of 3')" == "2" ]] \
  && grep -qF 'Could not link 3 of 3 skill package(s) into .claude/skills/' "${WORK}/k.log" \
  && grep -qF 'Could not link 3 of 3 skill package(s) into .cursor/skills/' "${WORK}/k.log"; then
  _pass "a failed link: one warning per mirror with the count"
else
  _fail "a failed link: one warning per mirror with the count: $(cat "${WORK}/k.log")"
fi
if [[ "$(grep 'Could not link' "${WORK}/k.log" | grep -c 'first error: .*stub failure')" == "2" ]]; then
  _pass "a failed link: the warning names the first error"
else
  _fail "a failed link: the warning names the first error: $(cat "${WORK}/k.log")"
fi
if [[ "$(grep -c 'copied after a failed link' "${WORK}/k.log")" == "2" ]] \
  && ! grep -qF 'Link failed for' "${WORK}/k.log"; then
  _pass "a failed link: the summary line keeps the count and there is no warning per entry"
else
  _fail "a failed link: the summary line keeps the count and there is no warning per entry: $(cat "${WORK}/k.log")"
fi

# (d) migration: a symlinked vendored mirror becomes copies, with no backup
# and the framework skills untouched.
_new_framework d
_new_target d
VENDOR_MODE="copy"
mkdir -p "${TARGET_DIR}/.claude/skills" "${TARGET_DIR}/.cursor/skills"
for _name in $SKILL_NAMES; do
  ln -s "${COLLECTIONS_HOME}/.ai/skills/${_name}" "${TARGET_DIR}/.claude/skills/${_name}"
  ln -s "${COLLECTIONS_HOME}/.ai/skills/${_name}" "${TARGET_DIR}/.cursor/skills/${_name}"
done
_mirror_editors "${WORK}/d.log"
if _all_copies .claude/skills && _all_copies .cursor/skills; then
  _pass "migration: symlinked entries are replaced by folders"
else
  _fail "migration: symlinked entries are replaced by folders"
fi
if [[ ! -e "${TARGET_DIR}/.claude/pre-agent-collections-backup" ]] \
  && [[ ! -e "${TARGET_DIR}/.cursor/pre-agent-collections-backup" ]] \
  && ! grep -qF 'Backed up' "${WORK}/d.log"; then
  _pass "migration: links are not backed up"
else
  _fail "migration: links are not backed up"
fi
_fw_count="$(find "${COLLECTIONS_HOME}/.ai/skills" -name SKILL.md | wc -l | tr -d ' ')"
if [[ "$_fw_count" == "3" ]] && [[ -f "${COLLECTIONS_HOME}/.ai/skills/eversis-alpha/references/notes.md" ]]; then
  _pass "migration: every framework skill is still present after the links are removed"
else
  _fail "migration: every framework skill is still present after the links are removed (SKILL.md count ${_fw_count})"
fi

# (e) identical copy → no backup; a differing copy with no manifest → backup
# and one summary warning; a second run with the manifest → no new backup.
_new_framework e
_new_target e
VENDOR_MODE="copy"
mkdir -p "${TARGET_DIR}/.claude/skills"
cp -R "${COLLECTIONS_HOME}/.ai/skills/eversis-alpha" "${TARGET_DIR}/.claude/skills/eversis-alpha"
cp -R "${COLLECTIONS_HOME}/.ai/skills/eversis-beta" "${TARGET_DIR}/.claude/skills/eversis-beta"
echo 'team edit' >> "${TARGET_DIR}/.claude/skills/eversis-beta/SKILL.md"
_mirror_editors "${WORK}/e1.log"
_backup="${TARGET_DIR}/.claude/pre-agent-collections-backup/skills"
if [[ ! -e "${_backup}/eversis-alpha" ]]; then
  _pass "a copy identical to the framework skill is not backed up"
else
  _fail "a copy identical to the framework skill is not backed up"
fi
if grep -qF 'team edit' "${_backup}/eversis-beta/SKILL.md" 2>/dev/null; then
  _pass "a changed copy with no manifest is backed up to .claude/pre-agent-collections-backup/skills/"
else
  _fail "a changed copy with no manifest is backed up to .claude/pre-agent-collections-backup/skills/"
fi
if [[ "$(grep -c 'Backed up' "${WORK}/e1.log")" == "1" ]] \
  && grep -qF 'Backed up 1 entry of .claude/skills/ to .claude/pre-agent-collections-backup/skills/' "${WORK}/e1.log" \
  && grep -qF 'Review, then delete the folder; do not commit it.' "${WORK}/e1.log"; then
  _pass "the backup is reported in one summary line that says review, delete and do not commit"
else
  _fail "the backup is reported in one summary line that says review, delete and do not commit: $(cat "${WORK}/e1.log")"
fi
_before="$(ls "$_backup" | LC_ALL=C sort)"
_mirror_editors "${WORK}/e2.log"
if [[ "$(ls "$_backup" | LC_ALL=C sort)" == "$_before" ]] && ! grep -qF 'Backed up' "${WORK}/e2.log"; then
  _pass "a second run with the manifest backs up nothing new"
else
  _fail "a second run with the manifest backs up nothing new"
fi

# (f) the installer's own outdated copy (matches the manifest, differs from
# the new framework release) is replaced without a backup.
_new_framework f
_new_target f
VENDOR_MODE="copy"
_mirror_editors "${WORK}/f1.log"
echo 'line from a newer framework release' >> "${COLLECTIONS_HOME}/.ai/skills/eversis-beta/SKILL.md"
_mirror_editors "${WORK}/f2.log"
if [[ ! -e "${TARGET_DIR}/.claude/pre-agent-collections-backup" ]] \
  && [[ ! -e "${TARGET_DIR}/.cursor/pre-agent-collections-backup" ]] \
  && grep -qF 'newer framework release' "${TARGET_DIR}/.claude/skills/eversis-beta/SKILL.md"; then
  _pass "an outdated installer copy recorded in the manifest is replaced without a backup"
else
  _fail "an outdated installer copy recorded in the manifest is replaced without a backup"
fi

# (g) a CRLF checkout of an installer copy whose manifest was written from LF
# is not backed up.
_new_framework g
_new_target g
VENDOR_MODE="copy"
_mirror_editors "${WORK}/g1.log"
_to_crlf "${TARGET_DIR}/.claude/skills" "${TARGET_DIR}/.cursor/skills"
_mirror_editors "${WORK}/g2.log"
if [[ ! -e "${TARGET_DIR}/.claude/pre-agent-collections-backup" ]] \
  && [[ ! -e "${TARGET_DIR}/.cursor/pre-agent-collections-backup" ]] \
  && ! grep -qF 'Backed up' "${WORK}/g2.log"; then
  _pass "CRLF versions of installer copies recorded from LF are not backed up"
else
  _fail "CRLF versions of installer copies recorded from LF are not backed up: $(cat "${WORK}/g2.log")"
fi

# (h) committed-mirror check: vendored yes; self-host and local no.
_new_target h
COLLECTIONS_HOME="${WORK}/fw-h"
VENDOR_MODE="copy"
_skills_mirror_is_committed && _h_vendored=0 || _h_vendored=1
COLLECTIONS_HOME="$TARGET_DIR"
_skills_mirror_is_committed && _h_self=0 || _h_self=1
COLLECTIONS_HOME="${WORK}/fw-h"
VENDOR_MODE=""
_skills_mirror_is_committed && _h_local=0 || _h_local=1
if [[ "$_h_vendored" == "0" && "$_h_self" == "1" && "$_h_local" == "1" ]]; then
  _pass "the mirror counts as committed only for a vendored install that is not the framework repo itself"
else
  _fail "the mirror counts as committed only for a vendored install that is not the framework repo itself (vendored ${_h_vendored}, self-host ${_h_self}, local ${_h_local})"
fi

# (i) the typed-symlink warning.
_warn_lines() {
  local out
  out="$(_warn_vendored_typed_symlink 2>&1)"
  if [[ -z "$out" ]]; then echo 0; else printf '%s\n' "$out" | wc -l | tr -d ' '; fi
}
_check_warn() {
  local label="$1" want="$2" got
  got="$(_warn_lines)"
  if [[ "$got" == "$want" ]]; then _pass "$label"; else _fail "$label (got ${got} line(s))"; fi
}
COLLECTIONS_HOME="${WORK}/fw-h"
VENDOR_MODE="copy"
SELECTED_AGENTS="claude,cursor"
ARG_LINK_MODE="symlink"; ARG_LINK_MODE_PASSED="true"
_check_warn "typed --link-mode symlink on a vendored install with Claude and Cursor warns once" 1
SELECTED_AGENTS="cursor"
_check_warn "typed --link-mode symlink on a vendored install with Cursor only warns once" 1
SELECTED_AGENTS="claude,pi"
_check_warn "typed --link-mode symlink on a vendored install with Claude and Pi warns once" 1
SELECTED_AGENTS="claude,cursor"
ARG_LINK_MODE="symlink"; ARG_LINK_MODE_PASSED="false"
_check_warn "a recorded symlink link mode (not typed) does not warn" 0
ARG_LINK_MODE="auto"; ARG_LINK_MODE_PASSED="true"
_check_warn "a typed auto link mode does not warn" 0
ARG_LINK_MODE="copy"; ARG_LINK_MODE_PASSED="true"
_check_warn "a typed copy link mode does not warn" 0
ARG_LINK_MODE="symlink"; ARG_LINK_MODE_PASSED="true"
VENDOR_MODE=""
_check_warn "typed --link-mode symlink on a local install does not warn" 0
VENDOR_MODE="copy"
SELECTED_AGENTS="pi"
_check_warn "typed --link-mode symlink with only Pi selected does not warn" 0
SELECTED_AGENTS="claude,cursor"
ARG_LINK_MODE="auto"; ARG_LINK_MODE_PASSED="false"

# (j) manifests do not change with the line endings of the checkout: build
# the three vendored mirrors from LF files, then turn the framework and the
# mirrors into CRLF files and build again.
_new_framework j
_new_target j
VENDOR_MODE="copy"
SELECTED_AGENTS="claude,cursor,pi"
_mirror_both_and_pi() {
  local log="$1"
  _mirror_editors "$log"
  _link_agent_skills pi .pi/skills 'eversis-rule-*' copy backup >> "$log" 2>&1 \
    || _fail "Pi mirror step failed: $(cat "$log")"
  _write_pi_skills_manifest >> "$log" 2>&1
}
_mirror_both_and_pi "${WORK}/j1.log"
mkdir -p "${WORK}/j-lf"
for _agent in claude cursor pi; do
  cp "${TARGET_DIR}/.agent-collections/${_agent}-skills-mirror.json" "${WORK}/j-lf/${_agent}.json"
done
_to_crlf "${COLLECTIONS_HOME}/.ai/skills" "${TARGET_DIR}/.claude/skills" \
  "${TARGET_DIR}/.cursor/skills" "${TARGET_DIR}/.pi/skills"
_mirror_both_and_pi "${WORK}/j2.log"
_j_same=0
for _agent in claude cursor pi; do
  cmp -s "${WORK}/j-lf/${_agent}.json" "${TARGET_DIR}/.agent-collections/${_agent}-skills-mirror.json" || _j_same=1
done
# Counts CR bytes with tr, not grep: Git for Windows grep strips the CR at
# the end of each line, so grep $'\r' finds none there.
_j_cr="$(tr -cd '\r' < "${TARGET_DIR}/.claude/skills/eversis-alpha/SKILL.md" | wc -c | tr -d ' ')"
if [[ "$_j_same" == "0" && "$_j_cr" -gt 0 ]]; then
  _pass "Claude, Cursor and Pi manifests built from CRLF copies are byte-identical to the LF ones"
else
  _fail "Claude, Cursor and Pi manifests built from CRLF copies are byte-identical to the LF ones"
fi
if [[ ! -e "${TARGET_DIR}/.claude/pre-agent-collections-backup" ]] \
  && [[ ! -e "${TARGET_DIR}/.cursor/pre-agent-collections-backup" ]] \
  && [[ ! -e "${TARGET_DIR}/.pi/pre-agent-collections-backup" ]]; then
  _pass "a CRLF checkout of the same skills backs up nothing"
else
  _fail "a CRLF checkout of the same skills backs up nothing"
fi
SELECTED_AGENTS="claude,cursor"

echo ""

# ---------------------------------------------------------------------------
# 3. Full installer cycle (vendored copy install, --link-mode=symlink)
# ---------------------------------------------------------------------------
echo "full installer cycle"

CYCLE="${WORK}/vendored-cycle"
mkdir -p "$CYCLE"
(cd "$CYCLE" && git init -q)
_git() { git -C "$CYCLE" -c user.name="Skills Mirror Test" -c user.email="skills-mirror-test@example.invalid" -c commit.gpgsign=false "$@"; }
_commit_all() { _git add -A >/dev/null && _git commit -q -m "$1" >/dev/null; }

_install_run() {
  local log="$1"; shift
  env -u AGENT_COLLECTIONS_HOME bash "${ROOT}/scripts/setup-agent-collections.sh" \
    --collections-home "$ROOT" \
    --target "$CYCLE" \
    --non-interactive \
    "$@" > "$log" 2>&1
}

# Mirror and manifest paths that changed since the last commit, except
# install-selection.json (its recordedAt changes on every run).
_mirror_changes() {
  _git status --porcelain -- .claude/skills .cursor/skills .agent-collections \
    | grep -vF '.agent-collections/install-selection.json' || true
}

_cycle_all_copies() {
  local dst entry found=0
  for dst in .claude/skills .cursor/skills; do
    for entry in "${CYCLE}/${dst}"/eversis-*; do
      [[ -e "$entry" || -L "$entry" ]] || continue
      found=$((found + 1))
      [[ -d "$entry" && ! -L "$entry" ]] || return 1
    done
  done
  [[ "$found" -gt 0 ]]
}

INSTALL_LOG="${WORK}/cycle-install.log"
_install_run "$INSTALL_LOG" --vendor=copy --agents=claude,cursor \
  --mcp-servers=eversis-collections --profile=frontend --link-mode=symlink \
  || _fail "vendored copy install with --link-mode=symlink: $(cat "$INSTALL_LOG")"
if _cycle_all_copies; then
  _pass "install: every Claude and Cursor mirror entry is a folder"
else
  _fail "install: every Claude and Cursor mirror entry is a folder"
fi
if [[ "$(grep -c -- '--link-mode symlink applies to local installs only' "$INSTALL_LOG")" == "1" ]]; then
  _pass "install: the typed --link-mode symlink is reported once"
else
  _fail "install: the typed --link-mode symlink is reported once: $(cat "$INSTALL_LOG")"
fi
[[ -f "${CYCLE}/.agent-collections/claude-skills-mirror.json" && -f "${CYCLE}/.agent-collections/cursor-skills-mirror.json" ]] \
  && _pass "install: both mirror manifests are written" \
  || _fail "install: both mirror manifests are written"
_commit_all "install"

UPGRADE_LOG="${WORK}/cycle-upgrade.log"
_install_run "$UPGRADE_LOG" --upgrade --sync || _fail "upgrade after install: $(cat "$UPGRADE_LOG")"
_changes="$(_mirror_changes)"
if [[ -z "$_changes" ]]; then
  _pass "upgrade on the same commit leaves the mirrors and their manifests unchanged"
else
  _fail "upgrade on the same commit leaves the mirrors and their manifests unchanged: ${_changes}"
fi
_cycle_all_copies && _pass "upgrade: every mirror entry is still a folder" \
  || _fail "upgrade: every mirror entry is still a folder"
if node -e '
  const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  process.exit(j.linkMode === "symlink" ? 0 : 1);
' "${CYCLE}/.agent-collections/install-selection.json"; then
  _pass "upgrade: the record keeps linkMode symlink"
else
  _fail "upgrade: the record keeps linkMode symlink"
fi
if grep -qF -- '--link-mode symlink applies to local installs only' "$UPGRADE_LOG"; then
  _fail "upgrade without --link-mode does not print the typed-symlink warning"
else
  _pass "upgrade without --link-mode does not print the typed-symlink warning"
fi
_commit_all "upgrade"

# Migration: the pre-fix macOS / Linux shape (relative symlinks into the
# vendored framework) becomes folders on the next upgrade. In Git Bash a plain
# ln -s copies the folder, so MSYS=winsymlinks:nativestrict asks for a real
# Windows symlink (the shape of a core.symlinks=true clone of a macOS / Linux
# commit); it needs Developer Mode or an elevated shell, otherwise ln fails
# and the migration part is skipped on Windows. The variable has no effect on
# macOS / Linux.
for _dst in .claude/skills .cursor/skills; do
  for _entry in "${CYCLE}/${_dst}"/eversis-*; do
    [[ -e "$_entry" ]] || continue
    _name="$(basename "$_entry")"
    rm -rf "$_entry"
    MSYS=winsymlinks:nativestrict ln -s "../../vendor/agent-collections/.ai/skills/${_name}" "$_entry" 2>/dev/null || true
  done
done
if ! [[ -L "${CYCLE}/.claude/skills/eversis-fine-handoff" && -f "${CYCLE}/.claude/skills/eversis-fine-handoff/SKILL.md" ]]; then
  if [[ "$OS_TYPE" == "windows" ]]; then
    echo "  - migration of a symlinked mirror skipped on Windows (native symlinks need Developer Mode or an elevated shell)"
    echo ""
    echo "  ✅  All ${PASS} skills mirror tests passed."
    exit 0
  fi
  _fail "migration fixture: symlinked mirror entries resolve into the vendored framework"
fi
_commit_all "symlinked mirror (pre-fix shape)"
_skill_count_before="$(find "${CYCLE}/vendor/agent-collections/.ai/skills" -mindepth 2 -maxdepth 2 -name SKILL.md | wc -l | tr -d ' ')"

MIGRATE_LOG="${WORK}/cycle-migrate.log"
_install_run "$MIGRATE_LOG" --upgrade --sync || _fail "upgrade of a symlinked mirror: $(cat "$MIGRATE_LOG")"
_cycle_all_copies && _pass "migration upgrade: symlinked entries are now folders" \
  || _fail "migration upgrade: symlinked entries are now folders"
if [[ ! -e "${CYCLE}/.claude/pre-agent-collections-backup" && ! -e "${CYCLE}/.cursor/pre-agent-collections-backup" ]]; then
  _pass "migration upgrade: no backup folder"
else
  _fail "migration upgrade: no backup folder"
fi
_skill_count_after="$(find "${CYCLE}/vendor/agent-collections/.ai/skills" -mindepth 2 -maxdepth 2 -name SKILL.md | wc -l | tr -d ' ')"
_vendor_changes="$(_git status --porcelain -- vendor/agent-collections)"
if [[ "$_skill_count_after" == "$_skill_count_before" && -z "$_vendor_changes" ]]; then
  _pass "migration upgrade: the vendored framework is untouched (${_skill_count_after} skills)"
else
  _fail "migration upgrade: the vendored framework is untouched (before ${_skill_count_before}, after ${_skill_count_after}, changes: ${_vendor_changes})"
fi
_commit_all "migrated mirror"

AFTER_LOG="${WORK}/cycle-after-migrate.log"
_install_run "$AFTER_LOG" --upgrade --sync || _fail "upgrade after the migration: $(cat "$AFTER_LOG")"
_changes="$(_mirror_changes)"
if [[ -z "$_changes" ]]; then
  _pass "upgrade after the migration leaves the mirrors and their manifests unchanged"
else
  _fail "upgrade after the migration leaves the mirrors and their manifests unchanged: ${_changes}"
fi

echo ""
echo "  ✅  All ${PASS} skills mirror tests passed."
