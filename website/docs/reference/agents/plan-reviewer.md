---
sidebar_position: 2
title: Plan Reviewer
---

# Plan Reviewer Agent

**Delegated prompt:** [Review Plan](../prompts/internal/review-plan) (via `@eversis-implement`; the Architect starts it once per plan scope, after the plan passes the structure check)

The Plan Reviewer is an internal role that stress-tests implementation plans before code is written. It challenges the plan for likely failure modes, hidden assumptions, sequencing traps, integration mismatches, migration and data risks, and false confidence in testing.

## Responsibilities

- Stress-testing the plan against the research context to expose likely failure modes.
- Checking that referenced files, functions, classes, integrations, and patterns actually exist in the codebase.
- Surfacing hidden assumptions, sequencing traps, dependency order issues, and migration or data risks.
- Challenging integration boundaries, rework risk, and false confidence in test coverage.
- Producing a structured review report with a verdict for the Architect, who writes the dispositions. The report says nothing about the person's approval: the Engineering Manager owns the plan gate.

## What It Produces

- A failure-oriented review report with a binary verdict (`APPROVED` or `REVISIONS NEEDED`), top risks, assumptions, rework triggers, and any blocking gaps.
- The report is saved as `<key>-<topic>.plan-review.md` alongside the plan in `docs/specs/<key>-<topic>/` (or `specifications/<key>-<topic>/`).

### Report header and append-only blocks

Each review is one block. Its header names the reviewed plan path, the research file path, the `Reviewed Plan Revision` (the plan's `Plan Revision` from `Task Details`; 1 when the row is missing), the review date and the verdict. When the report already exists, a later review is appended as a new block at the end; earlier blocks and the Architect's `Dispositions` are never edited. An older block without `Reviewed Plan Revision` counts as a review of revision 1.

### Six BLOCKER categories

A finding is a `BLOCKER` only when it names one of these six categories and gives **evidence**, **consequence** and **minimum correction**:

1. Invalid architecture.
2. Security, privacy or authentication.
3. Unsupported irreversible or high-cost decision.
4. Integration, data, migration, rollout or rollback failure.
5. Unresolved execution-critical decision (open on the critical path, with no Architect default).
6. Contradiction with research or omitted requirement.

Style, wording, template conformance, command syntax and bookkeeping are at most a WARNING or a SUGGESTION. A `❓ Open` row in the plan's Open Questions does not stop the review: with an Architect default marked "confirm at the plan gate" it becomes a question for the person.

### Dispositions

The reviewer writes only the empty `Dispositions (Architect)` heading and table header. The Architect then appends one row per BLOCKER: `fixed`, `accepted` (with an evidence-based justification) or `escalated` (the person decides), with the `Plan Revision` after the fix. A BLOCKER never starts another review; a material fix raises the `Plan Revision`, and the plan gate says "review covers revision N, current revision N+1".

## Tool Access

| Tool | Usage |
| --- | --- |
| Context7 | Verify framework or library assumptions when the plan references them |
| Sequential Thinking | Evaluate trade-offs, phase ordering, and over-engineering risk |
| Cursor Agent | Inspect the plan, research file, rules, and referenced code |
| Claude Code subagent | `.claude/agents/eversis-plan-reviewer.md` with `Read`, `Grep`, `Glob`, `Bash`, `Write` and `Edit`; it may write only the report (see [Write limit](#write-limit)) |

## Skills Loaded

- `eversis-architecture-designing` — Evaluate architectural shape, phase coherence, and trade-offs.
- `eversis-creating-implementation-plans` — Verify plan template, structure, and definition-of-done compliance.
- `eversis-codebase-analysing` — Verify plan references against the actual codebase.
- `eversis-technical-context-discovering` — Check pattern consistency against established conventions.
- `eversis-implementation-gap-analysing` — Compare what exists with what the plan proposes.
- `eversis-sql-and-database-understanding` — When the plan includes database schema, migration, or query changes.

## How It Is Used

- It is not invoked directly by users.
- **Once per plan scope.** The Architect starts it after it fills Technical Context and the plan passes the structure check, before you approve the plan; you see the review summary, with the dispositions, at the plan gate. A new plan scope (`Plan: REFRESH` for a new QA or ticket scope) starts a new lifecycle with one review.
- **No review rounds.** A BLOCKER fix, a change you ask for at the plan gate or a finding during implementation starts no new review, even when it raises the `Plan Revision`. Another review of the same scope runs only when you ask for one explicitly; it reviews the current revision and is appended to the report.
- **Skip test.** When `<key>-<topic>.plan-review.md` already holds a review block for the current plan scope, no new review starts, whatever its verdict.
- **Engineering Manager fallback.** When the Architect cannot start a subagent (no subagent nesting, for example `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=1`, or no Plan Reviewer agent type), it returns `plan review not started: <reason>`. The Engineering Manager then starts the Plan Reviewer itself and sends the Architect `review: dispositions <report path>`. In a Cursor-only install there is no Plan Reviewer agent file: the Engineering Manager runs the prompt, possibly in the same session, and the gate says so.
- **Pi.** Pi has no subagents: the review runs in a separate, clean Pi session through `eversis_independent_review` with `mode: "plan"`. That session has no `edit` or `write` tool and returns the report text; the main session saves it verbatim and appends `Dispositions`. If the separate session cannot start, a plan review in the main session starts with `Review context: same session as planning (not independent)`.
- **Returned text.** Whenever the reviewer returns the report text instead of writing it, the role that started it saves the text verbatim (as a new block when the file exists) and never edits it.

## Write limit {#write-limit}

The Plan Reviewer may write only files named `*.plan-review.md` under `docs/specs/` or `specifications/` inside the project, and never edits the plan, the research or any other file.

| Host | How the limit is applied |
| --- | --- |
| Claude Code | A `hooks` block in `.claude/agents/eversis-plan-reviewer.md` runs `.claude/hooks/eversis-plan-review-guard.cjs` before each `Write`, `Edit`, `MultiEdit` or `NotebookEdit`. The guard refuses any other path and refuses `Write` over an existing report (append with `Edit`). Claude Code runs agent-file hooks only while that subagent is active and, for a project agent, only after you accept workspace trust; exit code 2 blocks the write, any other non-zero exit does not. Bash writes are not enforced. The write limit is not yet verified by hand. |
| Cursor | An instruction in the agent body only. Cursor ignores the `tools` list, and whether it runs the agent file's `hooks` block is unverified, so treat the limit as not enforced. |
| Pi | The review session has no `edit` or `write` tool and keeps the `bash` write guard; it cannot write the report at all, so the main session saves it. |

## Handoffs

- **From** [Architect](./architect) — `.plan.md` ready for plan review (or from the [Engineering Manager](./engineering-manager) in the fallback).
- **To** the role that started it — the report path, the `Reviewed Plan Revision` and the verdict. The [Architect](./architect) appends the dispositions and returns the gate content.
- **To** you, through the [Engineering Manager](./engineering-manager) — the review summary at the plan gate, whatever the verdict.
