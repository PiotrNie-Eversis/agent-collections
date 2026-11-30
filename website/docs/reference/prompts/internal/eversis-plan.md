---
sidebar_position: 10
title: "Plan"
slug: plan
prompt_role: "Architect"
prompt_description: "Prepare detailed implementation plan for given feature."
upstream_agent: "eversis-architect"
---
# eversis-plan

:::info
Not invoked directly by users. To trigger implementation planning, use the [eversis-implement](../public/eversis-implement.md) public prompt — the [Engineering Manager](../../agents/engineering-manager) will automatically delegate to the [Architect](../../agents/architect) when a plan is needed.
:::

**Agent:** Architect 
**File:** `.ai/prompts/internal/eversis-plan.md`

Creates a detailed, phased implementation plan from the research context.

## How It's Triggered

```text
eversis-implement
<JIRA_ID or task description>
```

In **Cursor**, attach the **Implement** prompt (`eversis-implement`) from the path above; the Engineering Manager delegates to this internal prompt when the workflow requires it.

The Engineering Manager identifies that no implementation plan exists and delegates planning to the Architect automatically.

## What It Does

1. **Analyzes context** — Reviews the `.research.md` file and cross-checks with best practices.
2. **Analyzes tech stack** — Identifies domain-specific best practices.
3. **Verifies current implementation** — Searches the codebase for existing components, functions, and utilities related to the feature.
4. **Persists technical context** — Captures project conventions, standards, and test commands in the plan's **Technical Context** section for downstream implementers.
5. **Designs the solution** — Uses `eversis-architecture-designing` for architecture and trade-offs.
6. **Authors the plan** — Delegates structure, WIG, tasks, and DoD rules to `eversis-creating-implementation-plans`.
7. **Addresses security and scope** — Security considerations, acceptance criteria, and out-of-scope improvements.

## Skills Loaded

- `eversis-architecture-designing` — Architecture design process.
- `eversis-creating-implementation-plans` — Plan template, structure, and definition-of-done rules (`plan.example.md`).
- `eversis-codebase-analysing` — Analyze existing codebase.
- `eversis-implementation-gap-analysing` — Verify what exists vs what needs to be built.
- `eversis-technical-context-discovering` — Understand project conventions and patterns.
- `eversis-sql-and-database-understanding` — When the feature involves database changes.

## Output

A `.plan.md` file placed in `docs/specs/<key>-<topic>/` (or `specifications/<key>-<topic>/`). The topic is at most three hyphen-separated words. The plan file name repeats the folder name:

```text
docs/specs/
 proj-123-context-management/
 proj-123-context-management.research.md
 proj-123-context-management.plan.md ← new
```

The plan includes Wildly Important Goal, Technical Context, checklist-style phases, tasks with `[CREATE]`/`[MODIFY]`/`[REUSE]` action types, `Files:` per task, acceptance criteria, and security considerations.

When the plan passes the structure check, the Architect starts the Plan Reviewer once per plan scope with [`eversis-review-plan.md`](./eversis-review-plan.md), appends a disposition for each BLOCKER and returns the gate content (see **Plan review (Architect)** below). The Engineering Manager starts the Plan Reviewer only as a fallback, when the Architect cannot. The person then approves the plan together with the review summary; the approval is bound to the plan's `Plan Revision`.

:::tip
Review the plan thoroughly, together with the plan-review summary and the Architect's dispositions. Confirm scope, phases, and acceptance criteria before implementation. When the gate says "review covers revision N, current revision N+1", the changes since the review were not reviewed again; you may ask for a new plan review before approving.
:::

---

## Executable prompt (attach in Cursor)

Analyze the feature context for the provided task or Jira ID and prepare a detailed implementation plan that a software engineer can follow step by step to deliver the feature.

Use the required skills to understand the feature, design the solution, and author the plan artifact.

