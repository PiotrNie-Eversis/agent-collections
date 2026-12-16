# Claude Code adapter

Generates Claude Code's native surfaces from Agent Collections core: a repository-root `CLAUDE.md` (one H2 section per always-on/attach-only mapped rule) plus `.claude/rules/*.md` (glob-scoped rules, `paths:` frontmatter) and `.claude/commands/*.md` (thin pointers to `.ai/prompts/`). `.claude/skills/` is linked by the installer, not generated here (see "Generated skills" below). Mapping contract: [`docs/architecture/adapter-mapping.md`](../../docs/architecture/adapter-mapping.md) §5.

## Run (from repository root)

Prefer regenerating **all** shipped adapters after core / map changes:

```bash
node adapters/sync.mjs
# or: npm run sync:adapters
```

Claude only (rules → `CLAUDE.md`, then commands → `.claude/commands/`):

```bash
node adapters/claude/generate.mjs
node adapters/claude/generate-commands.mjs
node adapters/claude/generate-agents.mjs   # role subagents → .claude/agents/
node adapters/claude/generate-hooks.mjs    # hook launchers (spec artifact guard, Plan Reviewer write guard, research gate guard and its gate-state reader) → .claude/hooks/
```

Optional output root (writes under the given directory) and, for vendored
consumer installs, `--framework-prefix` (prepends `.ai/...` references so
they resolve outside self-host — see `_resolve_framework_prefix` in
`scripts/lib/setup-agent-collections/link-framework.sh`):

```bash
node adapters/claude/generate.mjs --out /path/to/out --framework-prefix vendor/agent-collections
node adapters/claude/generate-commands.mjs --out /path/to/out --framework-prefix vendor/agent-collections
node adapters/claude/generate-agents.mjs --out /path/to/out --framework-prefix vendor/agent-collections
node adapters/claude/generate-hooks.mjs --out /path/to/out --framework-prefix vendor/agent-collections
```

Re-run after core or map changes. **Do not hand-edit** the generated `CLAUDE.md` or `.claude/commands/*.md` — both are overwritten on the next run.

## Generated commands

`adapters/claude/generate-commands.mjs` discovers `.ai/prompts/{public,internal}/eversis-*.md` and writes one thin pointer file per prompt to `.claude/commands/<id>.md` — same discovery, deny-list (`command-deny.yaml`), and marker-gated orphan-cleanup contract as Cursor's `.cursor/commands/`, so `/eversis-implement` etc. work the same way in both tools. Frontmatter is `description` + `argument-hint` (Claude has no `globs`/`alwaysApply`); the GENERATED marker sits at the end of the file, not the top, so it never leaks into the slash-menu preview text.

## Generated skills

`.claude/skills/` has no generated content — each entry mirrors one `.ai/skills/eversis-*/` directory. In a consumer project the installer's `_link_claude_skills` (`scripts/lib/setup-agent-collections/link-framework.sh`) links (symlink) or copies them, following the same `EFFECTIVE_LINK_MODE` decision as the rest of framework materialisation. In the framework root, `adapters/sync.mjs` (`npm run sync:adapters`) refreshes them as relative symlinks and removes stale ones; `--check` reports a missing or wrong link. Content is never rewritten, so a skill's own frontmatter is preserved exactly — including `user-invocable: false` on orchestration-only skills (e.g. `eversis-orchestrating-implementation`), which keeps them out of the `/` menu while remaining loadable by the model.

## Generated agents

`adapters/claude/generate-agents.mjs` reads [`agent-map.yaml`](./agent-map.yaml) and writes one role subagent per row to `.claude/agents/<id>.md`:

