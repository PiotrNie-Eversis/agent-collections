# Plan Review: <task-name>.plan.md

**Reviewed plan:** `docs/specs/<key>-<topic>/<key>-<topic>.plan.md`  
**Research file:** `docs/specs/<key>-<topic>/<key>-<topic>.research.md`  
**Reviewed Plan Revision:** <N> (the plan's `Plan Revision` from `Task Details`; 1 when the row is missing)  
**Review date:** <YYYY-MM-DD>  
**Verdict:** `APPROVED` | `REVISIONS NEEDED`

**Summary:** <N> blockers · <N> warnings · <N> suggestions

## Challenge Domains

| Domain | Result |
| ------ | ------ |
| Technology and stack decisions | <finding or no issue> |
| Irreversible or high-cost decisions | <finding or no issue> |
| Contradictions with research or prior context | <finding or no issue> |
| Scope gaps and silent omissions | <finding or no issue> |
| Cross-cutting decisions that propagate | <finding or no issue> |
| Build vs buy vs reuse | <finding or no issue> |

## Top Failure Modes

- <strongest reason the plan may fail>

## Unproven Assumptions

- <assumption the architect must verify>

## Most Likely Rework Triggers

- <part most likely to send implementation back for redesign>

## Questions the Architect Must Answer Before Coding

- <unresolved question that materially affects execution>
- <open row with an Architect default marked "confirm at the plan gate" — question for the person at the plan gate>

## BLOCKERS

### B1: <title>

- **Category:** <one of: invalid architecture · security, privacy or authentication · unsupported irreversible or high-cost decision · integration, data, migration, rollout or rollback failure · unresolved execution-critical decision · contradiction with research or omitted requirement>
- **Evidence:** <what in the plan, research or codebase shows the problem>
- **Consequence:** <what fails or must be redone if the plan is implemented as written>
- **Minimum correction:** <smallest plan change that removes the problem>

## WARNINGS

Style, wording, template conformance, command syntax and bookkeeping findings go here at most (or under SUGGESTIONS), never under BLOCKERS.

### W1: <title>

<concise reasoning, evidence, and action needed>

## SUGGESTIONS

### S1: <title>

<concise reasoning and optional improvement>

## Verdict

`APPROVED` | `REVISIONS NEEDED`

## Dispositions (Architect)

The Architect appends one row per BLOCKER after the review. The reviewer leaves this table empty and never edits it.

| BLOCKER | Category | Disposition | Plan Revision after | Note |
| ------- | -------- | ----------- | ------------------- | ---- |
| B1 | <category> | fixed / accepted with evidence-based justification / escalated | <N or N+1> | <what changed, the evidence, or why it is escalated> |

<!--
This file is append-only. A later review of the same plan is appended below this block as a new block:
a `---` line, then a new `# Plan Review: <task-name>.plan.md` heading with its own header (including
`Reviewed Plan Revision`), the same sections and its own `## Dispositions (Architect)` table.
Earlier blocks are never edited. A block without a `Reviewed Plan Revision` line is a review of revision 1.
-->