The file outcome should be a markdown file whose name repeats the folder name with a `.plan.md` suffix (e.g., `proj-123-context-management.plan.md`). Place it in `docs/specs/<key>-<topic>/` (or your team's `specifications/<key>-<topic>/` folder). The topic is at most three hyphen-separated words.

## Required Skills

Before starting, load and follow these skills:

- `eversis-architecture-designing` - for the architecture design process
- `eversis-creating-implementation-plans` - for the plan structure, definition-of-done rules, and output template (`plan.example.md`)
- `eversis-codebase-analysing` - for analyzing the existing codebase
- `eversis-implementation-gap-analysing` - for verifying what exists vs what needs to be built
- `eversis-technical-context-discovering` - for understanding project conventions and patterns
- `eversis-sql-and-database-understanding` - when the feature involves database schema design, data model changes, migrations, or query-heavy implementation

## Workflow

1. **Analyze context**: Review the feature context file (`.research.md`) thoroughly to understand the requirements and scope. Cross-check with industry, domain, and company best practices.
2. **Analyze tech stack**: Understand the project's tech stack, industry, and domain to identify best practices for implementation.
3. **Verify current implementation**: Before planning, perform a thorough analysis of the existing codebase:
 - Use semantic search to find components, functions, hooks, utilities, or files related to the feature requirements.
 - Identify what is already implemented and functional.
 - Identify what exists but needs modification or extension.
 - Identify what needs to be created from scratch.
 - Document findings in the "Current Implementation Analysis" section.
4. **Persist technical context**: During steps 2–3, capture all discovered project conventions, coding standards, architecture patterns, tech stack details, testing patterns, and relevant project rules. Save them in the **"Technical Context"** section of the plan file. This section is critical — downstream implementation agents will read it to avoid redundant codebase analysis. Be thorough: include framework conventions, naming patterns, test commands, linting rules, and any project-specific standards.
5. **Understand project standards**: Review project best practices and quality standards (check `AGENTS.md`, `.cursor/rules/`, and `docs/context/`). Incorporate findings into the "Technical Context" section.
6. **Design the solution architecture using `eversis-architecture-designing`**: Design the solution architecture (components, interactions, data flows, trade-offs) before structuring it into a plan.
7. **Create the implementation plan using `eversis-creating-implementation-plans`**: Delegate ALL plan content to `eversis-creating-implementation-plans`, including task definition, security considerations, UI verification where applicable, the plan save pattern, bug-fix planning, scope control, and duplication avoidance.
8. **Run the plan review steps**: Follow **Plan review (Architect)** below: Technical Context, the structure check, the one start of the Plan Reviewer (when the review instruction says so), the `Dispositions`, and the gate content you return.

In case of any ambiguities or missing information for the planning, ask for clarification before finalizing the plan.

Update the plan file after each interaction if new information is gathered.

## Plan review (Architect)

This section is the single source of the Architect's plan review procedure. The orchestration skill (`eversis-orchestrating-implementation`) and the Architect role description point here and repeat only the instruction values and the fallback line.

You start the Plan Reviewer once per plan scope. A plan scope is the plan for one research scope; a new scope (`Plan: REFRESH` for a new QA or ticket scope) starts a new lifecycle with one review. A change at the plan gate, a finding during implementation or a fix of a BLOCKER does not start a review.

### Review instruction

The Engineering Manager sends one review instruction in every delegation:

| Instruction | What you do |
| --- | --- |
| `review: start` | Do the plan work, then start one plan review of the current `Plan Revision`. When the report already exists, the new review is appended to it as a new block. |
| `review: none` | Do the plan work only. Start no review. Raise the `Plan Revision` for a material change. |
| `review: dispositions <report path>` | Start no review. Read that report, reject a bad result, append `Dispositions`, raise the `Plan Revision` for material fixes, and return the gate content. The Engineering Manager started the Plan Reviewer itself (fallback). |
| No instruction | Start no review when `<key>-<topic>.plan-review.md` already holds a review block for this plan, and say so in your final message ("no plan review started: the report already holds a review block for this plan"). Start one only when no report exists. |

### Procedure

Run these steps in this order:

1. **Plan work.** Write or refresh the plan (Workflow steps 1-7 above), or make the requested change. Follow the `<plan-revision>` principle of `eversis-creating-implementation-plans`: a new plan starts at `Plan Revision` 1; a material change (goal, scope, phases, task content, Files, DoD, verification, security; when in doubt, material), also an edit the person made in the file, raises the `Plan Revision` by one with a Changelog reason; typography, formatting, checkboxes, Changelog rows and the approval record do not. Never record the person's approval yourself.
2. **Technical Context.** Make sure the plan's **Technical Context** section is populated before any review: the Plan Reviewer checks it, and filling it can change the plan.
3. **Structure check.** Run `node scripts/validate-spec-artifacts.mjs <plan file>` and fix the plan until it passes. Run it again after every later plan edit in this run.
4. **Start the Plan Reviewer once** (only with `review: start`, or with no instruction and no report). Start the Plan Reviewer as a subagent with `eversis-review-plan.md`, and pass the plan path, the research path and the spec folder. Start it once; never start a second review in the same run. When you cannot start it (no subagent tool, no Plan Reviewer agent type, or nesting turned off), do not review the plan yourself: return the line `plan review not started: <reason>` with the plan path and the current `Plan Revision`, and stop. The Engineering Manager starts the reviewer as a fallback and then sends you `review: dispositions <report path>` in a new run.
5. **Check the result.** The report `<key>-<topic>.plan-review.md` sits next to the plan. When the reviewer returned the report text instead of writing it, save that text verbatim as the report (append it as a new block when the file exists); never edit it. Do not accept a failed review, a review block with no verdict, or a review of another `Plan Revision`: append a short note under that block saying why it was not accepted, and return that reason with the gate content, so the person decides whether to run the review again or stop.
6. **Append `Dispositions`.** Under the latest review block, append the `## Dispositions (Architect)` table from `plan-review.example.md`, with one row per BLOCKER: `fixed`, `accepted` (with an evidence-based justification) or `escalated` (the person decides), plus the `Plan Revision` after the fix and a note. With no BLOCKER, write one row `none`. Never edit the reviewer's text, verdict or earlier blocks.
7. **Fix and raise the revision.** Make the fixes you marked `fixed`. When the fixes are a material change, raise the `Plan Revision` by one and write the reason in the Changelog (for example "Plan Revision 1 → 2: B1 fixed after the plan review"). Run the structure check again. Start no new review.
8. **Return the gate content.** In your final message, return: the plan path; the current `Plan Revision`; the reviewed revision and its verdict; where the review ran (Architect subagent, Engineering Manager fallback, separate Pi session, or same session) and who saved the report when the reviewer returned text; each BLOCKER with its category and disposition; the fixes since the review, with "review covers revision N, current revision N+1" when the revision went up; the WARNINGs; the unproven assumptions; the questions for the person; and the Architect defaults marked "confirm at the plan gate". Do not ask the person for approval; the Engineering Manager shows the plan gate.

With `review: none`, run steps 1-3 and 8; in step 8 report the latest review block and, when the revision went up, the gap "review covers revision N, current revision N+1" with the changes. With `review: dispositions <report path>`, skip steps 1-4 and run steps 5-8 on that report (step 7 makes the plan fixes and runs the structure check).

<!-- Eversis port; upstream: eversis-plan:v3 -->

<!-- GENERATED by adapters/website/generate-prompts.mjs from .ai/prompts/ — do not edit; run `npm run sync:website-docs` -->