| Subagent | Stage | Reads first |
|----------|-------|-------------|
| `eversis-context-engineer` | Research — writes or updates the research artifact | `eversis-research` prompt, `eversis-task-analysing` skill, `research.example.md` |
| `eversis-architect` | Plan — writes or refreshes the implementation plan and starts the Plan Reviewer once per plan scope | `eversis-plan` prompt, `eversis-creating-implementation-plans` skill, `plan.example.md` |
| `eversis-plan-reviewer` | Plan review — reviews the plan once per plan scope and writes the plan review report; started by the Architect, by the Engineering Manager only as a fallback | `eversis-review-plan` prompt, `eversis-creating-implementation-plans` skill, `plan-review.example.md` |
| `eversis-code-reviewer` | Review — reports PASS / BLOCKER / SUGGESTION without changing files | `eversis-review` prompt, `eversis-code-reviewing` skill |

Each file is a thin pointer: frontmatter `name` + `description` (+ optional `tools` and `readonly` from the map, and a `hooks` block for a row with `write_only`), then a generated body that tells the subagent to read the listed files in full before writing, to take artifact structure only from the template (never from earlier `docs/specs/` files), to name the template in the first Changelog row, and to return the file path and a summary without asking the person for approval. A subagent cannot talk to the person, so the body adds a **hand-back rule**: clarification questions, and any write the role has no access for, go in the final message, and the Engineering Manager relays or writes them (for the Plan Reviewer: the role that started it, the Architect or the Engineering Manager). Some roles get an extra body section keyed by role id: the Architect gets "Plan review" (the review instruction values `review: start`, `review: none`, `review: dispositions <report path>`, the default when no instruction is given, the fallback line "plan review not started: <reason>", and a pointer to "Plan review (Architect)" in the `eversis-plan` prompt), the Plan Reviewer gets its plan review rules, and the Code Reviewer keeps its "Review rules". The role prompts under `.ai/prompts/` stay the single source of the workflow.

**Plan Reviewer write limit.** The map row has `tools: Read, Grep, Glob, Bash, Write, Edit` and `write_only: "*.plan-review.md"`. For that key the generator adds this frontmatter block, so Claude Code runs the guard launcher `.claude/hooks/eversis-plan-review-guard.cjs` before each file write of the Plan Reviewer (see "Plan Reviewer write guard" below):

```yaml
hooks:
  PreToolUse:
    - matcher: "Write|Edit|MultiEdit|NotebookEdit"
      hooks:
        - type: command
          command: 'node "${CLAUDE_PROJECT_DIR}/.claude/hooks/eversis-plan-review-guard.cjs"'
```

Claude Code docs say subagent frontmatter supports `hooks`, which run only while that subagent is active and, for a project agent, only after the person accepts workspace trust. What is **not** enforced:

- Bash writes are not enforced: the reviewer has `Bash`, and a shell command such as `printf … > file` does not pass through the guard.
- A hook that is missing, or that exits with any non-zero code other than 2, does not block the write; only exit 2 blocks it.
- In Cursor the limit is an instruction in the agent body only: Cursor ignores `tools`, and whether it runs agent-file `hooks` is unverified.
- Without accepted workspace trust the hook does not run.
- Windows is unverified.

Status: **write limit not yet verified** by hand in a real Claude Code session (Architect starts the Plan Reviewer, the guard allows the report and refuses other files). Until that hand check passes, treat the limit as documented, not proven.

**Engineering Manager fallback.** The Architect starts the Plan Reviewer as a nested subagent. When it cannot (no subagent tool, no Plan Reviewer agent type, or nesting turned off with `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=1`), it returns "plan review not started: <reason>" and the Engineering Manager starts the reviewer itself, then sends the Architect `review: dispositions <report path>`. A new agent file may need a session restart before Claude Code offers it as an agent type.

Read paths are rewritten through `--framework-prefix`, the GENERATED marker sits at the end of each file, and marker-bearing `.claude/agents/eversis-*.md` files the map no longer lists are removed (hand-made files are kept) — the same contract as `.claude/commands/`.

