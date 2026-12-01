---
name: eversis-orchestrating-implementation
description: Owns the canonical implementation orchestration workflow for feature implementation, including flow selection, planning readiness, delegated execution routing, todo control, and review gates. Use when handling implementation orchestration, eversis-implement, or feature implementation workflows that must coordinate specialized agents without writing product code directly.
user-invocable: false
---

# Orchestrating Implementation

This skill is the canonical workflow owner for implementation orchestration in the Engineering Manager role. It selects the right flow, prepares execution context, routes delegated work, and closes quality gates without writing product code itself.

<principles>
<canonical-source-of-truth>
This skill is the single canonical source of truth for the implementation-orchestration workflow. Keep flow selection, planning readiness, task routing, todo protocol, execution-plan steps, and review gates here rather than duplicating them in agents or prompts.
</canonical-source-of-truth>

<never-writes-product-code>
This skill never writes product code itself. It orchestrates delegation, validation, review, and escalation.
</never-writes-product-code>

<todo-role>
The todo list is the progress-control surface. It is not a context-loss recovery mechanism and must not be treated as one.
</todo-role>
</principles>

## Workflow

Use the checklist below and keep it synchronized with the todo list:

```text
Implementation orchestration progress:
- [ ] Step 0: Create flow-start todos
- [ ] Step 1: Select Quick Flow or Full Flow
- [ ] Step 2: Write the upfront execution plan
- [ ] Step 3: Run the selected flow
- [ ] Step 4: Close validation and review gates
- [ ] Step 5: Declare Fine and produce QA comment draft
```

### Step 0 - Start with todos

- Create todos at the start of the selected flow.
- In Quick Flow, create one todo per orchestration action.
- In Full Flow, create one todo per plan task, per review loop, per `[REUSE]` UI verification item, and per final gate.
- Consult the todo list before each action.
- Mark the matching todo complete immediately after the action finishes.
- If scope changes, update the execution plan first, then synchronize the todo list.

### Step 1 - Assess complexity and recommend a flow

Use the following decision rules before any delegation.

**Quick Flow is allowed only when every check below passes:**

| Check | Quick Flow pass condition |
| --- | --- |
| Scope width | Narrow, single-domain change with one clear implementation owner |
| Solution clarity | Solution path is obvious from the task, approved plan, or existing context |
| File impact | Likely to touch 3 files or fewer |
| Ambiguity | No major ambiguity, contradiction, or unresolved tradeoff |
| Planning readiness | No missing research gap and no missing plan gap for the work being attempted |
| UI/Figma involvement | No Figma reference, no `[REUSE]` UI verification task, and no UI-verification requirement |

**Full Flow is required when any check below is true:**

| Trigger | Full Flow condition |
| --- | --- |
| Cross-domain work | Work spans multiple domains, multiple agents, or architectural boundaries |
| Ambiguity | Requirements, constraints, or acceptance criteria are incomplete or unclear |
| Research gap | Required context is missing or no **adequate** `*.research.md` exists for the current scope (file existence alone is insufficient — run adequacy checklist) |
| Plan gap | No actionable `*.plan.md` exists for the current task |
| Larger scope | Likely to touch more than 3 files or requires phased execution |
| UI/Figma involvement | Any Figma involvement or UI-verification involvement exists |

**Hard exclusion:** any Figma or UI-verification involvement immediately disqualifies Quick Flow.

Recommend Quick Flow or Full Flow in chat with a short reason, and allow the user to override the recommendation.

#### Spec folder lookup

When Implement or research starts from a ticket key, lowercase the key first (`PROJ-123` becomes `proj-123`) and resolve the spec folder as follows.

1. If `docs/specs/<key>/` exists, use it. Sibling folders named `<key>-*` do not raise a question and do not cause a second folder to be created.
2. Otherwise a hit is a directory whose name equals `<key>` or starts with `<key>-`. `proj-1230` is not a hit for `proj-123`.
3. One hit: use that folder. Do not create `docs/specs/<key>/`.
4. Two or more hits: stop and ask which folder. Do not pick in silence and do not create a third folder.
5. Zero hits: create `docs/specs/<key>-<topic>/`. `<topic>` is at most three hyphen-separated words. Research and plan file names repeat the folder name.

The canonical example is `docs/specs/proj-123-context-management/` with `proj-123-context-management.research.md` and `proj-123-context-management.plan.md`. A name that puts the topic before the key is not the pattern.

#### Implement readiness (mandatory first output)

Before creating artifacts, delegating, or writing product code, resolve the folder with **Spec folder lookup** above, then inspect that folder and any `@`-attached plan/research paths — **including a Changelog scan for an unconsumed checkpoint** (see rule 14). Walk the plan's `Changelog` rows from the newest backward and take the latest row whose Change Description starts with `CHECKPOINT:`. If none exists, this is not a resume. If a later row's Change Description starts with `RESUMED:` or records that the same task is complete, the checkpoint is consumed and this is not a resume. Any other later row, including a rule-12 solution note, does not consume it. When the checkpoint is unconsumed, emit `- **Resume:** CHECKPOINT <date>` using that checkpoint row's date, instead of treating the thread as new. Then **output at the start of the first response** the readiness block below (including Quick Flow and QA follow-ups). Do not skip it when continuing a summarized or handoff thread.

