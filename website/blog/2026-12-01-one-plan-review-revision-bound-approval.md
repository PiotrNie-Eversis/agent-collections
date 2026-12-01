---
title: "One Plan Review, One Approval: How the Plan Gate Stopped Ping-Ponging"
description: Why Agent Collections replaced the multi-round plan-review loop with one Architect-owned review, six narrow BLOCKER categories, recorded dispositions, and a human approval bound to an exact plan revision — on Claude Code, Cursor and Pi.
slug: one-plan-review-revision-bound-approval
---

import PeleDiagram from '@site/src/components/PeleDiagram';

In spec-driven delivery, the implementation plan is the last cheap place to catch a bad decision. That is why Agent Collections stress-tests every Full Flow plan with a dedicated **Plan Reviewer** before a person approves it. But a review step can fail in two opposite ways: it can be too weak to catch real problems, or so eager that it turns into an endless negotiation between agents while the person waits.

Our previous model leaned toward the second failure. Releases 0.4.0 and 0.5.0 rebuild plan review around three ideas: **one review per plan scope**, a **narrow definition of a BLOCKER**, and **an approval that belongs to one exact plan revision**.

This article explains what went wrong before, how the new model works, and where its limits are on each host.

<!-- truncate -->

---

## 1. The Failure Mode: A Review Loop That Never Settles

### How the old model behaved
Before this change, the Engineering Manager ran the Plan Reviewer before the plan gate. Every BLOCKER sent the plan back to the Architect and started another review round, up to three. Every change the person asked for at the plan gate went back through plan review again, and the round count started over.

On paper this looks rigorous. In practice it produced three problems:

1. **Ping-pong between agents.** The reviewer was asked to find a target number of findings and to flag every open item as a blocker. An agent that is told to find problems will find them, and each "fix" gave the next round new text to challenge. One real delivery needed two review cycles and four rounds, and two of its BLOCKERs were test-design details.
2. **Time and tokens spent on the wrong things.** Template conformance, wording and bookkeeping could block a plan just as hard as a broken migration. The cost of a round was the same whatever the finding was worth.
3. **An approval that did not say *what* was approved.** The record showed that the person approved "the plan", not which version of it. The rules already said to show the gate again after a material change, but with no version on the record, a later session had to judge for itself whether the plan had changed since approval.

export const oldVsNewFlow = `flowchart TD
  subgraph Old["Old model: review loop"]
    O_Plan["Architect writes plan"] --> O_Rev["EM starts Plan Reviewer"]
    O_Rev --> O_Q{"Any BLOCKER?"}
    O_Q -->|"yes (round 1, 2, 3)"| O_Fix["Architect fixes plan"]
    O_Fix --> O_Rev
    O_Q -->|no| O_Gate["Plan gate"]
    O_Gate -->|"person asks for a change"| O_Fix
    O_Gate -->|approve| O_Code["Implementation"]
  end

  subgraph New["New model: one review per plan scope"]
    N_Plan["Architect writes plan<br/>(Plan Revision 1)"] --> N_Check["Structure check"]
    N_Check --> N_Rev["Architect starts Plan Reviewer once"]
    N_Rev --> N_Disp["Architect records a disposition<br/>for each BLOCKER"]
    N_Disp --> N_Gate["EM shows plan gate"]
    N_Gate -->|"material change at the gate:<br/>revision N+1, no new review"| N_Gate
    N_Gate -->|"approve revision N"| N_Code["Implementation"]
  end`;

<PeleDiagram
  id="plan-review-old-vs-new"
  source={oldVsNewFlow}
  label="Old and new plan review. Old model, a review loop: the Architect writes the plan, the Engineering Manager starts the Plan Reviewer, and any BLOCKER sends the plan back to the Architect for a fix and another review, up to three rounds. At the plan gate, a change the person asks for also goes back through the fix and review loop; only an approval leads to implementation. New model, one review per plan scope: the Architect writes the plan at Plan Revision 1, runs the structure check, starts the Plan Reviewer once, and records a disposition for each BLOCKER. The Engineering Manager shows the plan gate. A material change at the gate raises the revision to N plus 1 and shows the gate again with no new review. Approval of revision N leads to implementation."
/>

---

## 2. One Review, Owned by the Architect

### Who starts the review
The Architect wrote the plan, so the Architect now owns its review. After it fills Technical Context and the plan passes the structure check (`scripts/validate-spec-artifacts.mjs`), the Architect starts the Plan Reviewer **once**. It then reads the report, writes a disposition for each BLOCKER, applies the fixes it accepts, and hands the plan gate content to the Engineering Manager.