**Cursor reads `.claude/agents/` too.** Cursor ignores Claude Code's `tools` allow-list and understands `readonly` instead, so the code reviewer carries both: `tools: Read, Grep, Glob, Bash` for Claude Code and `readonly: true` for Cursor. The Plan Reviewer sets no `readonly`, because it must write its report; in Cursor only the body instruction limits it to `*.plan-review.md` (whether Cursor runs the agent-file `hooks` block is unverified).

## Generated hooks

`adapters/claude/generate-hooks.mjs` writes four files to `.claude/hooks/`: `eversis-validate-spec.cjs` (spec artifact guard, below), `eversis-plan-review-guard.cjs` (Plan Reviewer write guard, see "Plan Reviewer write guard" below), `eversis-research-gate-guard.cjs` (research gate guard, see "Research gate guard" at the end of this section) and `eversis-gate-state.cjs` (the gate-state reader that the research gate guard loads from its own folder).

`.claude/hooks/eversis-validate-spec.cjs` is a Claude Code hook launcher (a command Claude Code runs before or after a tool call). Claude Code runs it for two events: `PreToolUse` on `Bash`, before each shell command, and `PostToolUse` on `Write`, `Edit`, `MultiEdit` and `Bash`, after file writes and shell commands. It is copied from [`assets/eversis-validate-spec.cjs`](./assets/eversis-validate-spec.cjs) with the framework prefix filled in and the GENERATED marker appended; marker-bearing `.claude/hooks/eversis-*.cjs` files it no longer writes are removed.

The settings entries are owned by the installer's settings merge (`scripts/lib/setup-agent-collections/claude-settings-merge.mjs`), not by the generator. For the spec artifact guard it keeps exactly one framework entry under each of `hooks.PostToolUse` and `hooks.PreToolUse` in `.claude/settings.json`, both with the same command (the research gate guard has a third entry of its own, see "Research gate guard" below):

```json
"hooks": {
  "PostToolUse": [
    {
      "matcher": "Write|Edit|MultiEdit|Bash",
      "hooks": [
        { "type": "command", "command": "node \"${CLAUDE_PROJECT_DIR}/.claude/hooks/eversis-validate-spec.cjs\"" }
      ]
    }
  ],
  "PreToolUse": [
    {
      "matcher": "Bash",
      "hooks": [
        { "type": "command", "command": "node \"${CLAUDE_PROJECT_DIR}/.claude/hooks/eversis-validate-spec.cjs\"" }
      ]
    }
  ]
}
```

Both entries are added only when the launcher exists in the target, and removed otherwise (also when Claude is deselected). Every consumer hook is kept, in order. An older install with the single `PostToolUse` entry (matcher `Write|Edit|MultiEdit`) gets the Bash check on its next `--upgrade --sync`: that entry is rewritten in place with the new matcher and the `PreToolUse` entry is added after it. `--doctor` fails the "Claude hook entry" check until both entries are there.

What the launcher does after each `Write`, `Edit` or `MultiEdit`:

1. Reads the hook JSON from stdin and takes the project root from `CLAUDE_PROJECT_DIR` (or the input `cwd`).
2. Ignores every file except `docs/specs/**/*.plan.md` and `docs/specs/**/*.research.md` (Windows backslashes are normalised).
3. Checks the Node version: below 18 it prints the version message and exits 2; 18–21 validates and adds an end-of-life warning to any gap output; 22 or newer validates.
4. Finds the framework root from the generated prefix — self-host uses the project root, a vendored install uses `<project>/vendor/agent-collections`, local mode reads `.agent-collections/framework-home.txt` and then `AGENT_COLLECTIONS_HOME`. A vendored or self-host install is never redirected to another checkout.
5. Runs the validator. Exit 0 when the file passes; exit 2 with the gap list on stderr when it does not, or when the validator cannot be found (`validator not found at …`), so the guard never switches itself off silently.

Claude Code shows exit-2 stderr to the model, which fixes the file; the hook runs again on the next write. It also fires for writes made by subagents.

