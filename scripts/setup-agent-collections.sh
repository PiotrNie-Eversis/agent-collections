#!/usr/bin/env bash
# setup-agent-collections.sh — install Agent Collections into a consumer project.
#
# Usage:
#   bash scripts/setup-agent-collections.sh [OPTIONS]
#
# Options:
#   --build-mcp               Force rebuild of the MCP server's Docker image
#                             (docker compose build). Without this flag, build still
#                             runs when the image doesn't exist yet. Does not control
#                             the interactive MCP wizard.
#   --collections-home DIR    Path to agent-collections checkout.
#                             Overrides AGENT_COLLECTIONS_HOME env var and OS default.
#                             Prefer this (or a prior export) over bare
#                             $AGENT_COLLECTIONS_HOME/scripts/... when env may be unset.
#   --target DIR              Target project directory.
#                             Default: interactive (git root vs cwd) or git root.
#   --vendor submodule|copy   Vendor the framework into this repository.
#                             Default: local (framework lives outside repo).
#                             EOG default recommendation: submodule.
#   --link-mode auto|symlink|copy
#                             How to materialise generated adapter outputs.
#                             auto = symlink on Unix, copy on Windows (default).
#                             symlink on Windows = directory junctions (absolute target, local NTFS volume).
#   --sync                    Re-run and refresh framework-managed surfaces. When
#                             .agent-collections/install-selection.json exists it is
#                             reused per field (same contract as --upgrade).
#   --upgrade                 Reuse .agent-collections/install-selection.json (fail-safe).
#                             Per field: --agents / --mcp-servers / --profile /
#                             --vendor / --link-mode replace the recorded value; an
#                             omitted flag keeps it. Without --mcp-servers, MCP
#                             entries already in .cursor/mcp.json / .mcp.json
#                             (and .pi/mcp.json for Pi) are
#                             kept unchanged (only eversis-collections is
#                             regenerated); agents with framework-generated files on
#                             disk are kept. Pass --mcp-servers / --agents to refresh
#                             or deselect.
#                             Stops (exit 1, nothing written) when --agents is
#                             omitted, pi is not selected and .pi/ holds a Pi setup
#                             the framework did not generate (hand port); re-run with
#                             --agents <current>,pi to migrate or --agents <current>
#                             to keep Pi out. That explicit --agents without pi
#                             is recorded ("deselectedAgents": ["pi"] in
#                             install-selection.json) when Pi was in the record or
#                             in .pi/, so later runs without --agents do not stop,
#                             keep Pi out and remove only generated Pi files;
#                             --agents <current>,pi migrates and clears it.
#                             The same stop runs on every run without --agents,
#                             not only --upgrade / --sync: a first install
#                             (--non-interactive, non-TTY or the TTY wizard,
#                             which then does not start), a --sync without a
#                             record and a plain re-run. Without a loaded record
#                             the commands are --sync --non-interactive
#                             --agents <current>,pi / --agents <current> plus the
#                             typed --mcp-servers, --profile, --vendor and
#                             --link-mode (without --sync when the record on disk
#                             is invalid); a record on disk that lists pi in
#                             agents does not stop.
#                             A legacy Pi generator
#                             (scripts/gen-pi-adapter.mjs, scripts/pi-rule-map.yaml,
#                             sync:agents scripts) is reported, never run or removed.
#   --non-interactive         Skip all prompts; use defaults / flags.
#   --force                   Allow setup even when COLLECTIONS_HOME looks incomplete.
#   --gitignore-agent-artifacts
#                             Local mode only: gitignore docs/specs/*/ and docs/context/*/.
#   --mcp-servers LIST        Comma-separated MCP server ids (non-interactive).
#   --agents LIST             Comma-separated agent adapters: cursor,claude,opencode,pi
#                             (opencode is placeholder-only). pi installs the Pi
#                             coding agent surfaces (.pi/) in an isolated stage: a
#                             Pi failure keeps the other agents' output, omits pi
#                             from the recorded selection and exits 1 at the end.
#                             A list without pi, in a project that had Pi, is
#                             remembered as a Pi deselect (see --upgrade).
#                             Omitting --agents in a project whose .pi/ holds a
#                             hand port stops the run on a first install too
#                             (see --upgrade).
#   --profile NAME            Domain profile: frontend | backend | fullstack
#   --ssot-source URL         GitLab domain-context project to seed docs/context/global/
#                             from (git subtree add, best-effort — never blocks install).
#                             On --upgrade/--sync: omit to keep the recorded URL in
#                             install-selection.json; pass an empty value
#                             (--ssot-source "" or --ssot-source=) to clear it.
#   --ssot-branch NAME        Branch of --ssot-source to seed from. Default: main.
#   --project-name NAME       Name of docs/context/<NAME>/ (kebab-cased). Default:
#                             SSOT_PROJECT_SLUG env, else the recorded
#                             ssot.projectContextPath, else the main worktree's
#                             name when the target is a linked git worktree, else
#                             the target folder name. On --upgrade/--sync a passed
#                             value replaces the recorded path; omit it to keep it.
#   --confluence-space-key KEY
#                             Optional. Records a Confluence space key for the
#                             one-time AS-IS import (eversis-import-confluence-knowledge
#                             skill, run manually afterward — the installer itself never
#                             calls Confluence). Omitting this never blocks install.
#   --doctor                  Read-only health check of an existing install, then
#                             exit: Node version, the framework home, the selected
#                             agents, the Claude / Cursor skills mirrors and, with
#                             Claude selected, the spec artifact hook (settings
#                             entry, launcher, launcher --self-test). Never clones,
#                             fetches, links, syncs or writes. Prints one line per
#                             check; exit 0 when every check passes, 1 otherwise.
#                             Honours --target and --agents; other flags are ignored.
#   --help                    Show this help and exit.
#
# Environment variables:
#   AGENT_COLLECTIONS_HOME      Canonical path to agent-collections checkout.
#   AGENT_COLLECTIONS_REPO_URL  Git URL to clone from (default: upstream GitHub repo).
#   SSOT_PROJECT_SLUG           Name of docs/context/<NAME>/ (kebab-cased) when
#                               --project-name is not passed (kept for compatibility;
#                               the flag wins). Like the flag, it replaces the
#                               recorded ssot.projectContextPath.
#
# Examples:
#   bash /path/to/agent-collections/scripts/setup-agent-collections.sh \
#     --collections-home /path/to/agent-collections \
#     --non-interactive --agents=cursor --mcp-servers=eversis-collections \
#     --profile=fullstack
#
#   export AGENT_COLLECTIONS_HOME=~/src/agent-collections
#   bash "$AGENT_COLLECTIONS_HOME/scripts/setup-agent-collections.sh" \
#     --vendor submodule
#
#   bash "$AGENT_COLLECTIONS_HOME/scripts/setup-agent-collections.sh" --upgrade --sync
#
#   bash "$AGENT_COLLECTIONS_HOME/scripts/setup-agent-collections.sh" --doctor
#
# Interactive installs prompt for agents, domain profile, and MCP servers on a TTY
# (no --build-mcp required for the MCP checklist).

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIB_DIR="${SCRIPT_DIR}/lib/setup-agent-collections"

