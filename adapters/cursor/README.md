# Cursor adapter

Generates Cursor packaging from Agent Collections core:

- `.cursor/rules/*.mdc` from `.ai/rules` via [`rule-map.yaml`](./rule-map.yaml)
- Thin `.cursor/commands/eversis-*.md` slash shims from `.ai/prompts/{public,internal}/`

## Run (from repository root)

Prefer regenerating **all** shipped adapters after core / map / prompt changes:

```bash
node adapters/sync.mjs
# or: npm run sync:adapters
```

Cursor only:

```bash
node adapters/cursor/generate.mjs
```

Optional output root (keeps `.cursor/rules/…` and `.cursor/commands/…` under the given directory):

```bash
node adapters/cursor/generate.mjs --out /path/to/out
```

Re-run after core, map, or prompt Executable-section changes. **Do not hand-edit** generated `.mdc` or generated command bodies — they are overwritten on the next run.

## Generated rule ids

| id | Packaging |
|----|-----------|
| `eversis-agent-core` | always-on |
| `eversis-testing-and-terminal` | always-on |
| `eversis-accessibility` | glob-scoped |
| `eversis-engineering-manager` | attach-only |
| `eversis-code-reviewer` | attach-only |
| `eversis-fine-handoff` | attach-only |
| `eversis-spec-driven-development` | attach-only |

Source of packaging metadata: [`rule-map.yaml`](./rule-map.yaml). Mapping contract: [`docs/architecture/adapter-mapping.md`](../../docs/architecture/adapter-mapping.md).

## Slash commands

| Item | Detail |
|------|--------|
| Discovery | All `eversis-*.md` under `.ai/prompts/public/` and `.ai/prompts/internal/` |
| Output | `.cursor/commands/<id>.md` |
| Shape (HYBRID) | First plain paragraph = `prompt_description` (slash menu summary); SSOT pointer; embed `## Executable prompt…` when present; GENERATED marker at **end** of file |
| Deny list | [`command-deny.yaml`](./command-deny.yaml) — ids listed there are not emitted |
| Orphans | Generated `eversis-*.md` under `.cursor/commands/` not in inventory are removed on sync |
| Drift check | Included in `npm run sync:adapters:check` |

Stable prompt id under `.ai/prompts/` remains SSOT. Claude Code does **not** consume `.cursor/commands/` (separate channel; the Claude adapter emits its own slash commands to `.claude/commands/`, see [`adapters/claude/README.md`](../claude/README.md)).

**Continuity:** `/eversis-implement` embeds same-session Review → Fine; `/eversis-review` is optional standalone (see `AGENTS.md` Channel notes).

## Role subagents (read from `.claude/agents/`)

This adapter writes no agent files (`.cursor/agents/` is not emitted). Cursor also reads the role subagents the Claude adapter generates in `.claude/agents/` (`eversis-context-engineer`, `eversis-architect`, `eversis-plan-reviewer`, `eversis-code-reviewer`; see [`adapters/claude/README.md`](../claude/README.md) "Generated agents"). Cursor ignores Claude Code's `tools` allow-list and reads `readonly` instead, so the Code Reviewer carries `readonly: true`. The Plan Reviewer sets no `readonly`, because it writes its report: in Cursor its limit to `*.plan-review.md` is an instruction in the agent body only. Whether Cursor runs the agent-file `hooks` block (the Claude Code guard `.claude/hooks/eversis-plan-review-guard.cjs`) is unverified, so treat the limit as not enforced in Cursor. In a Cursor-only install there is no Plan Reviewer agent file; the Engineering Manager runs the plan review prompt itself as a fallback, possibly in the same session, and says so at the plan gate.

## Research gate guard

The research gate guard is **not enforced** in Cursor. This adapter writes no `.cursor/hooks.json` entry and no `.cursor/hooks/` files, so Cursor does not stop a plan write while the research gate of its task is open.

No hand-check fact failed: the check on a real Cursor build was not run. The Cursor hook facts the guard needs are therefore unproven:

- which field of the hook input carries the file path of a write;
- whether every kind of file edit arrives as a `Write`;
- whether exit code 2 blocks the write and the message reaches the agent;
- which field carries the project root.

Cursor's documentation says it can also load Claude Code hooks from `.claude/settings.json` as "third-party hooks". In an install with both Claude Code and Cursor, that file holds the guard entry, so Cursor might run the Claude Code guard too. Whether this is on by default, and what the guard does with Cursor's input, is unverified: do not count it as enforcement in Cursor.

The Engineering Manager's gate rules still apply in Cursor: research is approved by the person before the plan starts, as an instruction only. Claude Code and Pi enforce the guard with the same rules: see "Research gate guard" in [`adapters/claude/README.md`](../claude/README.md) and "Research gate" in [`adapters/pi/README.md`](../pi/README.md).

## Exceptions (not generated)

| Path | Reason |
|------|--------|
| `.cursor/rules/eversis-project-stack.mdc` | **Consumer-owned** — never overwrite without opt-in (see the installer README) |
| `.cursor/skills/` | Not emitted by this generator — `adapters/sync.mjs` refreshes relative symlinks to `.ai/skills/eversis-*` in the framework root only; consumers use the installer |
| `.cursor/prompts/` | Outside Cursor emit (no full prompt mirror; commands cover slash UX) |
| BA Docs role rules (`eversis-ba-docs-*.mdc`) | **Not emitted in MVP** — use `.ai/prompts` + MCP skills + `/eversis-ba-docs-*` slash shims (CQ3 close-out) |

## Requirements

- Node.js 22+ (stdlib only; no npm install)
- Run from the **repository root** (directory that contains `.ai/` and `adapters/`)