What the launcher does around each shell (`Bash`) command, so spec artifacts changed by `printf … >>`, `sed -i`, `tee` or a script are checked too:

1. `PreToolUse`: writes a start-time marker under `<os tmp>/eversis-validate-spec-<uid>/`, keyed by the hook input's `session_id` and `tool_use_id`. It never prints and never blocks; any problem (no usable temp directory, bad input) exits 0.
2. `PostToolUse`: reads and removes that marker, then finds every `docs/specs/**/*.plan.md` and `docs/specs/**/*.research.md` modified since it (symlinks below `docs/specs` are not followed). It runs the same Node check, framework root lookup and validator as above on each of them, and exits 2 with one gap report per failing file. No changed spec artifact → exit 0.
3. No marker → exit 0. That is the case for a settings file that has only the older single `PostToolUse` entry, without `PreToolUse`.

A shell command that fails is not checked: Claude Code reports it as `PostToolUseFailure`, not `PostToolUse`, so the launcher does not run after it. Subagents' shell commands are covered like the main session's.

The launcher is old-syntax CommonJS so that an unsupported Node can still parse it and print the version message instead of a syntax error. `node .claude/hooks/eversis-validate-spec.cjs --self-test` resolves the validator exactly as a hook run does, validates a built-in bad plan held in memory, and prints `eversis-validate-spec self-test: ok` (exit 0) only when gaps are reported; any problem exits 1 with the reason. It reads no project spec file and writes nothing.

**Windows:** Claude Code runs hook commands through Git Bash when it finds one, and otherwise through PowerShell, where `${CLAUDE_PROJECT_DIR}` may not expand. Claude Code on Windows needs Git Bash for the hook — the same tool the installer already needs.

### Plan Reviewer write guard

`.claude/hooks/eversis-plan-review-guard.cjs` is copied from [`assets/eversis-plan-review-guard.cjs`](./assets/eversis-plan-review-guard.cjs) as is (it has no framework prefix placeholder, so `HOOK_SOURCES` registers it with `prefix: false`) with the GENERATED marker appended. It has **no** `.claude/settings.json` entry: only the generated Plan Reviewer agent file names it in its own `hooks` block (see "Plan Reviewer write limit" above), so it runs only while the Plan Reviewer is active and never blocks another role.

It reads the `PreToolUse` JSON on stdin and allows a `Write`, `Edit`, `MultiEdit` or `NotebookEdit` only when the file name ends with `.plan-review.md` and the file lies under `docs/specs/` or `specifications/` inside the project. A raw `..` segment is refused; the project root and the nearest existing folder are taken by their real paths (a symlinked folder that points out of the project or out of the spec folders is refused), and the remaining new segments are checked as plain names. A `Write` over an existing report is refused, because a later review is appended with `Edit`. A refusal, unparsable input or a missing path exits 2 with one line on stderr, which Claude Code shows to the model.

`node .claude/hooks/eversis-plan-review-guard.cjs --self-test` builds a throwaway project under the OS temp folder, checks fixed allow and refuse cases, removes it and prints `eversis-plan-review-guard self-test: ok` (exit 0). `--doctor` runs it next to the spec launcher self-test, because a missing guard or an exit code other than 2 does not block in Claude Code. Bash writes are not enforced, and the write limit is not yet verified by hand (see "Plan Reviewer write limit").

### Research gate guard

`.claude/hooks/eversis-research-gate-guard.cjs` refuses a write or edit of a plan while the research gate of its task is open. It is copied as is from [`assets/eversis-research-gate-guard.cjs`](./assets/eversis-research-gate-guard.cjs) (`prefix: false`) with the GENERATED marker appended. Next to it the generator writes `.claude/hooks/eversis-gate-state.cjs`, copied from [`assets/eversis-gate-state.cjs`](./assets/eversis-gate-state.cjs). That file is the gate-state reader: it reads the research file and pairs it with the plan. The guard only decides whether a path is a guarded plan; it never parses Markdown and never pairs files itself. The reader's header comment is the contract.