ARG_BUILD_MCP="false"
ARG_COLLECTIONS_HOME=""
ARG_TARGET=""
ARG_VENDOR=""
ARG_VENDOR_PASSED="false"
ARG_LINK_MODE="auto"
ARG_LINK_MODE_PASSED="false"
ARG_SYNC="false"
ARG_UPGRADE="false"
ARG_NON_INTERACTIVE="false"
ARG_FORCE="false"
ARG_GITIGNORE_AGENT_ARTIFACTS="false"
ARG_MCP_SERVERS=""
ARG_AGENTS=""
ARG_PROFILE=""
ARG_SSOT_SOURCE=""
ARG_SSOT_SOURCE_PASSED="false"
ARG_SSOT_BRANCH="main"
ARG_CONFLUENCE_SPACE_KEY=""
ARG_CONFLUENCE_SPACE_KEY_PASSED="false"
ARG_PROJECT_NAME=""
ARG_PROJECT_NAME_PASSED="false"
ARG_DOCTOR="false"
# Set to "true" only by load_selection_or_fail (record reused, no --mcp-servers);
# start from "false" so a stray value in the caller's env never turns a fresh
# install into preserve mode.
MCP_PRESERVE_EXISTING="false"
# Set to "true" only by load_selection_or_fail (install-selection.json reused);
# the "Recovery:" hint then repeats only the flags the person typed. Start from
# "false" so a stray value in the caller's env never counts as a reused record.
SELECTION_FROM_RECORD="false"
# Explicit Pi deselect (install-selection.json "deselectedAgents"). All four
# start from "false" so a stray value in the caller's env never skips the
# hand-ported Pi stop or records a deselect:
#   RECORDED_PI_DESELECTED — the record at the start of the run lists pi in
#     deselectedAgents (load_selection_or_fail, or snapshot_pi_deselect_inputs
#     when the record was not loaded);
#   RECORDED_PI_SELECTED — a record that was not loaded lists pi in agents
#     (snapshot_pi_deselect_inputs); the hand-ported Pi stop then skips;
#   PI_CONTENT_AT_START — .pi/ held Pi content, or the record listed pi, before
#     any write (snapshot_pi_deselect_inputs);
#   PI_DESELECTED — what write_install_selection records (decide_pi_deselect).
RECORDED_PI_DESELECTED="false"
RECORDED_PI_SELECTED="false"
PI_CONTENT_AT_START="false"
PI_DESELECTED="false"