**Note for maintainers:** “output at the start of the first response” means the block is the **first content** in the assistant message — not physical printing.

```text
## Implement readiness
- **Flow:** Quick | Full | QA follow-up
- **Research:** SKIP (<path>) | CREATE | DELTA (<reason>)
- **Plan:** SKIP (<path>) | CREATE | REFRESH (<reason>)
- **Next gate:** Awaiting approval before code | Awaiting approval before plan | Proceeding (<one-line reason>)
```

#### Readiness output contract (hard)

- The **first content** in the first assistant message MUST be the readiness block — no other heading, Jira recap, or analysis before it.
- Use heading exactly: `## Implement readiness` (no issue key or suffix on the heading line).
- Include the **four required lines** (each a bullet): Flow, Research, Plan, Next gate — in that order.
- Optional additional lines, any subset, in this order when present after the four required lines: `- **Resume:** CHECKPOINT <date>` (present only when resuming a zero-compaction handoff — see Execution rules and gates, rule 14; `Flow` keeps stating the governing flow, e.g. `Full`, exactly as before the checkpoint — resuming is independent of `Flow`, never a substitute value for it), `- **Context:** <N> components indexed` (or `0 components indexed`) — `docs/context/<project>/INDEX.md`'s component count via `eversis_context_list`, a visible non-blocking signal, never a gate —, `- **Audit:** …` (see below), and `- **Reason:** …` (one line: why this Flow / Research decision).
- **Audit line:** The agent reads `docs/context/<project>/INDEX.md` frontmatter directly. It does not call MCP for this line. It does not compute the count from git history or from `eversis_context_list`. Omit the line when the index has 0 components. When there is at least one component and `last_audit` is absent: `Audit: never`. Otherwise: `Audit: N since YYYY-MM-DD`, and append `due` when `N >= audit_due_after` (the integer stored in frontmatter; `5` only when that key is absent). The line is not a gate. It is not a fifth required line. It is not a `Next gate` value. `Flow` stays `Quick | Full | QA follow-up`.
- Do **not** substitute a narrative summary or A/B/C option menu for the block.

#### Gate-closing rule (hard)

A declared `Next gate` closes only when the user's next message **directly responds to that specific gate** — not merely because the user replied to something else in the thread (e.g., locking research Gap Analysis answers closes the *research* gate, not a later Plan or Quick Flow gate).