The installer's settings merge writes one framework entry for it in `.claude/settings.json`. In a new `PreToolUse` array it comes after the spec artifact guard's `Bash` entry; an existing install gets it appended at the end of `PreToolUse` on its next `--upgrade --sync`:

```json
"PreToolUse": [
  {
    "matcher": "Write|Edit|MultiEdit",
    "hooks": [
      { "type": "command", "command": "node \"${CLAUDE_PROJECT_DIR}/.claude/hooks/eversis-research-gate-guard.cjs\"" }
    ]
  }
]
```

The entry is written only when the launcher exists in the target, and removed otherwise (also when Claude is deselected). It is a settings entry, so it runs in the main session and inside subagents.

**Guarded plans.** A `Write`, `Edit` or `MultiEdit` whose `file_path` has no raw `..` segment and whose real path is inside the project, under `docs/specs/`, with a name ending in `.plan.md`. The plan may sit directly in `docs/specs/` or in a task folder at any depth. The project root comes from `CLAUDE_PROJECT_DIR`, else the hook input `cwd`, else the process folder, taken by its real path. Paths are matched case-sensitively. A `*.research.md`, a `*.plan-review.md` and every other file are allowed.

**Approved gate.** The reader looks only at the `## Human gates` section of each paired research file (up to the next `## ` heading, outside code fences). The research gate is the list item whose text, without `~~`, starts with `Approve research` (any case). The gate is approved when the `Approve research…` text is struck through with `~~…~~` and, after the struck text, one of these holds:

- a non-empty backtick quote on the gate line;
- a non-empty double quote on the gate line: `"…"`, `“…”`, `„…”` or `„…“`;
- a backtick quote that opens on the gate line and closes on a later line of the same list item. The next list item, the next `## ` heading, a code fence or the end of the section cuts it, and the gate stays open.

The recommended form is ``1. ~~Approve research~~ — 2026-01-02 (`ok`)``. A date is not required. Everything else is open: struck through with no quote, not struck through (even with a quote), an empty quote, a double quote that does not close on the gate line, or a cut backtick quote. Single quotes and `«…»` are not quotes. A research file with no `## Human gates` section or no research gate item (for example an older `- [x] Research approved` line) has no gate.

**Pairing.** The reader pairs the plan with research files by the plan's place under `docs/specs/`:

| Plan | Paired research files |
|------|-----------------------|
| In a task folder: `docs/specs/<task>/…/<name>.plan.md` | Every `*.research.md` directly in `docs/specs/<task>/` (no sub-folders) |
| Directly in `docs/specs/`: `docs/specs/<stem>.plan.md` | Every `<r>.research.md` directly in `docs/specs/` with the same stem (`<r>` equals `<stem>`), or with the same task key (`<r>` equals `<key>` or starts with `<key>-` or `<key>.`) |

The task key of a stem is the lowercase leading match of `^[a-z][a-z0-9_]*-[0-9]+`, when it is followed by the end of the stem, `-` or `.`. So `proj-1230.research.md` is not paired with `proj-123.plan.md`. Names are compared without case; the `.plan.md` and `.research.md` suffixes are case-sensitive. The two layouts never mix: a plan in a task folder never reads research files directly in `docs/specs/`, and a plan directly in `docs/specs/` never reads a task folder. When several research files pair with one plan, the worst state wins (`invalid`, then `open`, then `approved`, then no gate). No paired file means no gate.

**Decision.**

| Case | Result |
|------|--------|
| Not a guarded plan, or input that cannot be parsed or resolved | Allowed (exit 0, no output) |
| Guarded plan; no gate, or gate approved | Allowed (exit 0, no output) |
| Guarded plan; gate open, or a paired research file cannot be read | Refused: exit 2 and one line on stderr |
| The reader is missing, fails to load, throws or gives an unknown state, in the main session (no `agent_id` in the hook input) | `PreToolUse` `permissionDecision: "ask"` on stdout, exit 0: the person decides. A `-p` run also gets `ask`, because the hook input does not tell it from an interactive session |
| The same, in a subagent | Refused: exit 2 and the reason |

