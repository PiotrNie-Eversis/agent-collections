---
sidebar_position: 11
title: "Review Plan"
slug: review-plan
prompt_role: "Plan Reviewer"
prompt_description: "Stress-test an implementation plan before coding begins."
upstream_agent: "eversis-plan-reviewer"
---
# eversis-review-plan

:::info
Not invoked directly by users. To trigger plan review, use [eversis-implement](../public/eversis-implement.md) — the Architect starts the Plan Reviewer once per plan scope, after the plan passes the structure check. The Engineering Manager starts it only as a fallback, when the Architect cannot. Another review runs only on the person's explicit request or for a new plan scope; there are no review rounds.
:::

**Agent:** Plan Reviewer 
**File:** `.ai/prompts/internal/eversis-review-plan.md`

Stress-tests implementation plans for likely failure modes, hidden assumptions, and costly rework before code is written.

## How It's Triggered

```text
eversis-implement
<JIRA_ID or task description>
```

The Architect starts the Plan Reviewer with this internal prompt once per plan scope: after it creates or refreshes the `.plan.md` file, fills Technical Context and the plan passes the structure check, and before the person approves the plan. The Engineering Manager starts it only as a fallback, when the Architect cannot start it (no subagent nesting on the host, or a Cursor-only install, where the prompt may run in the same session). The review summary, with the Architect's dispositions for each BLOCKER, is shown at the plan gate.

There are no review rounds. A change at the plan gate or a finding during implementation does not start a new review, even when it raises the `Plan Revision`; the gate then says which revision the review covers. Another review runs only when the person explicitly asks for one (one review of the current revision, appended to the report) or for a new plan scope (`Plan: REFRESH` for a new QA or ticket scope).

## What It Does

1. Reads the research file first so the review stays grounded in requirements.
2. Reads the plan and checks phases, tasks, Technical Context, and definitions of done.
3. Runs challenge-domain, failure-mode, assumption, codebase-reality, and sequencing passes.
4. Surfaces substantive execution risks (target 5–10 when evidence supports them).
5. Saves a failure-oriented review report with binary verdict `APPROVED` or `REVISIONS NEEDED`.
6. Runs once per plan scope. The Architect, not the reviewer, appends a disposition for each BLOCKER (fixed, accepted with evidence-based justification, or escalated to the person) and raises the `Plan Revision` for a material fix; no new review starts. The verdict, the BLOCKERs with their dispositions and the WARNINGs go to the plan gate summary.

## Skills Loaded

- `eversis-architecture-designing` — Evaluate architectural shape, phasing, and trade-offs.
- `eversis-creating-implementation-plans` — Verify plan template, structure, and definition-of-done rules.
- `eversis-codebase-analysing` — Verify plan references against actual codebase state.
- `eversis-technical-context-discovering` — Check pattern consistency against established conventions.
- `eversis-implementation-gap-analysing` — Validate what exists vs what the plan proposes.
- `eversis-sql-and-database-understanding` — When the plan includes schema, migration, indexing, or query changes.

## Output

