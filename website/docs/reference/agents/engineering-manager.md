---
sidebar_position: 4
title: Engineering Manager
---

# Engineering Manager Agent

**Rule pack (canonical template):** `.cursor/rules/eversis-role-engineering-manager.mdc`  
**In this repository:** attach **`.cursor/rules/eversis-engineering-manager.mdc`** when running **`@eversis-implement`** (docs: [Implement](../prompts/public/implement)).

The Engineering Manager orchestrates the **Implement** phase via **`eversis-orchestrating-implementation`** (loaded when you run **`@eversis-implement`**). It does not replace implementers — it follows the approved plan, delegates work by task type, and enforces human gates from **`eversis-agent-core.mdc`**.

## Delegation flow

```
Implementation plan
        │
        ▼
┌──────────────────────┐
│ Engineering Manager   │ ← Reads plan, delegates tasks
└──────────┬───────────┘
           │
     ┌─────┼─────┬─────┬─────┬─────┬─────┐
     ▼     ▼     ▼     ▼     ▼     ▼     ▼
    SE   E2E  DevOps Arch  CR   UIR   PE
```

The Engineering Manager is bound to the public prompt **`@eversis-implement`**. The canonical workflow lives in [Orchestrating Implementation](../skills/orchestrating-implementation) (`eversis-orchestrating-implementation` skill): Quick vs Full selection, planning readiness, task routing, UI verification gate, and Fine handoff.

## Agent Delegation

| Role | Handles | When used |
| --- | --- | --- |
| **Software Engineer** | Application code, features, bug fixes | Task involves writing or modifying application code |
| **E2E Engineer** | Playwright E2E | Task requires writing or updating E2E test suites |
| **DevOps Engineer** | Infrastructure, CI/CD, deployments | Task involves infrastructure changes or pipeline configuration |
| **Architect** | Codebase analysis, technical context, planning | Before implementation when plan or Technical Context is missing (via [Plan](../prompts/internal/plan)) |
| **Plan Reviewer** | Plan stress-test before coding | Started by the Architect once per plan scope, before you approve the plan (via [Review Plan](../prompts/internal/review-plan)); the Engineering Manager starts it only as a fallback |
| **Code Reviewer** | Code quality, best practices | After implementation and quality checks, in the same run |
| **Prompt Engineer** | LLM application prompts | Task involves designing, optimizing, or securing LLM prompts |
| **UI Reviewer** | Figma verification, visual correctness | After UI implementation, to verify against design specifications |

## How to Use

Attach **`@eversis-implement`**, optionally **`@.cursor/rules/eversis-engineering-manager.mdc`**, plus ticket text and `@docs/specs/` / `@docs/context/` as needed. In the IDE, internal delegates live under `.cursor/prompts/internal/`; on the docs site see [Research](../prompts/internal/research), [Plan](../prompts/internal/plan), [Implement UI](../prompts/internal/implement-ui), and related implement prompts.

See also the [Implement](../prompts/public/implement) workflow documentation page. On **Fine**, produce a QA comment draft per [eversis-fine-handoff](../skills/fine-handoff) — plus a domain-knowledge promotion draft when there is a candidate, and an As-Is Pack comment when that candidate has `confluence_url` (see [Workflow Overview](../../main-flow/workflow/overview#status-fine--handoff)).

## Tool Access

| Tool | Usage |
| --- | --- |
| **Atlassian** | Gathers Jira tickets and Confluence documentation for task context |
| **Sequential Thinking** | Decides which agent to delegate to when the task type is ambiguous |
| **Terminal** | Runs commands to verify environment state |
| **Cursor Agent** | Navigates the codebase and implementation plan |
| **Todo** | Tracks task completion within the plan |

## Key Behaviors

- **Delegates every task** — Never writes code itself; all implementation is routed to specialized agents.
- **Routes based on task type** — Application code → Software Engineer, E2E tests → E2E Engineer, infrastructure → DevOps Engineer, LLM prompts → Prompt Engineer.
- **Packages context automatically** — Each delegation includes structured context from the implementation plan.
- **Sends a review instruction** — Passes `review: start`, `review: none` or `review: dispositions <report path>` in every [Architect](./architect) delegation. The Architect starts the [Plan Reviewer](./plan-reviewer) once per plan scope; no new review starts when `.plan-review.md` already holds a review block for the current plan scope.
- **Plan review fallback** — When the Architect returns `plan review not started: <reason>` (no subagent nesting, a Cursor-only install), starts the Plan Reviewer itself, saves a report returned as text verbatim, and sends the Architect `review: dispositions <report path>` with the plan and research paths.
- **Uses Technical Context from the plan** — Skips redundant codebase discovery when the plan's Technical Context section is thorough.
- **Runs codebase analysis when needed** — Invokes the [Architect](./architect) when Technical Context is incomplete.
- **Respects human gates** — Stops for approval after research and after planning (the plan comes with the review summary) before broad code changes (`eversis-agent-core.mdc`). The plan gate lists each BLOCKER with its category and disposition, says where the review ran, shows "review covers revision N, current revision N+1" after a material fix, and ends with "You may ask for a new plan review before approving." A change at the gate goes to the Architect with `review: none` and starts no new review. It asks again only when your approval is missing or the plan changed in substance after you approved it.
- **Records approval per revision** — Records your plan approval in the plan's `## Human gates` as `revision <N>, <YYYY-MM-DD>` with your exact words, and never raises the `Plan Revision` itself. The approval is valid only while the `Plan Revision` is still N.
- **Outputs Implement readiness first** — On every `@eversis-implement` / `/eversis-implement` run, the readiness block is the **first content** — four required lines (Flow / Research / Plan / Next gate) plus optional `Resume`, `Context`, and `Reason` (the orchestration skill is the norm for any further optional line, including `Audit`) — before artifacts or code. Runs **adequacy checklist** before Research SKIP when artifacts exist (orchestration skill Step 1).
- **Runs code review in the same run** — After implementation and checks, runs the Code Reviewer; on PASS declares Fine. Opt-out: `pause before review` / `review later`.
- **Tracks progress** — Updates plan checkboxes after each completed task.
- **Asks before deviating** — Requests user confirmation before deviating from the implementation plan.
- **Uses Sequential Thinking for ambiguous routing** — When the task type doesn't clearly map to one agent, uses the Sequential Thinking tool to reason through the delegation decision.

## Handoffs

- **From** [Architect](./architect) — execution against the signed-off plan.
- **To** [Code Reviewer](./code-reviewer) — **`@eversis-review`** ([Review](../prompts/public/review)) with **`eversis-code-reviewer.mdc`** when appropriate.
- **To** [UI Reviewer](./ui-reviewer) — **`@eversis-review-ui`** ([Review UI](../prompts/public/review-ui)) for visual verification.