The refusal line starts with `eversis-research-gate-guard: refused:`, then names the research file and the open gate line or the reason. It says that the plan waits until the person approves the research and the approval is recorded, and how to record a real approval from a later message (the recommended form above). It ends with the person-only way out: the person, not the agent, can correct the gate or write the plan; the agent must not edit the gate to get past the guard. It never echoes the hook input.

**Self-test.** `node .claude/hooks/eversis-research-gate-guard.cjs --self-test` loads the reader next to the launcher (a missing or broken reader fails it), builds throwaway projects under the OS temp folder, checks fixed cases (task folders and plans directly in `docs/specs/`), removes them and prints `eversis-research-gate-guard self-test: ok` (exit 0). It reads and writes nothing in the project. `--doctor` runs it, and also checks that a `PreToolUse` entry whose matcher covers `Write` and `Edit` runs the guard.

**Known limits.**

- The guard trusts `## Human gates`. That section is plain text which the agent can edit, so an approval the agent writes itself still passes. The reader cannot tell a self-recorded approval from a real one and does not judge the quote.
- Shell (`Bash`) and MCP writes of a plan are not blocked.
- The Implement readiness block is not checked.
- A missing launcher, or an exit code other than 2, does not block the write: Claude Code fails open. This is why `--doctor` runs the self-test.
- A plan directly in `docs/specs/` whose name has no task key is not paired with a research file of an unrelated name (for example `notatki.plan.md` and `proj-123.research.md`), so that research file does not guard it.

## The validator

The hook is a thin launcher; the checks live in the host-neutral `scripts/validate-spec-artifacts.mjs`, which any host or person can run directly:

```bash
node scripts/validate-spec-artifacts.mjs docs/specs/proj-123-context-management/proj-123-context-management.plan.md
node scripts/validate-spec-artifacts.mjs --report docs/specs
node scripts/validate-spec-artifacts.mjs --help
```

Required headings are read at run time from the templates (`.ai/skills/eversis-task-analysing/research.example.md` and `.ai/skills/eversis-creating-implementation-plans/plan.example.md`), so a template change needs no validator change. A research file needs every template H2 and the H3s under `## Gathered Information` and `## Current Implementation Status`. A plan needs every template H2 (including `## Human gates`), each `#### Task` needs a `[CREATE]`, `[MODIFY]` or `[REUSE]` marker, a `**Files:**` line and a `**Definition of Done**` block, and the last phase must be Code Review. Extra sections are allowed. A section missing from an existing file may be filled with one line such as "No data — section added during DELTA <date>", recorded in a Changelog row.

Exit codes: in `<file>` mode 0 when every file passes, 1 when at least one has gaps, 2 for a usage or I/O error. `--report <dir>` lists every non-compliant file and exits 0 after the walk (2 on a usage or I/O error); it is informational and stays out of CI.

## Generated rule ids

| id | Source | Emit target |
|----|--------|-------------|
| `eversis-agent-core` | `.ai/rules/orchestration/agent-core.md` | `CLAUDE.md` H2 section |
| `eversis-testing-and-terminal` | `.ai/rules/orchestration/testing-and-terminal.md` | `CLAUDE.md` H2 section |
| `eversis-accessibility` | `.ai/rules/frontend/accessibility.md` | `.claude/rules/eversis-accessibility.md` (`paths:` frontmatter — **not** a `CLAUDE.md` section) |
| `eversis-engineering-manager` | `.ai/rules/orchestration/engineering-manager.md` | `CLAUDE.md` H2 section |
| `eversis-code-reviewer` | `.ai/rules/architecture/code-reviewer.md` | `CLAUDE.md` H2 section |
| `eversis-fine-handoff` | `.ai/rules/orchestration/fine-handoff.md` | `CLAUDE.md` H2 section |
| `eversis-spec-driven-development` | `.ai/rules/orchestration/spec-driven-development.md` | `CLAUDE.md` H2 section |