A `<key>-<topic>.plan-review.md` file in `docs/specs/<key>-<topic>/` (or your team's `specifications/<key>-<topic>/`) alongside the plan. The topic is at most three hyphen-separated words.

---

## Executable prompt (attach in Cursor)

Stress-test the implementation plan for the provided task. Assume the architect likely produced a basically correct plan, then look for the strongest reasons it could still fail in implementation, create expensive rework, or give false confidence. The primary deliverable is the full structured review document saved as `<key>-<topic>.plan-review.md` alongside the plan in the same specifications directory (`docs/specs/<key>-<topic>/` or `specifications/<key>-<topic>/`).

This review is one check of one plan revision. Keep BLOCKERs for serious problems in the six categories below, so the one review counts; everything else is a WARNING or a SUGGESTION.

## Required Skills

Before starting, load and follow these skills:

- `eversis-architecture-designing` — evaluate whether the proposed shape, phasing, and trade-offs are likely to fail in execution or create costly rework
- `eversis-creating-implementation-plans` — verify the plan complies with the owned plan template, structure, and definition-of-done rules
- `eversis-codebase-analysing` — verify critical references, dependencies, and abstractions against actual codebase state
- `eversis-technical-context-discovering` — check repo conventions or established abstractions only when they materially affect execution risk
- `eversis-implementation-gap-analysing` — validate what exists vs what the plan assumes must already be available
- `eversis-sql-and-database-understanding` — when the plan includes schema changes, migrations, data backfills, indexing, or query risks

## Challenge Domains

You MUST actively probe every domain on every review, even when the conclusion is that no issue was detected:

- **Technology and stack decisions** — choices that differ from research context, prior iterations, team expertise, or established project patterns
- **Irreversible or high-cost decisions** — database engine, primary framework, deployment model, vendor lock-in, data model shape
- **Contradictions with research or prior context** — deviations from research or established direction without explicit justification
- **Scope gaps and silent omissions** — requirements from research with no tasks, flows mentioned but not planned
- **Cross-cutting decisions that propagate** — auth model, API contract shape, state management, shared code strategy, CI/CD assumptions
- **Build vs buy vs reuse** — building from scratch when libraries exist, or new dependencies when project patterns already solve the problem

## BLOCKER Categories

A finding is a `BLOCKER` only when it fits one of these six categories. Every BLOCKER names exactly one category and gives three fields: **evidence** (what in the plan, research or codebase shows the problem), **consequence** (what fails or must be redone if the plan is implemented as written) and **minimum correction** (the smallest plan change that removes the problem). A finding without evidence, consequence and minimum correction is not a BLOCKER.

1. **Invalid architecture** — the proposed shape cannot work in this codebase or host (for example, it relies on a component, contract or behaviour that does not exist). Give evidence, consequence, minimum correction.
2. **Security, privacy or authentication** — the plan opens a security hole, leaks private data or breaks authentication or authorization. Give evidence, consequence, minimum correction.
3. **Unsupported irreversible or high-cost decision** — the plan makes a decision that is hard or expensive to undo (data model, engine, framework, vendor, deployment model) with no support in the research or the plan. Give evidence, consequence, minimum correction.
4. **Integration, data, migration, rollout or rollback failure** — the plan breaks an integration, loses or corrupts data, has an unsafe migration, or has no way to roll out or roll back safely. Give evidence, consequence, minimum correction.
5. **Unresolved execution-critical decision** — a decision on the critical path (provider, stack, auth, integration contract, migration prerequisite) is open and has no Architect default. Give evidence, consequence, minimum correction.
6. **Contradiction with research or omitted requirement** — the plan contradicts the research or established direction without a stated reason, or a requirement or acceptance criterion from the research has no task. Give evidence, consequence, minimum correction.

**At most a WARNING or a SUGGESTION:** style, wording, template conformance, command syntax and bookkeeping (Changelog rows, checkbox state, numbering, link format). Never raise these to a BLOCKER.

## Workflow

1. **Read the research file** (`.research.md`) — understand requirements, acceptance criteria, and constraints the plan must address.

2. **Read the plan file** (`.plan.md`) — understand architecture, phases, tasks, and definitions of done. Read `Plan Revision` from `Task Details`; when the row is missing, the plan is revision 1. Do not stop on a `❓ Open` row in `## Open Questions`; apply the Open Questions rule in Review Requirements and continue the review.

3. **Challenge-domains pass** — For each challenge domain above, explicitly state whether an issue was found or not. Pay special attention to technology/stack choices that deviate from research context or prior iterations.

4. **Failure-modes pass** — Find the strongest reasons the plan may fail during implementation or cause major rework. Prioritize integration mismatches, unsafe migrations, coordination traps, weak rollout strategies, and brittle task breakdowns.

5. **Hidden-assumptions pass** — Identify assumptions unproven in this repository (files, abstractions, contracts, environment behavior, team coordination, data shape).

6. **Codebase-reality pass** — For every critical file, component, function, class, abstraction, or dependency the plan relies on: search the codebase, read the file, and flag references that do not match reality.

7. **Sequencing-and-feasibility pass** — Identify order-of-operations traps, risky migrations, rollback gaps, coordination issues, and test or rollout blind spots.

8. **Execution-critical decision gate** — Before final verdict, check for unresolved provider, vendor, stack, framework, auth, privacy, security, integration-contract, or migration-prerequisite decisions on the critical path. An unresolved one with no Architect default is a BLOCKER in category "unresolved execution-critical decision".

9. **Classify the findings** — Give every BLOCKER one of the six BLOCKER categories with evidence, consequence and minimum correction. Move every other finding to `WARNINGS` or `SUGGESTIONS`.

10. **Produce the report and binary verdict** — Write the full failure-oriented review report with final verdict (`APPROVED` or `REVISIONS NEEDED`) for `<key>-<topic>.plan-review.md` in the same specifications directory as the plan. The report is append-only:
    - When the file does not exist, create it with this review as its first block.
    - When the file exists, read it first and append this review as a new block at the end. Never edit, reorder or remove earlier review blocks or the Architect's `Dispositions` sections.
    - An earlier block without a `Reviewed Plan Revision` line counts as a review of revision 1.
    - When this session cannot write files (for example a separate Pi review session that has no write tools), do not save the report: return the complete report text of this review block as your final message, so the role that started the review saves it verbatim.

## Review Requirements

- Target 5–10 substantive findings when the evidence supports them; if fewer are found, state why the plan appears unusually robust.
- Attribute at least 2–3 findings to the challenge-domains pass when the evidence supports them.
- Do not pad the report with cosmetic, wording, or style-only notes.
- **Open Questions rule.** A `❓ Open` row in the plan's `## Open Questions` table does not stop the review. An open row on the critical path with no Architect default is a BLOCKER in category "unresolved execution-critical decision". An open row with an Architect default marked "confirm at the plan gate" is not a BLOCKER: list it under the questions section as a question for the person at the plan gate. Any other open row is at most a WARNING.
- A deviation from research context or prior established direction is a BLOCKER only in category "contradiction with research or omitted requirement", with evidence, consequence and minimum correction; a deviation the plan explains is at most a WARNING.
- Never modify the plan — only produce review reports.
- Never edit the Architect's `Dispositions` sections or earlier review blocks; append a new block instead.
- Never approve a plan with unresolved `BLOCKER` findings or execution-critical open decisions.
- **No approval text.** The verdict (`APPROVED` or `REVISIONS NEEDED`) is the review result only. The report says nothing about the person's approval or consent of the plan, and never records, asks for or implies it; the plan gate records that.

<output-specification>
Save the full structured review report as `<key>-<topic>.plan-review.md` alongside the plan (or return its text when the session cannot write files). The file is append-only: each review is one block, a later review is appended below the earlier blocks, and earlier blocks are never edited. Structure of one review block:

- `# Plan Review: {plan-file-name}` (a later block starts with a `---` line, then the same heading)
- Header: reviewed plan path, research file path, `Reviewed Plan Revision` (the plan's `Plan Revision` from `Task Details`; 1 when the row is missing), review date, and verdict (`APPROVED` or `REVISIONS NEEDED`)
- Summary counts for blockers, warnings, and suggestions
- `Challenge Domains` — one entry per domain with finding or explicit `no issue` note
- `Top Failure Modes`
- `Unproven Assumptions`
- `Most Likely Rework Triggers`
- `Questions the Architect Must Answer Before Coding` — also lists open rows with an Architect default marked "confirm at the plan gate", as questions for the person
- Findings grouped under `BLOCKERS`, `WARNINGS`, and `SUGGESTIONS`; each BLOCKER has the fields `Category` (one of the six BLOCKER categories), `Evidence`, `Consequence`, and `Minimum correction`
- `Verdict` — `APPROVED` or `REVISIONS NEEDED`
- `Dispositions (Architect)` — left for the Architect, who appends one row per BLOCKER after the review; the reviewer writes only the empty section heading and table header and never fills or edits it
</output-specification>

See also `.ai/skills/eversis-creating-implementation-plans/plan-review.example.md` for a skeleton (or MCP `eversis_skills_get` for `eversis-creating-implementation-plans`).

<!-- Eversis port; upstream: eversis-review-plan:v2 -->

<!-- GENERATED by adapters/website/generate-prompts.mjs from .ai/prompts/ — do not edit; run `npm run sync:website-docs` -->
