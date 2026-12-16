# Adapter architecture and mapping specification

**Status:** Canonical (committed)  
**Story:** Work Stream 2 / Story 2.1  
**Audience:** Implementers of the Cursor generator, the Claude Code generator, the Pi generator, the OpenCode placeholder, and the adapter sync CLI

This document is the **single source of truth** for how Agent Collections **core** (`.ai/`) transforms into each tool’s native packaging. Core rule bodies stay vendor-neutral Markdown; packaging metadata and generated outputs live in the **adapter** layer (created in follow-on stories — **not** in this document’s delivery).

---

## 1. Purpose and model

```text
.ai/ (SSOT — content)
  rules/<domain>/*.md
  skills/eversis-*
  prompts/{public,internal}

        │
        ▼  mapping (this spec) + rule-map / generators

adapters
  cursor/   → .cursor/rules/*.mdc + thin .cursor/commands/eversis-*.md
  claude/   → CLAUDE.md
  pi/       → .pi/APPEND_SYSTEM.md + .pi/prompts/ + .pi/skills/eversis-rule-*/ + .pi/extensions/ (opt-in)
  opencode/ → opencode.json (+ optional AGENTS pointers)
```

| Concept | Definition |
|---------|------------|
| **Core asset** | File under `.ai/` (rule, skill package, prompt) |
| **Adapter** | Tool-specific packaging that **consumes** core; does not own canonical text |
| **Emit** | Whether the adapter **writes** a tool-native file for that asset class in MVP |
| **Maturity** | `shipped` \| `placeholder` \| `deferred` for an adapter capability |

**Invariant:** Do not put Cursor YAML (`description`, `globs`, `alwaysApply`) or Claude/OpenCode-only conventions inside `.ai/rules/*.md`.

---

## 2. Emit matrix (MVP)