The Engineering Manager still owns the conversation with the person. It shows the plan gate and records the approval. It also tells the Architect, in every delegation, what kind of plan work this is:

| Instruction | What the Architect does |
| :--- | :--- |
| `review: start` | Plan work, then one review of the current revision (a new plan, a new plan scope, or an explicit request from the person) |
| `review: none` | Plan work only — a change at the gate, a deviation found during implementation, a Technical Context fill. No review starts. |
| `review: dispositions <report path>` | Fallback: the Engineering Manager already ran the reviewer; the Architect reads the report and writes the dispositions |

### What "once" means
A **plan scope** is the work one plan covers. A new scope — for example `Plan: REFRESH` for a new QA comment or a new ticket — starts a new lifecycle with one new review. Inside one scope, none of these start another review:

* a BLOCKER fix,
* a change the person asks for at the plan gate,
* a finding during implementation.

A second review of the same scope runs only when the person asks for it explicitly. It reviews the current revision and is appended to the same report.

### The skip test
Before starting a review, the Architect checks `<key>-<topic>.plan-review.md`. If it already holds a review block for the current plan scope, no new review starts — whatever that block's verdict was. A rerun of the Implement prompt can no longer trigger a fresh review by accident.

---

## 3. A Narrow BLOCKER and Recorded Dispositions

### Six categories, with evidence
A finding is a **BLOCKER** only when it names one of six categories and gives the **evidence**, the **consequence** and the **minimum correction**:

1. Invalid architecture.
2. Security, privacy or authentication.
3. Unsupported irreversible or high-cost decision.
4. Integration, data, migration, rollout or rollback failure.
5. Unresolved execution-critical decision (open on the critical path, with no Architect default).
6. Contradiction with research, or an omitted requirement.

Everything else — style, wording, template conformance, command syntax, bookkeeping — is at most a WARNING or a SUGGESTION. An open question in the plan no longer stops the review either: when the Architect gave it a default marked "confirm at the plan gate", it becomes a question for the person, not a blocker.

### The report is append-only
Each review is one block in the report. Its header names the reviewed plan, the research file, the **`Reviewed Plan Revision`**, the date and the verdict. A later review is appended as a new block; earlier blocks are never edited. The report says nothing about the person's approval — that belongs to the plan, not to the reviewer.

### Dispositions instead of rounds
The reviewer ends its block with an empty `Dispositions` table. The Architect fills it with one row per BLOCKER:

| Disposition | Meaning |
| :--- | :--- |
| `fixed` | The plan changed; the row names the `Plan Revision` after the fix |
| `accepted` | The plan stays as it is, with an evidence-based justification |
| `escalated` | The Architect cannot decide; the person decides at the plan gate |

A BLOCKER is resolved by a decision you can read, not by another review round. The reviewer's text and verdict stay exactly as written, so the gate shows both the finding and what was done about it.

---

## 4. Approval Bound to a Plan Revision

### Plan Revision
Every plan now has a `Plan Revision` row in `Task Details`. It starts at 1. The Architect raises it for a **material change** and writes the reason in the plan's `Changelog`. Recording an approval does not raise it.

### What the plan gate shows
The plan gate now carries everything the person needs to approve one exact version:

* the current `Plan Revision`, and the revision the review covered, with its verdict;
* where the review ran (a subagent, the Engineering Manager fallback, or a separate Pi session);
* each BLOCKER with its category and disposition;
* after a material fix: **"review covers revision N, current revision N+1"**, with the changes since the reviewed revision.

### What approval records
The approval goes into the plan's `## Human gates` section as `revision <N>, <YYYY-MM-DD>` together with the person's exact words. It is valid only while that number equals the current `Plan Revision`.

export const revisionFlow = `sequenceDiagram
  autonumber
  actor Person
  participant EM as Engineering Manager
  participant Arch as Architect
  participant PR as Plan Reviewer
  participant Plan as Plan file

  EM->>Arch: review: start
  Arch->>Plan: Write plan (Plan Revision 1)
  Arch->>PR: Start review once
  PR-->>Arch: Report (Reviewed Plan Revision 1)
  Arch->>Plan: Fix BLOCKER (Plan Revision 2)
  Arch-->>EM: Gate content + dispositions
  EM->>Person: Plan gate: review covers 1, current 2
  Person->>EM: Change requested
  EM->>Arch: review: none
  Arch->>Plan: Material change (Plan Revision 3)
  EM->>Person: Plan gate again, changes since revision 1
  Person->>EM: Approve
  EM->>Plan: Human gates: revision 3, date, quote
  Note over EM,Plan: Implementation starts in the same session`;