export ARG_BUILD_MCP ARG_COLLECTIONS_HOME ARG_TARGET ARG_VENDOR ARG_VENDOR_PASSED \
       ARG_LINK_MODE ARG_LINK_MODE_PASSED \
       ARG_SYNC ARG_UPGRADE ARG_NON_INTERACTIVE ARG_FORCE \
       ARG_GITIGNORE_AGENT_ARTIFACTS ARG_MCP_SERVERS ARG_AGENTS ARG_PROFILE \
       ARG_SSOT_SOURCE ARG_SSOT_SOURCE_PASSED ARG_SSOT_BRANCH \
       ARG_CONFLUENCE_SPACE_KEY ARG_CONFLUENCE_SPACE_KEY_PASSED \
       ARG_PROJECT_NAME ARG_PROJECT_NAME_PASSED ARG_DOCTOR \
       MCP_PRESERVE_EXISTING SELECTION_FROM_RECORD \
       RECORDED_PI_DESELECTED PI_CONTENT_AT_START PI_DESELECTED \
       SETUP_SCRIPT_DIR="${SCRIPT_DIR}" LIB_DIR="${LIB_DIR}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --build-mcp) ARG_BUILD_MCP="true"; shift ;;
    --collections-home)
      [[ $# -lt 2 ]] && { echo "ERROR: --collections-home requires a value" >&2; exit 1; }
      ARG_COLLECTIONS_HOME="$2"; shift 2 ;;
    --collections-home=*) ARG_COLLECTIONS_HOME="${1#*=}"; shift ;;
    --target)
      [[ $# -lt 2 ]] && { echo "ERROR: --target requires a value" >&2; exit 1; }
      ARG_TARGET="$2"; shift 2 ;;
    --target=*) ARG_TARGET="${1#*=}"; shift ;;
    --vendor)
      ARG_VENDOR_PASSED="true"
      if [[ $# -ge 2 ]] && [[ "$2" != --* ]]; then
        ARG_VENDOR="$2"; shift 2
      else
        ARG_VENDOR="true"; shift
      fi ;;
    --vendor=*) ARG_VENDOR="${1#*=}"; ARG_VENDOR_PASSED="true"; shift ;;
    --link-mode)
      [[ $# -lt 2 ]] && { echo "ERROR: --link-mode requires a value" >&2; exit 1; }
      ARG_LINK_MODE="$2"; ARG_LINK_MODE_PASSED="true"; shift 2 ;;
    --link-mode=*) ARG_LINK_MODE="${1#*=}"; ARG_LINK_MODE_PASSED="true"; shift ;;
    --sync) ARG_SYNC="true"; shift ;;
    --upgrade) ARG_UPGRADE="true"; shift ;;
    --non-interactive) ARG_NON_INTERACTIVE="true"; shift ;;
    --force) ARG_FORCE="true"; shift ;;
    --gitignore-agent-artifacts) ARG_GITIGNORE_AGENT_ARTIFACTS="true"; shift ;;
    --mcp-servers)
      [[ $# -lt 2 ]] && { echo "ERROR: --mcp-servers requires a value" >&2; exit 1; }
      ARG_MCP_SERVERS="$2"; shift 2 ;;
    --mcp-servers=*) ARG_MCP_SERVERS="${1#*=}"; shift ;;
    --agents)
      [[ $# -lt 2 ]] && { echo "ERROR: --agents requires a value" >&2; exit 1; }
      ARG_AGENTS="$2"; shift 2 ;;
    --agents=*) ARG_AGENTS="${1#*=}"; shift ;;
    --profile)
      [[ $# -lt 2 ]] && { echo "ERROR: --profile requires a value" >&2; exit 1; }
      ARG_PROFILE="$2"; shift 2 ;;
    --profile=*) ARG_PROFILE="${1#*=}"; shift ;;
    --ssot-source)
      [[ $# -lt 2 ]] && { echo "ERROR: --ssot-source requires a value" >&2; exit 1; }
      ARG_SSOT_SOURCE="$2"
      ARG_SSOT_SOURCE_PASSED="true"
      shift 2 ;;
    --ssot-source=*)
      ARG_SSOT_SOURCE="${1#*=}"
      ARG_SSOT_SOURCE_PASSED="true"
      shift ;;
    --ssot-branch)
      [[ $# -lt 2 ]] && { echo "ERROR: --ssot-branch requires a value" >&2; exit 1; }
      ARG_SSOT_BRANCH="$2"; shift 2 ;;
    --ssot-branch=*) ARG_SSOT_BRANCH="${1#*=}"; shift ;;
    --confluence-space-key)
      [[ $# -lt 2 ]] && { echo "ERROR: --confluence-space-key requires a value" >&2; exit 1; }
      ARG_CONFLUENCE_SPACE_KEY="$2"
      ARG_CONFLUENCE_SPACE_KEY_PASSED="true"
      shift 2 ;;
    --confluence-space-key=*)
      ARG_CONFLUENCE_SPACE_KEY="${1#*=}"
      ARG_CONFLUENCE_SPACE_KEY_PASSED="true"
      shift ;;
    --project-name)
      [[ $# -lt 2 ]] && { echo "ERROR: --project-name requires a value" >&2; exit 1; }
      ARG_PROJECT_NAME="$2"
      ARG_PROJECT_NAME_PASSED="true"
      shift 2 ;;
    --project-name=*)
      ARG_PROJECT_NAME="${1#*=}"
      ARG_PROJECT_NAME_PASSED="true"
      shift ;;
    --doctor) ARG_DOCTOR="true"; shift ;;
    --help|-h)
      awk '/^# setup-agent-collections.sh/,/^[^#]/ { if ($0 ~ /^#/) { sub(/^# ?/, ""); print } }' "$0"
      exit 0 ;;
    *)
      echo "ERROR: Unknown option: $1" >&2
      echo "Run with --help for usage." >&2
      exit 1 ;;
  esac