`id` / `source` parity with [`adapters/cursor/rule-map.yaml`](../cursor/rule-map.yaml). Source of packaging metadata: [`rule-map.yaml`](./rule-map.yaml). Emit target is derived automatically at generate time — `adapters/claude/generate.mjs` reads `globs:` for each id from the **Cursor** map (`adapters/cursor/rule-map.yaml`, the single source of truth for which rules are glob-scoped) and routes non-empty-`globs` ids to `.claude/rules/*.md` instead of an inline `CLAUDE.md` section. Nothing to configure in the Claude map itself — it stays free of Cursor packaging fields, per the existing `globs`/`alwaysApply`/`description`/`output` ban in `validateRule`.

## Exceptions (not generated)

| Item | Reason |
|------|--------|
| Prompt content mirrors | `.claude/commands/*.md` are thin pointers, not full prompt copies — SSOT stays under `.ai/prompts/` |
| BA Docs rules | Not in Cursor MVP map — same exclusion here |
| Consumer `eversis-project-stack.mdc` (Cursor) | **Consumer-owned** — never overwrite without opt-in |
| Consumer `.claude/CLAUDE.md` | **Consumer-owned** — seeded once by the installer, never regenerated (see Consumer project notes) |
| Monorepo area / path globs | **Not generated** by this adapter — area path scoping is a separate concern (installer area profiles in [`../profiles/`](../profiles/README.md); see [`isolation-strategy.md`](../../docs/architecture/isolation-strategy.md) §8.2) |
| `.claudeignore` | **Shipped** at repo root (part of the ignore triad `.cursorignore` / `.claudeignore` / `.opencodeignore`), but **not enforced by Claude Code** — it is a class source only; the installer regenerates `permissions.deny` in `.claude/settings.json` from it on every run (see [`isolation-strategy.md`](../../docs/architecture/isolation-strategy.md) §8.1) |

`.claude/rules/*.md` (glob-scoped rules) and native `.claude/commands/` / `.claude/skills/` are **no longer deferred** — see "Generated rule ids", "Generated commands", and "Generated skills" above. They were deferred in the first version of this adapter; that decision was revisited and shipped alongside this framework's claude-code-setup work.

## Consumer project notes

- **Do not hand-edit** the generated `CLAUDE.md`, `.claude/commands/*.md`, or `.claude/rules/*.md` — all three are overwritten on the next `sync:adapters` / Claude generate run. The same applies to `.claude/agents/eversis-*.md` and `.claude/hooks/eversis-*.cjs`.
- Claude Code does **not** load Cursor `.cursor/rules/*.mdc`, and does **not** auto-read `AGENTS.md` — put consumer stack, area map, and skills policy in **`.claude/CLAUDE.md`** instead (seeded once by the installer's `scaffold_project` — `templates/claude-CLAUDE.template.md` — never regenerated). This is the Claude Code equivalent of Cursor's `eversis-project-stack.mdc`. When `AGENTS.md` also exists, the seeded `.claude/CLAUDE.md` starts with `@AGENTS.md` so the shared orientation map is still loaded.
- Skills resolve two ways: **natively** via `.claude/skills/` (linked/copied by the installer from `.ai/skills/eversis-*/`, discoverable in the `/` menu unless `user-invocable: false`), or via MCP **`eversis-collections`** (or by reading `.ai/skills/*/SKILL.md` from the framework home / vendor path directly).

## Requirements

- Node.js 22+ (stdlib only; no npm install)
- Run from the **repository root** (directory that contains `.ai/` and `adapters/`)