| Adapter | Rules | Prompts | Skills | Commands / other | Maturity |
|---------|-------|---------|--------|------------------|----------|
| **Cursor** | Generate `.cursor/rules/*.mdc` via **rule-map** | **No** full mirror | **No** generator emit — the **installer** links/copies `.ai/skills/eversis-*/` into `.cursor/skills/` as a plain file fallback (not a Cursor Agent Skills UI registration); MCP skill resolution stays the preferred path | **Thin** `.cursor/commands/eversis-*.md` from `.ai/prompts` (HYBRID pointer + Executable) — not a full prompt copy | Generator: `adapters/cursor/` (Cursor generator + thin slash commands) |
| **Claude Code** | Root **`CLAUDE.md`** (H2 section per non-glob-scoped mapped rule) + `.claude/rules/*.md` (`paths:` frontmatter for glob-scoped rules) | **No** full mirror | **Native** `.claude/skills/eversis-*/` — linked/copied by the **installer** (not the generator) from `.ai/skills/`, one dir per skill package | **Thin** `.claude/commands/eversis-*.md` from `.ai/prompts` (same HYBRID pointer + Executable shape as Cursor's thin slash commands; `description` + `argument-hint` frontmatter, marker at file end) — closes the claude-code-setup research's F1 | Generator: `adapters/claude/generate.mjs` + `generate-commands.mjs` (Claude Code generator); skills linking + `.claude/CLAUDE.md`/`.claude/settings.json` seeding: installer (`scripts/lib/setup-agent-collections/`) — **shipped** |
| **Pi** (opt-in) | Small always-on core → `.pi/APPEND_SYSTEM.md` (+ customised `eversis-project-stack` overlay); rule bodies → role skills `.pi/skills/eversis-rule-*/SKILL.md`, five of them added per run by `.pi/extensions/eversis-process-rules.ts` (`eversis-fine-handoff` stays a framework skill) — per [`adapters/pi/rule-map.yaml`](../../adapters/pi/rule-map.yaml) | `.pi/prompts/eversis-*.md` — Executable section copied with Pi-safe front matter and `$ARGUMENTS` (Pi prompt templates cannot point at a file; see §6A) | **Native** `.pi/skills/eversis-*/` — always copied (never linked, whatever `--link-mode` says) by the **installer** from `.ai/skills/` | `.pi/extensions/eversis-process-rules.ts` (rules on demand), `.pi/extensions/eversis-context-budget.ts` (context budget), `.pi/extensions/eversis-review.ts` (independent review in a separate Pi session), `.pi/extensions/eversis-research-gate.ts` (blocks plan edits while the research gate is open); `.pi/settings.json` seeded once; `.pi/mcp.json` written by the installer | Generator: `adapters/pi/generate.mjs` (run via `adapters/sync.mjs --agents …,pi`); skills mirror + `.pi/mcp.json`: installer — **shipped** |
| **OpenCode** | Point at core (or generated) paths via `opencode.json` `instructions` | Deferred | Deferred | Config placeholder; optional `AGENTS.md` | **placeholder** |

Skills and prompts remain under `.ai/` as SSOT. Cursor slash files are **thin packaging** only (stable id + path + optional Executable section). Adapters **must not** claim they ship a full multi-copy of skills/prompts. Pi prompt files copy only the Executable section (generated, marker-bearing, regenerated on sync) — the SSOT stays under `.ai/prompts/`.

---

## 3. Cursor adapter mapping

### 3.1 Field map

| Field | Type | Required | Meaning |
|-------|------|----------|---------|
| `description` | string | **Yes** | Short summary shown in Cursor rule UI |
| `alwaysApply` | boolean | Conditionally | `true` = always-on; use sparingly |
| `globs` | string[] | Conditionally | Path patterns when the rule auto-attaches |

**Packaging modes (exactly one per mapped rule):**

| Mode | Front matter shape | When |
|------|--------------------|------|
| **Always-on** | `alwaysApply: true` (+ `description`) | Core orchestration / quality that must load every session |
| **Glob-scoped** | `globs: […]` (+ `description`); omit `alwaysApply` or set false | Domain rules tied to file types |
| **Attach-only** | `globs: []`, `alwaysApply: false` (+ `description`) | Role rules loaded on demand |

### 3.2 Packaging classes (inputs)

| Class | Typical core sources | Cursor packaging |
|-------|----------------------|------------------|
| Always-on | `.ai/rules/orchestration/agent-core.md`, `testing-and-terminal.md` | `alwaysApply: true` |
| Glob-scoped | `.ai/rules/frontend/accessibility.md` | `globs` list (see example) |
| Attach-only | `engineering-manager.md`, `code-reviewer.md`, BA role rules | `globs: []`, `alwaysApply: false` |

**Consumer-owned:** project stack customization is **not** framework SSOT. If listed in a consumer install, the adapter **must not** overwrite it without explicit opt-in (see versioning / upgrade contract).

### 3.3 Output path

| Core | Output |
|------|--------|
| `.ai/rules/<domain>/<name>.md` | `.cursor/rules/eversis-<stable-id>.mdc` |

Body of the `.mdc` = YAML front matter + Markdown body copied (or lightly adapted) from the core rule. Prefer stable ids aligned with legacy `eversis-*` names where they already exist.

### 3.4 Worked examples

**Always-on**

```markdown
---
description: Core agent behavior — relay workflow, human gates, no placeholder code
alwaysApply: true
---

# …body from .ai/rules/orchestration/agent-core.md…
```

**Glob-scoped**

```markdown
---
description: Accessibility expectations for UI code
globs:
  - "**/*.tsx"
  - "**/*.jsx"
  - "**/*.vue"
  - "**/*.html"
  - "**/*.svelte"
---

# …body from .ai/rules/frontend/accessibility.md…
```

**Attach-only**

```markdown
---
description: Engineering Manager — orchestrate research, plan, implementation
globs: []
alwaysApply: false
---

# …body from .ai/rules/orchestration/engineering-manager.md…
```

---

## 4. Cursor `rule-map.yaml` contract

**File:** [`adapters/cursor/rule-map.yaml`](../../adapters/cursor/rule-map.yaml)  
**Generator:** [`adapters/cursor/generate.mjs`](../../adapters/cursor/generate.mjs) — run from repo root: `node adapters/cursor/generate.mjs` (optional `--out <dir>`).

### 4.1 Required shape

| Key | Required | Description |
|-----|----------|-------------|
| `version` | Yes | Integer schema version (start at `1`) |
| `rules` | Yes | List of rule entries |
| `rules[].id` | Yes | Stable id (e.g. `eversis-agent-core`) |
| `rules[].source` | Yes | Path to core `.md` (repo-relative) |
| `rules[].output` | Yes | Path to generated `.mdc` |
| `rules[].description` | Yes | Cursor `description` |
| Packaging | Yes | **Either** `alwaysApply: true` **or** `globs: […]` (attach-only uses `globs: []` and `alwaysApply: false`) |

### 4.2 Example (live map)

See committed [`adapters/cursor/rule-map.yaml`](../../adapters/cursor/rule-map.yaml). Excerpt:

```yaml
# Excerpt — full map: adapters/cursor/rule-map.yaml
version: 1
rules:
  - id: eversis-agent-core
    source: .ai/rules/orchestration/agent-core.md
    output: .cursor/rules/eversis-agent-core.mdc
    description: "Core agent behavior — relay workflow, human gates, no placeholder code"
    alwaysApply: true
  - id: eversis-accessibility
    source: .ai/rules/frontend/accessibility.md
    output: .cursor/rules/eversis-accessibility.mdc
    description: "Accessibility expectations for UI code"
    globs:
      - "**/*.tsx"
      - "**/*.jsx"
      - "**/*.vue"
      - "**/*.html"
      - "**/*.svelte"
  - id: eversis-engineering-manager
    source: .ai/rules/orchestration/engineering-manager.md
    output: .cursor/rules/eversis-engineering-manager.mdc
    description: "Engineering Manager — orchestrate research, plan, implementation"
    globs: []
    alwaysApply: false
```

### 4.3 Generator expectations

1. Read `rule-map.yaml`.
2. For each entry, write `output` with front matter from the map + body from `source`.
3. Re-run must refresh generated files without hand-editing `.mdc` bodies.
4. Replace symlink-only bootstrap in consumer/framework Cursor trees.

### 4.4 Rule registry (`--check`)

Every `.ai/rules/**/*.md` file except `README.md` must be either a `rules[].source` in this map or an entry in [`adapters/rules-not-emitted.yaml`](../../adapters/rules-not-emitted.yaml). `node adapters/sync.mjs --check` fails, naming the file, otherwise; without it, a rule left out of the maps is silently not emitted and the drift comparison still passes. The Claude and Pi maps follow from the id/source parity checks, so this map is the one compared.

| Key (`adapters/rules-not-emitted.yaml`) | Required | Description |
|-----|----------|-------------|
| `version` | Yes | `1` |
| `not_emitted` | Yes | List of rule files no host emits on purpose (may be `[]`) |
| `not_emitted[].source` | Yes | Repo-relative path of an existing `.ai/rules/**/*.md` file that is not in this map |
| `not_emitted[].reason` | Yes | Why the file is not emitted (for example a seed excerpt whose skill carries the content) |

Only `adapters/sync.mjs` (via `adapters/lib/rule-registry.mjs`) reads the file; the generators do not.

---

## 5. Claude Code adapter mapping

### 5.1 Field map

| Field | Meaning in this framework | Mapping |
|-------|---------------------------|---------|
| `scope` | Which core rules are inlined into `CLAUDE.md` | One **H2 section per mapped core rule file that has no non-empty `globs` in the Cursor map** (unambiguous for the Claude Code generator). A rule with non-empty Cursor `globs` (e.g. `eversis-accessibility`) is routed to `.claude/rules/<id>.md` instead — see the `paths` row below. Install profiles may later subset domains; the generator still uses section-per-rule for included ids. |
| `paths` | Glob-scoped rules (Cursor `globs:` equivalent) | `.claude/rules/<id>.md` with a `paths:` frontmatter array, copied 1:1 from the same id's `globs:` in `adapters/cursor/rule-map.yaml` (the Cursor map is the single source of truth for which rules are glob-scoped — the Claude map itself stays free of packaging fields). No longer deferred. |
| `commands` | How the agent is told to run framework entrypoints | Two surfaces: (1) **instructional** lines inside `CLAUDE.md`'s How-to section (e.g. "load prompt id `eversis-implement`"), and (2) **native** `.claude/commands/eversis-*.md` files — one per `.ai/prompts/{public,internal}/eversis-*.md`, same discovery/deny-list/orphan-cleanup contract as Cursor's `.cursor/commands/`. No longer deferred (shipped alongside this framework's claude-code-setup work). |
| `agents` | Role subagents the Engineering Manager delegates to | `.claude/agents/<id>.md` — one thin-pointer subagent per row of `adapters/claude/agent-map.yaml` (`eversis-context-engineer`, `eversis-architect`, `eversis-plan-reviewer`, `eversis-code-reviewer`), generated by `adapters/claude/generate-agents.mjs`. Frontmatter: `name`, `description`, optional `tools` (Claude Code allow-list), optional `readonly` (read by Cursor, which also loads `.claude/agents/`) and, for a row with `write_only`, a `hooks` block (`PreToolUse`, matcher `Write\|Edit\|MultiEdit\|NotebookEdit`, command `node "${CLAUDE_PROJECT_DIR}/.claude/hooks/eversis-plan-review-guard.cjs"`). The body lists the role prompt, skill and template to read first (paths rewritten through `--framework-prefix`) plus a hand-back rule: questions for the person and writes the role has no access for go in the final message. The code reviewer gets `tools: Read, Grep, Glob, Bash` and `readonly: true`. The Plan Reviewer (started by the Architect once per plan scope; by the Engineering Manager only as a fallback, for example with `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=1`) gets `tools: Read, Grep, Glob, Bash, Write, Edit`, `write_only: "*.plan-review.md"` and no `readonly`; the Architect body gets a "Plan review" section with the review instruction values. Claude Code runs agent-file `hooks` only while that subagent is active and, for a project agent, only after the person accepts workspace trust; exit 2 blocks the tool call, any other non-zero exit does not. Not enforced: Bash writes by the reviewer; Cursor (the limit is a body instruction only, Cursor ignores `tools`, and whether it runs agent-file `hooks` is unverified); Windows is unverified. The write limit is not yet verified by hand. Same GENERATED-marker and orphan-cleanup contract as `commands`. |
| `hooks` | Spec artifact guard that runs after file writes and around shell (Bash) commands, the Plan Reviewer write guard, and the research gate guard | Three launchers and one reader in `.claude/hooks/`, all generated by `adapters/claude/generate-hooks.mjs`. (1) `.claude/hooks/eversis-validate-spec.cjs` — generated by `adapters/claude/generate-hooks.mjs` from `adapters/claude/assets/eversis-validate-spec.cjs` (framework prefix filled in, GENERATED marker appended). The settings entries are **not** written by the generator: the installer's settings merge (`scripts/lib/setup-agent-collections/claude-settings-merge.mjs`) owns exactly two entries with the same command `node "${CLAUDE_PROJECT_DIR}/.claude/hooks/eversis-validate-spec.cjs"` — `hooks.PreToolUse` (matcher `Bash`) and `hooks.PostToolUse` (matcher `Write\|Edit\|MultiEdit\|Bash`) — added only when the launcher exists in the target and removed otherwise; consumer hooks are kept. An older single `PostToolUse` entry (matcher `Write\|Edit\|MultiEdit`) is upgraded in place on the next `--upgrade --sync`. After `Write`/`Edit`/`MultiEdit` the launcher validates the written `docs/specs/**/*.plan.md` or `*.research.md` with `scripts/validate-spec-artifacts.mjs`; on `PreToolUse`/`Bash` it records the command's start time, and on `PostToolUse`/`Bash` it validates every such spec artifact modified since then. It exits 2 with the gap list on failure. A shell command that fails (`PostToolUseFailure`) is not checked. (2) `.claude/hooks/eversis-plan-review-guard.cjs` — copied as is from `adapters/claude/assets/eversis-plan-review-guard.cjs` (`prefix: false` in `HOOK_SOURCES`, no placeholder, GENERATED marker appended). It has **no** settings entry: only the Plan Reviewer agent file names it (see the `agents` row). On `PreToolUse` for `Write`/`Edit`/`MultiEdit`/`NotebookEdit` it allows only a file named `*.plan-review.md` under `docs/specs/` or `specifications/` inside the project (real path of the nearest existing folder, raw `..` refused, no `Write` over an existing report) and exits 2 with one stderr line otherwise; unparsable input also exits 2. `--self-test` prints `eversis-plan-review-guard self-test: ok`; `--doctor` runs it. (3) `.claude/hooks/eversis-research-gate-guard.cjs` — copied as is from `adapters/claude/assets/eversis-research-gate-guard.cjs` (`prefix: false`, GENERATED marker appended). The installer's settings merge owns its entry: `hooks.PreToolUse` (matcher `Write\|Edit\|MultiEdit`), command `node "${CLAUDE_PROJECT_DIR}/.claude/hooks/eversis-research-gate-guard.cjs"`, written only when the launcher exists in the target; as a settings entry it runs in the main session and in subagents. For a `*.plan.md` under `docs/specs/` inside the project it asks the reader for the research gate state: no gate or approved → allow; open or unreadable → exit 2 with one stderr line; a reader error → `ask` in the main session, exit 2 in a subagent. `--self-test` prints `eversis-research-gate-guard self-test: ok`; `--doctor` runs it and checks the entry. (4) `.claude/hooks/eversis-gate-state.cjs` — the gate-state reader, copied as is from `adapters/claude/assets/eversis-gate-state.cjs` (`prefix: false`), loaded by the guard from its own folder. It reads the `## Human gates` section of the paired research files (a gate struck through with a non-empty backtick or double quote is approved). The guard trusts that section, which the agent can edit. Not enforced: shell and MCP writes of a plan; a missing launcher fails open. |
| `.claude/CLAUDE.md` | Consumer-owned project surface | **Not generated.** Seeded once (copy-if-absent) by the installer's `scaffold_project` from `templates/claude-CLAUDE.template.md`, importing `@AGENTS.md` when that file exists. Never regenerated or overwritten — the Claude Code equivalent of Cursor's `eversis-project-stack.mdc`. Closes the AGENTS.md↔Claude Code gap: Claude Code does not auto-read root `AGENTS.md`. |

### 5.2 Output structure

**Rules:** repository-root `CLAUDE.md` (single file, one H2 per mapped rule).

**Commands:** `.claude/commands/eversis-<id>.md` — one thin pointer file per discovered prompt, generated by `adapters/claude/generate-commands.mjs` (see §5.1 `commands` row). Not shown in the worked sketch below since it lives outside `CLAUDE.md`.

**Agents:** `.claude/agents/eversis-<role>.md` — one thin-pointer role subagent per `agent-map.yaml` row, generated by `adapters/claude/generate-agents.mjs` (see §5.1 `agents` row).

**Hooks:** `.claude/hooks/eversis-validate-spec.cjs` — the spec artifact guard launcher, generated by `adapters/claude/generate-hooks.mjs`, plus two framework entries in `.claude/settings.json` — `hooks.PreToolUse` (matcher `Bash`) and `hooks.PostToolUse` (matcher `Write|Edit|MultiEdit|Bash`) — written by the installer's settings merge (see §5.1 `hooks` row). `.claude/hooks/eversis-plan-review-guard.cjs` — the Plan Reviewer write guard, generated by the same generator; it has no settings entry and runs only from the `hooks` block of `.claude/agents/eversis-plan-reviewer.md`. `.claude/hooks/eversis-research-gate-guard.cjs` — the research gate guard, generated by the same generator, with its own `hooks.PreToolUse` entry (matcher `Write|Edit|MultiEdit`) written by the settings merge; it loads the gate-state reader `.claude/hooks/eversis-gate-state.cjs` from its own folder.

**Research gate pairing:** on every host, pairing a plan with its research files lives in the gate-state reader, never in the guard: a plan in a task folder (`docs/specs/<task>/…/<name>.plan.md`) pairs with every `*.research.md` directly in `docs/specs/<task>/`; a plan directly in `docs/specs/` pairs with research files directly in `docs/specs/` by the same stem or the same task key. The Pi extension carries its own copy of the reader; both readers run the case table `adapters/lib/gate-state-cases.json`.

```text
.claude/
├── agents/
│   ├── eversis-architect.md
│   ├── eversis-code-reviewer.md        (tools: Read, Grep, Glob, Bash; readonly: true)
│   ├── eversis-context-engineer.md
│   └── eversis-plan-reviewer.md        (tools: Read, Grep, Glob, Bash, Write, Edit;
│                                        hooks.PreToolUse [Write|Edit|MultiEdit|NotebookEdit]
│                                        → node "${CLAUDE_PROJECT_DIR}/.claude/hooks/eversis-plan-review-guard.cjs")
├── hooks/
│   ├── eversis-gate-state.cjs          (CommonJS gate-state reader; loaded by the research gate guard)
│   ├── eversis-plan-review-guard.cjs   (CommonJS launcher; Plan Reviewer write guard; no settings entry)
│   ├── eversis-research-gate-guard.cjs (CommonJS launcher; research gate guard)
│   └── eversis-validate-spec.cjs       (CommonJS launcher; GENERATED marker at the end)
└── settings.json                       (hooks.PostToolUse [Write|Edit|MultiEdit|Bash] and hooks.PreToolUse [Bash]
                                         → node "${CLAUDE_PROJECT_DIR}/.claude/hooks/eversis-validate-spec.cjs";
                                         hooks.PreToolUse [Write|Edit|MultiEdit]
                                         → node "${CLAUDE_PROJECT_DIR}/.claude/hooks/eversis-research-gate-guard.cjs")
```

`adapters/sync.mjs` runs both generators for Claude, and `--check` compares both directories and reports marker-bearing orphans.

```markdown
# Agent Collections (Claude Code)

## How to use prompts and skills

- Load public prompts by stable id under `.ai/prompts/public/` (e.g. `eversis-implement`).
- Resolve skills via MCP (`eversis_skills_get`) when available; otherwise read `.ai/skills/<id>/SKILL.md`.
- Do not expect `.cursor/commands` or Cursor `@` attachment as the only entry.

## eversis-agent-core

…full or condensed body from `.ai/rules/orchestration/agent-core.md`…

## eversis-testing-and-terminal

…
```

`eversis-accessibility` is **not** shown above — it has non-empty `globs` in the Cursor map, so it's routed to `.claude/rules/eversis-accessibility.md` (`paths:` frontmatter) instead of an inline section here.

**Section title:** prefer `## <rule-id>` matching `rule-map` / stable id for cross-tool alignment.

**Skills:** not copied by the **generator** (`adapters/claude/`) — linked or copied into `.claude/skills/` by the **installer** (`scripts/lib/setup-agent-collections/link-framework.sh`, one entry per `.ai/skills/eversis-*/`). **Prompts:** not mirrored in full — only thin `.claude/commands/*.md` pointers (see `commands` row above); SSOT stays under `.ai/prompts/`.

### 5.3 Worked sketch (abbreviated)

```markdown
# Agent Collections (Claude Code)

## How to use prompts and skills
- Implement: load `.ai/prompts/public/eversis-implement.md`
- Review: load `.ai/prompts/public/eversis-review.md`

## eversis-agent-core
(You follow Ideate → Research → Plan → Implement → Review …)
```

---

## 6. OpenCode adapter mapping (placeholder)

**Maturity:** `placeholder` — richer sketch aligned to public OpenCode docs; **no** full generator required in this wave.

**Materialized:** live stub at [`adapters/opencode/`](../../adapters/opencode/) (`opencode.jsonc` + README) and an identical root `opencode.jsonc`. Field contract below is unchanged — evolve OpenCode packaging in the adapter layer only; do not rewrite `.ai/rules`.

**References:**

- Rules / instructions: [https://opencode.ai/docs/rules](https://opencode.ai/docs/rules)
- Config schema: `https://opencode.ai/config.json`

### 6.1 Primary config sketch

Hand-maintained placeholder — committed as **`opencode.jsonc`** (JSONC comments allowed):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "instructions": [
    ".ai/rules/orchestration/*.md",
    ".ai/rules/frontend/*.md",
    ".ai/rules/backend/*.md",
    ".ai/rules/architecture/*.md",
    ".ai/rules/devops/*.md",
    ".ai/rules/shared-types/*.md"
  ]
}
```

| Field | Role |
|-------|------|
| `$schema` | Official OpenCode config schema URL |
| `instructions` | Array of paths / globs OpenCode loads as custom instructions (may point at `.ai/rules` directly while placeholder) |

Optional later fields (document as **TBD / deferred**, do not invent proprietary keys):

- Agent mode / permission blocks in `opencode.json` (see OpenCode agents docs) — **out of MVP placeholder** unless the OpenCode placeholder expands
- Ignore files: `.opencodeignore` → see canonical [isolation strategy](./isolation-strategy.md); triad materialized at repo root

### 6.2 `AGENTS.md`

OpenCode also supports project `AGENTS.md` as an instructions surface. Framework-wide `AGENTS.md` standardization: canonical standard **[`agents-md-standard.md`](./agents-md-standard.md)**; reference fill is this repository's own `AGENTS.md`. This placeholder may:

- Point OpenCode users at root `AGENTS.md`, and/or
- Use `instructions` globs only

Do not block the OpenCode placeholder on the AGENTS work; record the dual surface in the emit notes.

### 6.3 Placeholder status block (for install wizard / docs)

```text
adapter: opencode
maturity: placeholder
emits: opencode.jsonc (instructions → .ai/rules globs); optional AGENTS.md pointer
does_not_emit: full skill/prompt mirrors, ignore files, production-grade agent profiles
```

---

## 6A. Pi adapter mapping

**Maturity:** `shipped` — opt-in: `adapters/sync.mjs` defaults stay `cursor,claude`; the installer adds Pi with `--agents=…,pi`. Adapter doc: [`adapters/pi/README.md`](../../adapters/pi/README.md).

Pi (the [Pi coding agent](https://pi.dev/)) loads project files from `.pi/` only after **project trust** is granted. Prompts are Pi prompt templates (`description` / `argument-hint` front matter, `$ARGUMENTS`); skills follow Agent Skills (`name` ≤ 64, `description` ≤ 1024; the first discovered skill wins on a name collision); extensions are TypeScript files loaded by Pi.

### 6A.1 Field map

| Field (`adapters/pi/rule-map.yaml`) | Meaning | Mapping |
|-------|---------|---------|
| `id` / `source` | Same pairs as the Claude map | `adapters/sync.mjs --check` fails when a Claude `id`/`source` pair is missing from the Pi map |
| `process_bundle: true` | Rule added on demand | Only with `target: skill` (asserted). The generator writes these skill ids into `.pi/extensions/eversis-process-rules.ts`, which adds their text after an `eversis-*` command or while a plan is active. Set on `eversis-agent-core`, `eversis-testing-and-terminal`, `eversis-accessibility`, `eversis-engineering-manager`, `eversis-spec-driven-development` |
| `ui_note: true` | UI-only rule | Only with `target: skill`. Body prefixed with a "UI files only" note (`eversis-accessibility`) |
| `review_context_note: true` | Pi review-independence note | Only with `target: skill` (asserted). Role skill body prefixed with the Pi host note: review results start with a `Review context:` line (same session / fresh session), the QA draft repeats it, and a bare ticket key resolves the spec folder. Set on `eversis-engineering-manager`, `eversis-code-reviewer`; text lives in `adapters/pi/generate.mjs` |
| `target: skill` + `skill_id` + `description` | Role rule loaded on demand | `.pi/skills/<skill_id>/SKILL.md`: `eversis-rule-agent-core`, `eversis-rule-testing-and-terminal`, `eversis-rule-accessibility`, `eversis-rule-engineering-manager`, `eversis-rule-code-reviewer`, `eversis-rule-spec-driven-development`. Ids start with `eversis-rule-` and must not equal an `.ai/skills/eversis-*` name (asserted) |
| `target: none` + `skill_id` | Served by a framework skill | `eversis-fine-handoff` → mirrored framework skill `.pi/skills/eversis-fine-handoff/` (no second copy) |

### 6A.2 Output structure

| Path | Written by | Lifecycle |
|------|------------|-----------|
| `.pi/APPEND_SYSTEM.md` | generator | Regenerated; the small core: hard limits extracted from `agent-core.md`, the quality-check line, the line that ticket work starts with `/eversis-implement`, and a pointer to commands and skills; customised `.cursor/rules/eversis-project-stack.mdc` appended only when it differs from the template and has no placeholder markers |
| `.pi/skills/eversis-rule-*/SKILL.md` | generator | Regenerated; orphans removed (marker-gated) |
| `.pi/prompts/eversis-*.md` | generator | One per non-denied prompt (`adapters/claude/command-deny.yaml`); JSON-quoted front matter; `$` before a Pi substitution pattern rendered as `＄` (U+FF04); final `**User input for this run:** $ARGUMENTS` line; orphans removed (marker-gated) |
| `.pi/extensions/eversis-process-rules.ts` | generator | Regenerated with the `process_bundle` skill ids; adds the rules as a prompt section after an `eversis-*` command or while a plan is active, and otherwise removes `eversis-*` entries from the skill listing — Pi-only, needs Pi 1.5.0 |
| `.pi/eversis-state/` | extension (runtime) | Active-plan pointer; ignores itself in git; removed by name on Pi deselect, because it has no marker |
| `.pi/extensions/eversis-context-budget.ts` | generator | Regenerated; compacts once when context use crosses `EVERSIS_CONTEXT_BUDGET_PERCENT` (default 50) — Pi-only, Cursor / Claude Code keep "window fill is not a trigger" |
| `.pi/extensions/eversis-review.ts` | generator | Regenerated (marker line + `adapters/pi/assets/eversis-review.ts` unchanged); registers `eversis_independent_review`, which runs `/eversis-review` in a separate in-memory Pi session (no `edit` / `write` tools, writing `bash` commands blocked by a pattern list, only the process-rules and file-exclusions extensions loaded) and returns the result with `Review context: separate Pi session (independent)` and a `Review usage:` line; imports Pi's own SDK at runtime (no npm dependency); a model supplied only by a Pi extension is not available to that session, so the tool falls back to the fresh-session steps — Pi-only |
| `.pi/extensions/eversis-file-exclusions.ts` | generator | Regenerated (marker line + `adapters/pi/assets/eversis-file-exclusions.ts` unchanged); reads `<root>/.piignore` at runtime and blocks excluded paths in `read` / `edit` / `write` and explicit `grep` / `ls` paths, filters `grep` / `find` / `ls` results, redirects PDF reads to the pdf-reader MCP and checks pdf-reader MCP calls, guards `.piignore` and `.pi/extensions/eversis-*.ts` against `edit` / `write`, blocks common shell reads by a heuristic (`EVERSIS_FILE_EXCLUSIONS=warn` turns only the shell check into a notice), runs a search filter on `bash` results that hold a recursive `grep`, `rg` or `git grep` (never refuses a search; shows only lines proven to stand in an allowed file, hides the rest, also other commands' lines in the same call, with `lines hidden by .piignore` notices), and on `session_start` turns Pi's `grep` / `find` / `ls` tools on with `pi.setActiveTools()` when nobody chose tools; also loaded by the review session — Pi-only |
| `.pi/extensions/eversis-research-gate.ts` | generator | Regenerated (marker line + `adapters/pi/assets/eversis-research-gate.ts` unchanged); blocks `edit` / `write` of a `*.plan.md` under `docs/specs/` (task folder or directly in `docs/specs/`) while the research gate of its task is open, with the same reader rules as the Claude Code guard (its own copy of the reader); a reader error also blocks (Pi has no "ask"); trusts `## Human gates`, which the agent can edit; `bash` and MCP writes are not blocked — Pi-only |
| `.piignore` | installer | Fourth sibling of the ignore files (`merge-ignore-triad.mjs`); same shared section as `.cursorignore` / `.claudeignore` / `.opencodeignore`; person's lines kept; area-profile excludes written into it; kept on deselect |
| `.pi/settings.json` | generator | Seeded once when absent; consumer-owned afterwards |
| `.pi/skills/eversis-*/` | installer | Mirror of `.ai/skills/eversis-*/` (always a copy, whatever `--link-mode` says, so a tool that writes `.pi/skills/` never writes into the framework checkout); stale-prune skips `eversis-rule-*` |
| `.pi/mcp.json` | installer | `eversis-collections` as a direct `docker compose` entry (vendored: same as `.mcp.json`; local: absolute paths); kept on deselect |

Every generated file carries `GENERATED by adapters/pi/generate.mjs`; orphan cleanup and installer deselect pruning are marker-gated (framework skill mirror entries are framework-owned by `eversis-*` name, as for `.claude/skills/`). `CLAUDE.md` / `AGENTS.md` are not generated for Pi; Pi reads them as context files, so consumers keep a root `AGENTS.md` to avoid Pi loading the generated `CLAUDE.md` as well; without it the small core does not hold.

### 6A.3 Status block (for install wizard / docs)

```text
adapter: pi
maturity: shipped
emits: .pi/APPEND_SYSTEM.md, .pi/skills/eversis-rule-*/SKILL.md, .pi/prompts/eversis-*.md,
       .pi/extensions/eversis-process-rules.ts, .pi/extensions/eversis-context-budget.ts,
       .pi/extensions/eversis-review.ts, .pi/extensions/eversis-file-exclusions.ts,
       .pi/extensions/eversis-research-gate.ts,
       .pi/settings.json (seed once)
installer: .pi/skills/eversis-*/ mirror, .pi/mcp.json, .piignore
does_not_emit: sign-in / model settings (they stay in each person's own Pi agent folder), sandbox (Pi has no built-in sandbox; full isolation needs a container or VM)
```

---

## 7. Maturity legend

| Value | Meaning |
|-------|---------|
| `shipped` | Generator/docs exist and are supported for install |
| `placeholder` | Spec + sample config only; wizard must not claim a full adapter |
| `deferred` | Explicitly out of current adapter MVP |

**Cursor** packaging for mapped rules is available via `adapters/cursor/`. **Claude Code** packaging is available via `adapters/claude/` — generates root `CLAUDE.md`, `.claude/rules/*.md`, `.claude/commands/*.md`, `.claude/agents/eversis-*.md` (role subagents), `.claude/hooks/eversis-validate-spec.cjs` (spec artifact guard), `.claude/hooks/eversis-plan-review-guard.cjs` (Plan Reviewer write guard, run from that agent's `hooks` block) and `.claude/hooks/eversis-research-gate-guard.cjs` with its reader `.claude/hooks/eversis-gate-state.cjs` (research gate guard, run from a settings entry); the installer additionally links `.claude/skills/` and seeds `.claude/CLAUDE.md` / `.claude/settings.json` (claude-code-setup work, see §2 emit matrix). BA Docs rules may still be temporary Cursor symlinks; full skill/prompt mirrors remain outside adapter MVP emit. Ignore / monorepo isolation: canonical strategy is [`isolation-strategy.md`](./isolation-strategy.md); ignore triad materialized at repo root (enforced for Claude Code via `.claude/settings.json` `permissions.deny`); monorepo path globs remain a follow-up (see isolation strategy §8.2). **Pi** packaging is available via `adapters/pi/` (opt-in, §6A) — generates `.pi/APPEND_SYSTEM.md`, role-rule skills, prompts and the process-rules, context-budget, review, file-exclusions and research-gate extensions (`.pi/extensions/eversis-review.ts`, `.pi/extensions/eversis-file-exclusions.ts`, `.pi/extensions/eversis-research-gate.ts`); the installer mirrors `.pi/skills/eversis-*/` and writes `.pi/mcp.json` and `.piignore`, which the file-exclusions extension enforces in Pi's tools.

---

## 8. Sibling stories and out of scope

| Item | Responsibility |
|-------|----------------|
| **Adapter mapping (this document)** | Mapping specification (this file) + pointer from `.ai/README.md` |
| **Cursor generator** | `adapters/cursor/`, live `rule-map.yaml`, replace framework symlinks (**done** in this repo for mapped rules) |
| **Claude Code generator** | Claude `CLAUDE.md` generator (`adapters/claude/`) — **done** in this repo |
| **Pi generator** | `adapters/pi/` — **done**; opt-in via `--agents …,pi` |
| **OpenCode placeholder** | Materialization from §6 (**done** — `adapters/opencode/` + root `opencode.jsonc`) |
| **Adapter sync CLI** | Sync / generation CLI — **done**: `node adapters/sync.mjs` (`--check`, optional `--out`; npm `sync:adapters` / `sync:adapters:check`) |
| **MCP skill resolve** | Resolve skills from `.ai/skills/` via MCP |
| **Isolation strategy** | Canonical isolation strategy — [`isolation-strategy.md`](./isolation-strategy.md) (**done**) |
| **Ignore triad** | Materialization (root `.cursorignore` / `.claudeignore` / `.opencodeignore`) — **done** |
| **Monorepo area glob scoping** | Consumes isolation strategy |
| **AGENTS.md standard** | Standard + template — [`agents-md-standard.md`](./agents-md-standard.md) |
| **AGENTS.md reference fill** | Reference `AGENTS.md` fill for this repository |

**Out of scope for this mapping-only document:** creating live generators, installer, ignore files. Cursor thin slash emit is specified in the emit matrix; full prompt/skill mirrors remain out of adapter scope.

---

## 9. Checklist for implementers (2.2–2.4)

- [ ] Every mapped Cursor rule has `description` and exactly one packaging mode
- [ ] No packaging YAML written into `.ai/rules/*.md`
- [x] Claude output is a single `CLAUDE.md` with one H2 per mapped rule (`adapters/claude/`)
- [x] OpenCode placeholder uses `$schema` + `instructions` and status `placeholder` (materialized: `adapters/opencode/`)
- [x] Pi output is generated from `adapters/pi/rule-map.yaml` with Claude `id`/`source` parity, marker-gated cleanup, and no role-skill id colliding with a framework skill (`adapters/pi/`)
- [ ] Emit matrix respected (no silent full `.cursor` tree mirror in MVP; the installer's `.cursor/skills/eversis-*` mirror is the only skills copy)