done

case "$ARG_LINK_MODE" in
  auto|symlink|copy) : ;;
  *) echo "ERROR: --link-mode must be auto, symlink, or copy (got: '${ARG_LINK_MODE}')" >&2; exit 1 ;;
esac

if [[ -n "$ARG_VENDOR" ]] && [[ "$ARG_VENDOR" != "true" ]]; then
  case "$ARG_VENDOR" in
    submodule|copy) : ;;
    *) echo "ERROR: --vendor must be 'submodule' or 'copy' (got: '${ARG_VENDOR}')" >&2; exit 1 ;;
  esac
fi

# shellcheck source=lib/setup-agent-collections/common.sh
source "${LIB_DIR}/common.sh"
# shellcheck source=lib/setup-agent-collections/paths.sh
source "${LIB_DIR}/paths.sh"
# shellcheck source=lib/setup-agent-collections/git-target.sh
source "${LIB_DIR}/git-target.sh"
# shellcheck source=lib/setup-agent-collections/build-mcp.sh
source "${LIB_DIR}/build-mcp.sh"
# shellcheck source=lib/setup-agent-collections/vendor.sh
source "${LIB_DIR}/vendor.sh"
# shellcheck source=lib/setup-agent-collections/agents.sh
source "${LIB_DIR}/agents.sh"
# shellcheck source=lib/setup-agent-collections/profile.sh
source "${LIB_DIR}/profile.sh"
# shellcheck source=lib/setup-agent-collections/link-framework.sh
source "${LIB_DIR}/link-framework.sh"
# shellcheck source=lib/setup-agent-collections/legacy-pi.sh
source "${LIB_DIR}/legacy-pi.sh"
# shellcheck source=lib/setup-agent-collections/vendor-sync-skew.sh
source "${LIB_DIR}/vendor-sync-skew.sh"
# shellcheck source=lib/setup-agent-collections/mcp-prompt.sh
source "${LIB_DIR}/mcp-prompt.sh"
# shellcheck source=lib/setup-agent-collections/mcp-merge.sh
source "${LIB_DIR}/mcp-merge.sh"
# shellcheck source=lib/setup-agent-collections/mcp-user-overlap.sh
source "${LIB_DIR}/mcp-user-overlap.sh"
# shellcheck source=lib/setup-agent-collections/gitignore.sh
source "${LIB_DIR}/gitignore.sh"
# shellcheck source=lib/setup-agent-collections/ignore-triad.sh
source "${LIB_DIR}/ignore-triad.sh"
# shellcheck source=lib/setup-agent-collections/claude-settings-merge.sh
source "${LIB_DIR}/claude-settings-merge.sh"
# shellcheck source=lib/setup-agent-collections/scaffolding.sh
source "${LIB_DIR}/scaffolding.sh"
# shellcheck source=lib/setup-agent-collections/ssot.sh
source "${LIB_DIR}/ssot.sh"
# shellcheck source=lib/setup-agent-collections/selection.sh
source "${LIB_DIR}/selection.sh"
# shellcheck source=lib/setup-agent-collections/upgrade.sh
source "${LIB_DIR}/upgrade.sh"
# shellcheck source=lib/setup-agent-collections/area-scope.sh
source "${LIB_DIR}/area-scope.sh"
# shellcheck source=lib/setup-agent-collections/summary.sh
source "${LIB_DIR}/summary.sh"
# shellcheck source=lib/setup-agent-collections/doctor.sh
source "${LIB_DIR}/doctor.sh"