<PeleDiagram
  id="revision-bound-approval"
  source={revisionFlow}
  label="Revision-bound approval. The Engineering Manager sends the Architect review: start. The Architect writes the plan at Plan Revision 1 and starts the Plan Reviewer once, which returns a report for Reviewed Plan Revision 1. The Architect fixes a BLOCKER, which raises the plan to revision 2, and returns the gate content with dispositions. The Engineering Manager shows the plan gate: review covers 1, current 2. The person asks for a change; the Engineering Manager sends review: none, and the Architect makes a material change that raises the plan to revision 3. The gate is shown again with the changes since revision 1. The person approves, the Engineering Manager records revision 3 with the date and the person's words under Human gates, and implementation starts in the same session."
/>

### What happens next
* **Implementation starts right after approval**, in the same session. A later session can continue without asking again, as long as the recorded revision still equals the current one.
* **A change after approval** raises the revision, so the recorded approval no longer matches. The recovery gate fires and shows what changed; it does not start a new review. To find the changes, the agent reads the `Changelog` reasons first, then `git diff` when the plan file is tracked, then the thread. When it cannot find an edit, it says so at the gate instead of guessing.
* **Quick Flow does not change.** It never had a plan review, and the readiness block keeps the same format.

---

## 5. Where the Review Runs on Each Host

The reviewer should not share the planner's context, but the hosts give us very different tools to separate them. The model is the same everywhere; the mechanics differ, and the gate always says which one ran.

| Host | How the review runs | Write limit for the reviewer |
| :--- | :--- | :--- |
| **Claude Code** | The Architect subagent starts `.claude/agents/eversis-plan-reviewer.md` as a nested subagent | A `hooks` block in the agent file runs `eversis-plan-review-guard.cjs` before each write. It allows only `*.plan-review.md` under `docs/specs/` or `specifications/` and refuses to overwrite an existing report. Bash writes are not covered. |
| **Cursor** | Nested subagent where agent files exist. A Cursor-only install has no agent files, so the Engineering Manager runs the plan review prompt itself, possibly in the same session | Instruction only — treat it as not enforced |
| **Pi** | Pi has no subagents. `eversis_independent_review` with `mode: "plan"` runs the review in a separate, clean Pi session | The session has no `edit` or `write` tool and keeps the `bash` write guard. It returns the report text, and the main session saves it verbatim. |

### The Engineering Manager fallback
When the Architect cannot start a subagent — nesting is turned off (for example `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=1`) or no Plan Reviewer agent type exists — it does **not** review its own plan. It returns `plan review not started: <reason>`. The Engineering Manager then starts the reviewer itself and sends the Architect `review: dispositions <report path>` to finish the job.

On Pi, if the separate session cannot start, the review runs in the main session and its report begins with `Review context: same session as planning (not independent)`. The person sees that label at the gate and can judge the review accordingly.

### Honest limits
* The Claude Code write guard runs only while that subagent is active and, for a project agent, only after workspace trust is accepted. Only exit code 2 blocks a write. The guard has not yet been verified by hand.
* Whether Cursor runs the `hooks` block of an agent file is unverified.
* The nested review costs tokens: one more subagent on Claude Code and Cursor, one more clean session on Pi, once per plan scope.

---

## 6. Upgrading: Nothing to Edit by Hand

Plans and reviews written before the change keep working:

* A plan without a `Plan Revision` row counts as **revision 1**.
* An old struck-through plan gate with a quote counts as **approval of revision 1**. It stays valid until the first material change, which adds the row with revision 2.
* An old `*.plan-review.md` without `Reviewed Plan Revision` counts as a review of revision 1.
* A run that was in the middle of the old review loop keeps its settled verdict.

`--upgrade --sync` writes two new Claude Code files: `.claude/agents/eversis-plan-reviewer.md` and `.claude/hooks/eversis-plan-review-guard.cjs`. If you made your own file with either name, rename it first. A Claude Code session that is already open may need a restart before it offers the new agent.

---

## Summary

| Before | After |
| :--- | :--- |
| Up to three review rounds, and the count restarted after each change at the gate | One review per plan scope; another only on explicit request |
| Any finding could block, including wording and template conformance | Six BLOCKER categories, each with evidence, consequence and minimum correction |
| BLOCKERs resolved by another review round | BLOCKERs resolved by a recorded disposition: fixed, accepted or escalated |
| The Engineering Manager ran the review | The Architect starts the review; the Engineering Manager is the fallback |
| Approval of "the plan" | Approval of `revision <N>`, valid only while the plan stays at that revision |
| Pi reviewed the plan in the planning session | Pi reviews it in a separate, clean session |

The person still approves the plan once, and still sees every serious problem before code starts. The difference is that a review now ends with decisions on the record, and an approval now names exactly what was approved.
