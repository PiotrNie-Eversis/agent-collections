## Purpose

`.agent-collections/` is the **consumer install record directory** created by `scripts/setup-agent-collections.sh`. It is intentional (not leftover from Cursor Collections). Upgrade / sync **reads** this directory so re-runs can reuse agents, MCP servers, profile, and vendor mode without re-prompting.

Primary file:

```text
.agent-collections/install-selection.json
```

Related helper files may also appear (for example `domain-profile.txt`, `area-profile.txt`, `framework-home.txt`, `pi-skills-mirror.json`, `claude-skills-mirror.json` and `cursor-skills-mirror.json`). They are small install hints — not the framework SSOT (SSOT remains under `AGENT_COLLECTIONS_HOME/.ai/` or `vendor/agent-collections/.ai/`).

- `framework-home.txt` — local mode only: the absolute framework path on this machine (gitignored). Vendor `submodule` / `copy` installs do not write it and remove an old copy.
- `pi-skills-mirror.json` — Pi only: a content hash for each `.pi/skills/eversis-*` entry the installer copied, so a later run can tell its own outdated copy from a hand-edited one.
- `claude-skills-mirror.json` / `cursor-skills-mirror.json` — vendored installs only (`submodule` / `copy`): the same content hashes for the copied `.claude/skills/eversis-*` / `.cursor/skills/eversis-*` entries. Commit them with the mirror; a local install removes a leftover one. Every skills manifest hashes text files with CRLF read as LF, so it is the same on Windows, macOS and Linux.

## Schema (Q3)

| Field | Type | Description |
|-------|------|-------------|
| `frameworkVersion` | string | SemVer from framework `package.json` at install time |
| `agents` | string[] | Selected adapters: `cursor`, `claude`, `opencode`, `pi` |
| `mcpServers` | string[] | Selected MCP server ids from catalog |
| `domainProfile` | string | `frontend` \| `backend` \| `fullstack` |
| `vendorMode` | string | `local` \| `submodule` \| `copy` |
| `linkMode` | string | Effective link mode (`auto` resolved to `symlink`/`copy`), applied to the skills mirrors of local installs. Vendored installs (`submodule` / `copy`) copy every skills mirror whatever it says; the value is still recorded and carried forward |
| `recordedAt` | string | ISO-8601 timestamp (optional helper) |
| `deselectedAgents` | string[] | Optional. Agents the person explicitly dropped and wants kept out; only `pi` is written today. Written only when non-empty, so records of projects that never dropped Pi have no such key. Older installers ignore it |
| `ssot.externalSsotRepo` | string \| null | GitLab `domain-context` project URL, or `null` when this project does not participate in a shared domain-context SSOT (see `global-domain-context-ssot.research.md`) |
| `ssot.projectContextPath` | string | Project-level domain-knowledge path, default `docs/context/<project>/` |
| `ssot.globalContextPath` | string | Subtree-pull target for `externalSsotRepo`, default `docs/context/global/` — a dedicated sibling directory, never nested inside `projectContextPath`, so `git subtree` never shares a prefix with natively-committed files (`README.md`, other `docs/context/<project>/` folders) |
| `ssot.confluenceSpaceKey` | string \| null | Optional. Recorded for the one-time AS-IS import (`eversis-import-confluence-knowledge` skill, run manually) — omitting it never blocks install (empty-start mode) |

### Required environment for domain-context promotion

When `ssot.externalSsotRepo` is set, the knowledge-promotion skill (`eversis-promote-domain-knowledge`) writes to that GitLab project through the REST API (Branches → Commits → Merge Requests), not a local checkout. It expects a `GITLAB_TOKEN` environment variable with `api` scope and write access to `externalSsotRepo` to be available in the agent's execution environment. Provisioning that token (how it reaches a developer's machine or CI runner) is a team/organization responsibility — the installer never generates, stores, or requests it.

## Rules

- Project-owned-ish: upgrade/sync **reads** this file; does not delete it.
- `--upgrade` / `--sync` **reuse** `ssot.externalSsotRepo` and `ssot.confluenceSpaceKey` unless the matching CLI flag is passed. Empty `--ssot-source` (`""` or `--ssot-source=`) **clears** `externalSsotRepo` to `null`. Omitting `--ssot-source` must not wipe a recorded URL.
- The same per-field override applies to `agents`, `mcpServers`, `domainProfile`, `vendorMode` and `linkMode` on `--upgrade`, and on `--sync` whenever this file exists: `--agents` / `--mcp-servers` / `--profile` / `--vendor` / `--link-mode` **replace** the recorded value (list values are space-stripped); an omitted flag **keeps** it. An explicit empty `--vendor=` (or `--vendor ""`) is an override too: it switches a recorded `submodule` / `copy` install to `local` mode.
- The record is the **explicit choice**, not an inventory of disk. Without `--agents`, adapters with framework-generated (marker-bearing) files already in the project are kept and recorded; a hand-written `CLAUDE.md` is not evidence. Without `--mcp-servers`, MCP entries already present in `.cursor/mcp.json` / `.mcp.json` are **preserved** in place (only `eversis-collections` is regenerated) but are **not** written back to `mcpServers`.
- Deselection or re-templating of MCP servers requires an explicit `--mcp-servers` list; deselecting an adapter requires an explicit `--agents` list.
- `deselectedAgents`: an explicit `--agents` list without `pi` records `pi` when Pi was in the record (`agents` or `deselectedAgents`) or `.pi/` held Pi content at the start of the run; a fresh `--agents` without `pi` in a project with no Pi records nothing. An effective selection that contains `pi` (an explicit `--agents …,pi`, or a generated Pi setup kept on upgrade) clears it. Without `--agents` the recorded value is kept. A failed Pi stage never records it. While `pi` is recorded, a run without `--agents` does not stop on a hand-ported `.pi/` and removes only marker-bearing generated Pi files.
- `linkMode` governs the `.claude/skills/` and `.cursor/skills/` mirrors in local installs only. In a vendored install (`vendorMode` `submodule` or `copy`, not the framework repository itself) those mirrors are always copies, like `.pi/skills/`, so the committed mirror is the same on every OS; the recorded `linkMode` keeps its value, and a typed `--link-mode symlink` is recorded as usual and adds one warning when Claude Code or Cursor is selected.
- Missing or corrupt file → upgrade **fails** with wizard instructions (no invented multi-agent install).
- See README Upgrade contract for operational CLI (`--upgrade` / `--sync`).