# --project-name must leave a usable folder name once kebab-cased (ssot.sh).
if [[ "$ARG_PROJECT_NAME_PASSED" == "true" ]] && [[ -z "$(_ssot_kebab "$ARG_PROJECT_NAME")" ]]; then
  die "--project-name needs a name with at least one letter or digit (got: '${ARG_PROJECT_NAME}')."
fi

COMPLETED_STEPS=()
FAILED_STEPS=()
record_ok() { COMPLETED_STEPS+=("$1"); }
record_fail() { FAILED_STEPS+=("$1"); }

log_info "Starting agent-collections setup …"
detect_os

# Read-only health check branch goes here: it runs right after detect_os and
# before require_node_version, so it reports an unsupported Node (without
# dying) and never reaches the steps below that clone, fetch or write.
# run_doctor never dies; its return value is the exit code.
if [[ "$ARG_DOCTOR" == "true" ]]; then
  if run_doctor; then
    exit 0
  fi
  exit 1
fi

# Node version gate: before resolve_collections_home, the selection replay,
# vendor setup, the MCP build and every other step that runs Node. Without it
# an old Node fails to parse adapters/sync.mjs and the vendor flag probes
# misreport that as a stale vendor pin.
require_node_version

resolve_collections_home
ensure_framework_checkout
INSTALLER_FRAMEWORK_HOME="$(cd "${COLLECTIONS_HOME}" && pwd)"
export INSTALLER_FRAMEWORK_HOME
resolve_target_dir