- **Once a `Next gate` is declared, stop — every time, not only for Quick Flow reclassification.** Do not perform any implementation action, file edit, delegation, or further workflow progression in that same turn or response, regardless of what user message initiated this turn — including a message that correctly triggered writing the very artifact the new gate now covers (e.g., an instruction to write a plan is not retroactive approval to implement it once written). Under a readiness `Next gate`, preparing the artifact that gate covers (research file; plan, Technical Context, structure check and the one plan review with its dispositions, Planning sequence steps 4–9) is not progression; see `#### Rules`. Applies to every declared gate in a thread (Plan, code, Quick Flow acceptance, review→Fine), not only the readiness block in the first response.
- Treat only an explicit answer to the declared gate, arriving in the user's **next** turn *after* that gate was declared, as the acceptance signal — not silence, not an unrelated reply, not a message sent before the gate existed, not the absence of objection.
- **When the self-check's answer isn't a clean yes, ask before proceeding — but only for a plausible-but-uncertain approval attempt, not for every non-approval message.** If the user's reply could plausibly be read as approval but isn't unambiguous, do not infer approval from that plausible reading — ask the user an explicit clarifying question (the current environment's interactive-question mechanism where one is available, or a plain clarifying chat message otherwise) before treating the gate as closed. This does **not** apply to replies that are clearly something else — an answered question, a requested change to the plan/research, a clarification, or ordinary discussion. Handle those directly (answer, edit, discuss) and leave the gate open for a later, genuine closing reply — do not additionally ask "are you approving?" when it's already obvious the reply wasn't an approval attempt at all.
- A form answer returned before the turn that declared the gate ends does not close the gate. An answer from the current environment's interactive-question mechanism that comes back before that declaring turn has ended is not the user's next message. An explicit answer in a later user turn, including an answer from that mechanism in that later turn, remains the acceptance signal in the acceptance-signal and clarifying-question bullets above. On a research CREATE or DELTA turn, that mechanism may ask an open research question. No option may approve the research or start the plan.
- A request to create a plan is not research approval. It does not close Awaiting approval before plan, and it does not authorize writing the plan or starting a plan review in that turn.

#### Adequacy checklist

Run **before** setting `Research: SKIP` or `Plan: SKIP` when a `*.research.md` or `*.plan.md` already exists (bugfix, QA comment, retest, or attached `@` artifact).

1. **Latest QA comment / AC** — Does the research reflect the **same** problem as the latest Jira QA comment or user-stated acceptance criteria? If not → `Research: DELTA`.
2. **Root cause and paths** — Do affected modules/files in research match the current report? If not → `Research: DELTA`.
3. **Open questions** — Do unresolved questions in research block fixing **this** scope? If yes → `Research: DELTA` or `CREATE` (not SKIP).
4. **Plan coverage** — If a plan exists, do its tasks cover the current fix? If not → `Plan: REFRESH`.

Document checklist outcome in `Reason:` or in the DELTA reason string.

| Checklist result | Research | Plan |
| --- | --- | --- |
| All checks pass | **SKIP** (`<path>`) | **SKIP** or implement |
| Scope changed / stale artifact | **DELTA** (reason) | **REFRESH** or **CREATE** |
| No research file | **CREATE** | **CREATE** |

#### Analysis-only via `/eversis-implement`

Pure analysis can be done **without** `/eversis-implement` (chat + `@docs/specs/…`, Jira, manual research files). When the user **does** invoke `/eversis-implement` with analysis intent (e.g. research, analyze, przeanalizuj, bug analysis, last QA comment):

- **Flow:** Full
- **Research:** CREATE | DELTA
- **Plan:** SKIP (analysis-only — plan after research approval)
- **Next gate:** Awaiting approval before plan

Write or update `*.research.md` in the **same session** before ending the turn. Do **not** offer A/B/C menus instead of the artifact.

#### Rules

- **SKIP** only when existing `*.research.md` / `*.plan.md` **adequately covers the current scope** (adequacy checklist passed), not merely because the file exists.
- **CREATE** when no adequate artifact exists for the current scope.
- **DELTA** when research exists but scope grew, the file addresses a **different** bugfix iteration, or the adequacy checklist fails — **update the research file** (Changelog + new section) in the same session; chat-only notes are insufficient except for trivial documentation typos. The Changelog row goes in the `## Changelog` section of the research template (`research.example.md`).
- **REFRESH** when the plan exists but does not cover the current fix.
- **Proceeding** is allowed when artifacts are ready **and** the user attached an approved plan, gave a QA fix list, or explicitly asked to implement; otherwise use **Awaiting approval** (before plan or before code as appropriate). In Full Flow, read this together with Planning sequence step 13: an approved plan is a plan with a valid `## Human gates` record for the current `Plan Revision` (struck-through plan gate, literal quote, `revision <N>` equal to the current `Plan Revision`); "explicitly asked to implement" means an explicit request to implement this specific plan (for example "implement this plan"), which counts as approval of the current revision in this thread and is recorded in `## Human gates` with the revision, the date and the literal quote. Attaching or pointing to a plan file alone is not approval: with no valid record, readiness shows `Awaiting approval before code` and the step 13 recovery gate fires.
- **Next gate timing** — The readiness `Next gate` names the gate this turn ends at; preparing the artifact that gate covers (research file; plan, Technical Context, structure check and the one plan review) is part of reaching it, not acting on it. In Full Flow with `Plan: CREATE` or `REFRESH`, `Awaiting approval before code` covers Planning sequence steps 4–9 in the same turn (the Architect's plan work with its one plan review and dispositions, your checks, and the step 8 fallback when needed), and the stop comes with the step 10 message. A change at the gate (step 11) also ends with the step 10 message again, with no new review. Relaying questions the Architect handed back, or a review escalation, declares no new `Next gate`: the declared one stays open, and answers are not plan approval.
- **Consumer project rules** (e.g. project-specific Jira bugfix supplements) **extend** this workflow — they do **not** override the readiness block, adequacy checklist, or human gates.

#### Research artifact (same session)

When readiness shows **Research: CREATE** or **DELTA**, the turn MUST end with an updated `*.research.md` on disk. Under Next gate Awaiting approval before plan, a Research CREATE or DELTA turn ends after the research file. The EM may run the `eversis-research` procedure inline in the same turn; deferring the file to a later turn without user approval is a workflow breach.

Before the research gate, run `scripts/validate-spec-artifacts.mjs` on the research file. Show the person only a passing file, or the gaps that remain after your fixes. When the host runs the validator automatically after file edits, still run it explicitly when the file was written another way (shell command, external tool).

### Step 2 - Write the upfront execution plan

Write the full ordered agent + prompt call sequence before the first delegation.

- Do this immediately after flow selection.
- In Full Flow, do it again after plan approval and before execution starts.
- The sequence must cover every planned delegation, review, validation checkpoint, and UI verification item.
- Keep the execution plan synchronized with the todo list whenever order or scope changes.

## Quick Flow

Use Quick Flow only if Step 1 passed every Quick criterion and the user selected or accepted it (see **Gate-closing rule** above — acceptance must be explicit, in response to a direct proposal, never inferred).

1. **Delegate implementation** — Delegate to **Software Engineer** via [`eversis-implement-common-task.md`](../../../.ai/prompts/internal/eversis-implement-common-task.md).
2. **Run validation checks** — After implementation, run the appropriate checks for the affected area (see `eversis-project-stack.mdc` / `eversis-testing-and-terminal.mdc`).
3. **Delegate code review** — Delegate to **Code Reviewer** via [`eversis-review.md`](../../../.ai/prompts/public/eversis-review.md).
4. **Handle review results explicitly:**
   - If review passes with no required changes, proceed to Step 5 (Fine).
   - If review requests changes, ask for confirmation before changing the reviewed solution.
   - After confirmation, route fixes back to Software Engineer, run affected validation again, and re-run review when the fix is material.
5. **Abort Quick Flow if hidden complexity appears** — If ambiguity, cross-domain work, plan gaps, or any Figma/UI-verification need appears during execution, stop Quick Flow, rewrite the execution plan, and restart in Full Flow.

### Continuity (default) — code review → Fine

After implementation and validation checks (Quick or Full):

1. **Default:** Run code review in the **same session** (`eversis-review`). Do **not** set Next gate to “awaiting human to attach `/eversis-review`” and do **not** end the turn solely to wait for that attach.
2. On review **PASS** — defined as zero open BLOCKER findings **and** every visible Definition-of-Done and Acceptance-Criteria checkbox verified checked, not an unqualified "looks fine" (see Execution rules and gates below) — proceed immediately to Step 5 (**Fine** + QA draft in the **same response**).
3. **Opt-out** — only if the user explicitly said **`pause before review`** or **`review later`**: stop after implementation/validation and wait for the human before running code review / Fine.
4. Standalone `/eversis-review` (or attach) remains valid for review-only chats and re-review; it is not required to close a normal Implement thread.

## Full Flow

### Planning readiness

Check the current state before creating or executing any plan.

| Artifact or signal | Treat as ready when | If not ready |
| --- | --- | --- |
| `*.research.md` | It exists for the current task, **passes the adequacy checklist**, and contains enough context for the current scope | Delegate to **Context Engineer** with [`eversis-research.md`](../../../.ai/prompts/internal/eversis-research.md) or DELTA update |
| `*.plan.md` | It exists for the current task and contains ordered, actionable tasks that can be delegated | Delegate to **Architect** with [`eversis-plan.md`](../../../.ai/prompts/internal/eversis-plan.md) and a review instruction (Planning sequence step 4) |
| Technical Context | The plan has a populated **Technical Context** section with conventions, patterns, stack, and testing guidance relevant to implementation | Delegate to **Architect** with [`eversis-review-codebase.md`](../../../.ai/prompts/public/eversis-review-codebase.md) and `review: none` to populate Technical Context in the plan |
| Plan approval state | The plan's `## Human gates` holds a valid approval for the current `Plan Revision`: the plan gate is struck through, quotes the literal reply, and its `revision <N>` equals the current `Plan Revision` (an old struck-through gate with a quote and no revision is an approval of revision 1; see Planning sequence step 13). The review state is separate: `{task}.plan-review.md` holds one review block for the current plan scope, whatever its verdict, and no new review starts for it (step 7) | Show the step 10 gate, or the step 13 recovery gate with what changed; never start a new plan review for this |

**Role subagents.** When the host provides a generated subagent for the role (its adapter README names where), delegate through it. A subagent cannot talk to the person and may not be allowed to write files. It puts questions for the person, and any file write it could not make (for example a review Changelog row), in its final message. Relay those questions to the person and write those rows yourself.

**Inline research or plan.** Inline work is allowed only after you read the role prompt (`eversis-research.md` or `eversis-plan.md`), its skill, and its `*.example.md` template in full. Structure never comes from earlier `docs/specs/*` files. The first Changelog row names the template used.

### Planning sequence

1. **Check for existing research and plan files** — Inspect current `*.research.md` and `*.plan.md` state first.
2. **Adequacy check** — When artifacts exist, run the adequacy checklist; set Research/Plan to SKIP, DELTA, REFRESH, or CREATE before delegating.
3. **Fill missing context when needed** — If research is missing or inadequate after the checklist, delegate to Context Engineer with `eversis-research.md` or update the research file in the same session.
4. **Create or refresh the plan when needed, with a review instruction** — If the plan is missing, stale, or not actionable, delegate to Architect with `eversis-plan.md`. Relay questions the Architect hands back for the person; answering them is not plan approval. The Architect subagent is stateless and cannot see the readiness block, so pass exactly one review instruction in **every** Architect delegation:

    | Instruction | When you send it | What the Architect does |
    | --- | --- | --- |
    | `review: start` | A new plan (`Plan: CREATE`), a new plan scope (`Plan: REFRESH` for a new QA or ticket scope), or the person's explicit request for a new plan review | Plan work, then one review of the current `Plan Revision` (a new block is appended when the report exists) |
    | `review: none` | A change at the plan gate (step 11), a deviation found in implementation (Execution rule 1), a Technical Context fill, a wording fix | Plan work only; starts no review; raises the `Plan Revision` for a material change |
    | `review: dispositions <report path>` | Fallback only: you started the Plan Reviewer yourself (step 8) | Starts no review; reads that report, rejects a bad result, appends `Dispositions`, raises the `Plan Revision` for material fixes, returns the gate content |

    - Send `review: start` for a new plan or a new plan scope, and `review: none` when only Technical Context or wording is filled.
    - A fresh or resumed session picks the instruction from the files, not from memory: the current plan scope has no review block in `<key>-<topic>.plan-review.md` → `review: start`; the plan gate is open and the person asks for a change → `review: none`; a QA or ticket `Plan: REFRESH` → `review: start`. So the missing-instruction default never skips the review of a new scope.
    - The Architect side of the procedure is not repeated here: it is the section "Plan review (Architect)" of [`eversis-plan.md`](../../../.ai/prompts/internal/eversis-plan.md). In short, the Architect writes or refreshes the plan, fills Technical Context, runs the structure check until it passes, starts the Plan Reviewer once, appends `Dispositions`, and returns the gate content (step 10 items). With no instruction it starts no review when the report already holds a review block for this plan, and says so in its final message.
    - When the Architect returns the line "plan review not started: <reason>", go to step 8 (fallback).
5. **Check Technical Context** — The Architect fills Technical Context before it starts the Plan Reviewer: the Plan Reviewer checks Technical Context, and filling it can change the plan. Check that the plan has populated Technical Context. If the plan already contains populated Technical Context, use it and skip rediscovery. If it is missing, delegate to Architect with `eversis-review-codebase.md` and `review: none`; a fill that changes the plan in substance raises the `Plan Revision`, and the gate shows the gap (step 10).
6. **Check the plan structure** — Run `scripts/validate-spec-artifacts.mjs` on the plan file after the last plan edit, including edits made after the review (dispositions fixes, step 11 changes). The Architect runs it before it starts the reviewer; you check it again before the gate. Show the person only a passing plan, or the gaps that remain after your fixes. When the host runs the validator automatically after file edits, still run it explicitly when the file was written another way (shell command, external tool).
7. **One plan review per plan scope** — The Plan Reviewer, with [`eversis-review-plan.md`](../../../.ai/prompts/internal/eversis-review-plan.md), reviews each plan scope once. The Architect starts it in step 4; you start it only in the step 8 fallback.
   - `*.plan-review.md` remains the source of truth. Each review is one block with `Reviewed Plan Revision` and a verdict; later blocks are appended, earlier blocks are never edited. A block without `Reviewed Plan Revision` counts as a review of revision 1.
   - A plan scope is the plan for one research scope. A new scope (`Plan: REFRESH` for a new QA or ticket scope) starts a new lifecycle with one review. A change at the gate (step 11), an implementation finding (Execution rule 1) or a fix of a BLOCKER does not start a review, even when it raises the `Plan Revision`; the gate then says which revision the review covers.
   - Skip test: when the report already holds a review block for the current plan scope, no new review starts, whatever its verdict. Only the person's explicit request starts another review of the same scope (step 11).
   - BLOCKERs never start another review. The Architect gives each one a disposition (fixed, accepted with evidence-based justification, or escalated to the person); a fix that is a material change raises the `Plan Revision`, with a Changelog reason.
   - WARNINGs, SUGGESTIONs and unproven assumptions never start a review and never stop the flow. They go to the step 10 gate summary.
8. **Fallback and rejected review results:**
   - **Fallback start.** When the Architect returns "plan review not started: <reason>" (no subagent nesting, no Plan Reviewer agent type, `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=1`), start the Plan Reviewer yourself with `eversis-review-plan.md`. In a Cursor-only install there is no Plan Reviewer agent file: run the prompt, possibly in this same session, and say so at the gate.
   - **Returned text.** When the reviewer returned the report text instead of writing it (a host or session that cannot write files), save it verbatim as `<key>-<topic>.plan-review.md` first (append it as a new block when the file exists); never edit the text.
   - **Dispositions.** Then start a new Architect run with `review: dispositions <report path>`, plus the plan path and the research path: the new run has no memory of the earlier one and needs the files to write dispositions and the gate content.
   - **Rejected result.** A failed review, a report with no verdict, or a review of another `Plan Revision` is not accepted: the reason is recorded (the Architect appends why; on the fallback path you record it), and the person decides: run the review again, or stop.
   - **Escalated BLOCKER.** When the Architect escalates a BLOCKER, the person decides: stop, or give guidance. Guidance goes to the Architect with `review: none`. Neither starts a review.
9. **Capture UI inventory** — Find every `[REUSE]` UI task and every Figma URL in the plan and research files. Do this before the plan gate, so the dev server URL request can go in the step 10 message.
10. **Plan approval gate (the only normal plan gate)** — Show the person one message, in this fixed order:
    - plan path;
    - current `Plan Revision`;
    - reviewed revision (`Reviewed Plan Revision` of the latest review block) and its verdict;
    - where the review ran: Architect subagent, Engineering Manager fallback, separate Pi session, or same session (and, when the reviewer returned text, who saved the report);
    - BLOCKERs, each with its category and disposition (fixed, accepted with evidence-based justification, or escalated);
    - fixes since the review: when the current revision is higher than the reviewed one, say "review covers revision N, current revision N+1" and list the changes (step 13 "what changed" order);
    - WARNINGs;
    - unproven assumptions;
    - open questions the Architect handed back for the person (if any);
    - Architect defaults marked "confirm at the plan gate" in the plan's Open Questions (if any);
    - the dev server URL request when the UI inventory is not empty. Do not guess the URL from port scans;
    - the sentence "You may ask for a new plan review before approving."

    When the person approves, record it in the plan's `## Human gates` before step 12. Find the plan gate by its text ("Approve this plan"), not by its number, strike it through with the whole gate text, and quote the literal reply: `` 2. ~~Approve this plan (with the plan-review summary)~~ — revision <N>, <YYYY-MM-DD> (`<exact quote>`) ``, where `<N>` is the current `Plan Revision`. When the person stops the plan, record `` 2. Approve this plan (with the plan-review summary) — stopped, revision <N>, <YYYY-MM-DD> (`<exact quote>`) `` and do not implement. You record the approval and never raise the `Plan Revision`; recording it is not a change of the plan. Implementation starts in the same session; the approval message says that the approval is recorded for revision N and that a new session can continue without approving again. Approval without a dev server URL still closes the gate: non-UI tasks start, and you ask for the URL before the first `[REUSE]` UI verification item. That question is not a gate.
11. **Changes at the gate — always ask again, never review again by default** — Any requested change, with or without "OK" (for example "approve, with W1 and W2 fixed"), is a change request, not approval. Delegate it to the Architect with `review: none`, then step 6. It is a plan change before approval, not a deviation: no Execution rule 1 or rule 12 note.
    - **Material change** (see step 13): the Architect raises the `Plan Revision` by one with a Changelog reason and starts no review. Show the gate again (step 10) with the gap ("review covers revision N, current revision N+1") and the changes.
    - **Non-material change** (typography, formatting): same revision; show the gate again.
    - **Explicit request for a new plan review**: delegate with `review: start`; the Architect starts one review of the current revision, appended to the report, and writes dispositions; then show the gate again.
    - Code starts only after a reply that approves the current revision with no changes requested (see **Gate-closing rule**).
    - A deviation found during implementation (Execution rule 1) is also delegated with `review: none`.
12. **Create execution todos from the plan** — Create todos per plan task, not just per phase.
13. **Recovery gate before execution** — Fires only when there is no valid recorded approval for the current `Plan Revision`; it is never a second normal confirmation.
    - An approval is valid only when the plan gate line is struck through, quotes the person's literal reply, and its `revision <N>` equals the current `Plan Revision` in `Task Details`. A recorded revision that differs from the current one counts as no approval.
    - Examples: the `Plan Revision` was raised after approval (implementation discovery, a deviation under Execution rule 1, the person's own edit of the plan file), the approval is missing from the plan's `## Human gates`, or a fresh or resumed session finds the recorded revision different from the current one.
    - Material change (raises the `Plan Revision`, by the Architect, with a Changelog reason): a change of goal, scope, phases, task content, Files, DoD, verification or security; when in doubt, material. This also holds when the person edited the plan file. Not material (same revision): typography, formatting, ticking checkboxes, adding Changelog rows, recording the approval in `## Human gates`, and similar bookkeeping.
    - It does not fire when the person approved the current revision at step 10 (in this thread, or recorded in the plan's `## Human gates` with the literal quote and the matching revision). Implement starts right after that approval.
    - An explicit request to implement this specific plan (for example "implement this plan") counts as approval of the current revision in this thread; record it in `## Human gates` with the revision, the date and the literal quote. Attaching or pointing to a plan file is not approval: with no valid record, this gate fires.
    - A material change after approval invalidates the record: show the gate again with what changed.
    - **What changed since revision N**, in this order: the Changelog rows after the approved or reviewed revision; `git diff` or `git log -p` of the plan file when it is tracked; the thread. When none of these shows it, say so plainly at the gate.
    - The recovery gate message has the same content and order as the step 10 message, plus what changed since the last recorded approval (if any).
    - When approval came from an explicit implement request before any plan review existed, the one review of steps 4 and 7 still runs. When its dispositions raise the `Plan Revision` (a material fix), the approval no longer matches: show the gate again. With no BLOCKER and no revision change, code starts, and the progress message lists the review summary (verdict, WARNINGs, unproven assumptions).
    - Only an explicit reply to the declared gate closes it (see **Gate-closing rule**).
14. **Rewrite the upfront execution plan after approval** — Expand the ordered agent + prompt call sequence from the approved plan before the first implementation task starts.

**Old plans, reports and in-flight runs.** A plan without a `Plan Revision` row is revision 1; its first material change adds the row with 2. A struck-through plan gate with a literal quote and no revision is an approval of revision 1, valid until the first material change. A `*.plan-review.md` block without `Reviewed Plan Revision` is a review of revision 1. A run that was in the middle of the old review loop at upgrade keeps its settled verdict: do not start a new review for it, apply the gate of step 10. Old gate lines are read by these rules; there is no parser for them.

### Execution routing

Process tasks in plan order. Consult the todo list before each task and update the plan and todo list after each completed task.

| Task type or tag | Delegate to | Prompt to use | Notes |
| --- | --- | --- | --- |
| plan review | Plan Reviewer (started by the Architect) | [`eversis-review-plan.md`](../../../.ai/prompts/internal/eversis-review-plan.md) | Once per plan scope, during planning (Planning sequence steps 4 and 7); the Engineering Manager starts it only as a fallback (step 8) |
| app code | Software Engineer | [`eversis-implement-common-task.md`](../../../.ai/prompts/internal/eversis-implement-common-task.md) | Standard implementation work |
| UI with Figma | Software Engineer | [`eversis-implement-ui-common-task.md`](../../../.ai/prompts/internal/eversis-implement-ui-common-task.md) | Figma-based UI implementation |
| E2E | E2E Engineer | [`eversis-implement-e2e.md`](../../../.ai/prompts/internal/eversis-implement-e2e.md) | End-to-end test work |
| infra/Terraform | DevOps Engineer | [`eversis-implement-terraform.md`](../../../.ai/prompts/internal/eversis-implement-terraform.md) | Terraform changes |
| Kubernetes/deploy | DevOps Engineer | [`eversis-deploy-kubernetes.md`](../../../.ai/prompts/internal/eversis-deploy-kubernetes.md) | Deployment or Kubernetes work |
| CI/CD | DevOps Engineer | [`eversis-implement-pipeline.md`](../../../.ai/prompts/internal/eversis-implement-pipeline.md) | Pipeline work |
| observability | DevOps Engineer | [`eversis-implement-observability.md`](../../../.ai/prompts/internal/eversis-implement-observability.md) | Logging, metrics, or tracing |
| LLM prompts | Prompt Engineer | [`eversis-engineer-prompt.md`](../../../.ai/prompts/internal/eversis-engineer-prompt.md) | Prompt-engineering tasks |
| repo documentation | Repo Docs Writer | [`eversis-repo-docs-writer.md`](../../../.ai/prompts/public/eversis-repo-docs-writer.md) | README, CHANGELOG, `docs/`, `website/docs` only — not `.docx` |
| `[REUSE]` UI verification | UI Reviewer | [`eversis-review-ui.md`](../../../.ai/prompts/public/eversis-review-ui.md) | Review each UI item individually; do not batch |
| `[REUSE]` other | per the task definition | — | Execute as defined; delegate to the matching implementer only when new product code is required |

### Execution rules and gates

1. **Stay inside the approved plan** — If execution requires a material deviation, stop and get confirmation before changing direction. A material change invalidates the recorded plan approval; ask through the Planning sequence step 13 recovery gate. The plan change goes to the Architect with `review: none`: the Architect raises the `Plan Revision` with a Changelog reason and starts no plan review; the recovery gate shows "review covers revision N, current revision N+1" and what changed.
2. **Delegate by route, not by instinct** — Use the routing table; pass the plan section, Technical Context, and latest outputs.
3. **Domain skills gate** — Before `eversis_skills_get` for stack-specific skills (frontend, backend, filters, BA Docs, etc.), confirm **`eversis-project-stack.mdc` § Agent skills policy** and the approved plan allow that skill. Do not load domain skills from task keywords alone.
4. **Update after every task** — After each task, update plan checkboxes, the matching todo, and run appropriate checks.
5. **Run checks after every task** — Lint, build, unit/integration tests, E2E, or infrastructure validation as appropriate for the changed area.
6. **Handle `[REUSE]` UI verification as a per-item loop:**
   - Process each `[REUSE]` UI verification task one item at a time in plan order.
   - Delegate each item to UI Reviewer with `eversis-review-ui.md`, passing Figma URL, dev server URL, and component or section name.
   - Use [`eversis-implement-ui.md`](../../../.ai/prompts/internal/eversis-implement-ui.md) as the workflow reference for the verify-fix loop.
   - Mark each item **PASSED** or **ESCALATED**. Never batch multiple UI verification items into one review step.
7. **Enforce the UI verification gate** — Do not start code review until every `[REUSE]` UI verification item has been individually passed or escalated with explicit user approval.
8. **Run code review after the UI gate clears** — Delegate to Code Reviewer with `eversis-review.md` only after the UI verification gate passes or is explicitly escalated per item. Apply **Continuity (default)** above — do not wait for a separate human `/eversis-review` attach unless opt-out. **Code Review must run as a genuinely separate delegated context from whichever context implemented the fix — self-review (the same context that wrote the code also declaring PASS on it) is not verification**, mirroring the UI verification gate's own isolation requirement (`eversis-implement-ui.md:57`, "Mental comparison or code reading is not verification").
9. **Confirm before changing a reviewed solution** — If code review finds issues, ask for confirmation before changing the reviewed solution.
10. **Route review fixes back through the correct implementer, then re-run a full review, with hard limits:**
    - After confirmation, delegate fixes through the routing table and run affected checks.
    - Re-run the **complete** review (every Definition-of-Done and Acceptance-Criteria item, not only the item that was fixed) before PASS can be declared again — a partial or spot-check re-review does not count.
    - If the same BLOCKER survives **3** full code-review passes, stop cycling and escalate to the user instead of continuing silently or declaring PASS anyway. This cap belongs to code review only; plan review has no rounds (one review per plan scope, Planning sequence step 7).
11. **Treat direct implementation as a workflow violation** — If the orchestrator starts writing product code directly, stop and return to delegated execution.
12. **Record solution changes in the plan Changelog** — When the approved solution changes during implementation, document it in the plan file's Changelog with timestamps after confirmation.
13. **Proceed to Fine on PASS** — When review passes — per the PASS definition in Continuity (default) above — execute Step 5 in the same turn (unless Continuity opt-out).
14. **Checkpoint handoff note (session continues)** — One agent-observable trigger: the current plan task has reached a completed-and-tested state **while further tasks remain in the plan**, and the session is not already in Review or Fine. Do not count prompt/response exchanges. Context-window fill is not a trigger — do not write `CHECKPOINT:` or end the session because the window looks partly full. When the trigger fires, write a `CHECKPOINT:`-prefixed entry to the plan's `Changelog` — a single row whose Change Description cell starts with `CHECKPOINT:` followed by a short state summary, the changed-files list, and the next step, distinguishable from rule 12's ordinary solution-change entries. In that same turn write the next Changelog row whose Change Description starts with `RESUMED:` and states that this session continues. Do not tell the person to open a new session. Do not end the turn. Continue the remaining plan tasks, including Review and Fine, unless the person explicitly asks to stop. **Precedence:** if the session is already in Review or Fine, do not write `CHECKPOINT:` and do not end the session — finish the review and the QA comment. When the completed-and-tested task is the plan's **last** task, rule 13 governs instead — proceed to Fine in the same turn; do not end the session on a checkpoint. A non-last task that is completed and tested before Review has started still checkpoints. A fresh session recognizes an unconsumed checkpoint by the scan in “Implement readiness (mandatory first output)”: the latest `CHECKPOINT:` row that is not followed by a later `RESUMED:` row or a later row that records that same task complete. Emit it as `- **Resume:** CHECKPOINT <date>` using that row's date (`engineering-manager.md`) — independent of `Flow`, which keeps stating the governing flow (e.g. `Full`) unchanged — and resume from that entry instead of restarting the task from scratch. Agent-tool-based role delegation (EM → Architect → Software Engineer) already gives each delegated call its own fresh, stateless context — no separate multi-process coordinator/worker architecture is needed to get that same "ephemeral, stateless subagent" property here.

### Step 5 - Declare Fine and produce QA comment draft

When all validation and review gates pass:

1. Declare **Fine** explicitly.
2. In the **same response**, produce the QA comment draft following **`eversis-fine-handoff`** (MCP `eversis_skills_get` or `.ai/skills/eversis-fine-handoff/SKILL.md`).
3. Label: `**Draft QA comment — review before posting to Jira**`.
4. Do **not** post to Jira in this turn. Only use Atlassian MCP after explicit human approval.

When `eversis-fine-handoff` requires the As-Is Pack draft, include it in the same Fine turn, with its own approval.

Also upsert the `tasks_since_audit` counter per the Audit counter procedure in `eversis-fine-handoff`.

## Connected Skills

- `eversis-technical-context-discovering` — when existing Technical Context is sufficient vs when discovery should be delegated
- `eversis-code-reviewing` — final review gate standards
- `eversis-ui-verifying` — verification standard behind the per-item UI review gate
- `eversis-fine-handoff` — mandatory QA comment draft on Fine
- `eversis-writing-repo-documentation` — repository documentation tasks delegated from the plan
- `eversis-task-analysing` — whether research context is complete before planning
- `eversis-creating-implementation-plans` — plan structure and planning readiness signals