_script_repo_root="$(cd "${SCRIPT_DIR}/.." && pwd)"
_resolved_target="$(cd "${TARGET_DIR}" && pwd)"
if [[ "$_resolved_target" == "$_script_repo_root" ]]; then
  die "Target directory is the agent-collections source repo (${_script_repo_root}).
  Run from your consumer project, or pass --target ~/your-project."
fi
unset _script_repo_root _resolved_target

# Upgrade path: load selection first (fail-safe). --sync reuses an existing
# record too; explicit --agents / --mcp-servers / --profile override it per
# field inside load_selection_or_fail (omitted flag = recorded value).
if [[ "$ARG_UPGRADE" == "true" ]] || { [[ "$ARG_SYNC" == "true" ]] && [[ -f "${TARGET_DIR}/.agent-collections/install-selection.json" ]]; }; then
  load_selection_or_fail
fi
# Read-only snapshot of Pi content and of the record (fresh installs too), for
# decide_pi_deselect and the hand-ported Pi stop below. It must run before
# run_vendor_setup (the first write) and run_pi_stage (the Pi deselect prune),
# or the evidence is already gone.
snapshot_pi_deselect_inputs
# A hand-ported .pi/ with pi unselected and no --agents stops here, on every
# run (first install and --sync without a record too), before run_vendor_setup
# or anything else writes under TARGET_DIR and before resolve_agents_selection,
# so the TTY wizard never starts. It needs the snapshot above: without a loaded
# record, the recorded Pi deselect / selection come from it.
check_pi_hand_port_or_stop
# Warn-only (fresh installs too): a legacy Pi generator would undo this install.
report_legacy_pi_generator

run_vendor_setup || { record_fail "vendor"; _print_partial_fail; exit 1; }
record_ok "vendor"

resolve_agents_selection
# What the record says about an explicit Pi deselect; re-checked before
# write_install_selection, once the Pi stage result is known.
decide_pi_deselect
resolve_domain_profile

maybe_build_mcp "$COLLECTIONS_HOME" || { record_fail "build-mcp"; _print_partial_fail; exit 1; }
record_ok "build-mcp"

link_framework_files || { record_fail "link-framework"; _print_partial_fail; exit 1; }
record_ok "link-framework"

# Pi stage: generation, .pi/skills/ mirror and Pi deselect pruning run
# isolated. A Pi failure sets PI_STAGE_FAILED (SELECTED_AGENTS is never
# edited — an empty list would fall back to cursor). Pi-only → stop here with
# exit 1; otherwise the other agents continue and the run exits 1 at the end.
if ! run_pi_stage; then
  if _pi_only_selected; then
    _print_partial_fail
    exit 1
  fi
fi

apply_domain_profile || { record_fail "domain-profile"; _print_partial_fail; exit 1; }
record_ok "domain-profile"

apply_area_scope || { record_fail "area-scope"; _print_partial_fail; exit 1; }
record_ok "area-scope"

_resolve_mcp_selection
merge_mcp_json || { record_fail "mcp-merge"; _print_partial_fail; exit 1; }
record_ok "mcp-merge"
# The .pi/mcp.json merge (inside merge_mcp_json) is the last Pi step: a failure
# there is a Pi failure, not an mcp-merge one.
if _pi_selected; then
  if [[ "${PI_STAGE_FAILED:-false}" == "true" ]]; then
    if _pi_only_selected; then
      _print_partial_fail
      exit 1
    fi
  else
    record_ok "pi"
  fi
fi

manage_gitignore
merge_ignore_triad || true
record_ok "ignore"

merge_claude_settings || { record_fail "claude-settings"; _print_partial_fail; exit 1; }
record_ok "claude-settings"

scaffold_project
record_ok "scaffold"

scaffold_ssot_project
seed_ssot_global
note_confluence_space_key
record_ok "ssot"

# A Pi stage that failed after the first decision never records a deselect.
decide_pi_deselect
write_install_selection || { record_fail "selection"; _print_partial_fail; exit 1; }
record_ok "selection"

print_summary
_print_partial_fail  # no-op if empty failures
if [[ "${PI_STAGE_FAILED:-false}" == "true" ]]; then
  log_error "Finished with a Pi failure (${PI_STAGE_FAILURE_REASON}) — other agents were installed; exiting 1."
  exit 1
fi
log_ok "Done."
