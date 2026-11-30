---
sidebar_position: 1
title: Agents Overview
---

# Agents Overview

**Thirteen specialized roles** plus **three internal workers** mirror a full product-engineering team across **Ideate → Implement → Review**.

In **Cursor**, roles map to **rules** (`.cursor/rules/eversis-*.mdc`), **prompts** (SSOT under **`.ai/prompts/{public,internal}/`** as `eversis-*.md`), and **skill packages** (`.ai/skills/eversis-*/`, loaded via **`eversis-collections` MCP** — `eversis_skills_*`, optional **`eversis_skill_run_script`**). **Entry:** stable prompt ids, optional **`/eversis-*`** slash shims (generated under `.cursor/commands/` by the Cursor adapter), or **`@`** attach when your IDE surfaces SSOT or generated command files.

The canonical packaging and mappings are documented in the [Framework reference](../../framework). Entry points for this repository are **`AGENTS.md`** (root) and the always-on rule **`.cursor/rules/eversis-agent-core.mdc`**.

**Starter rule packs in this repo:** seven rules ship from `adapters/cursor/rule-map.yaml`. In Cursor, `eversis-agent-core.mdc` and `eversis-testing-and-terminal.mdc` always apply. `eversis-accessibility.mdc` applies to UI files (`*.tsx`, `*.jsx`, `*.vue`, `*.html`, `*.svelte`). `eversis-engineering-manager.mdc` (with **`/eversis-implement`**), `eversis-code-reviewer.mdc` (with **`/eversis-review`**), `eversis-fine-handoff.mdc` and `eversis-spec-driven-development.mdc` are attached or loaded by id. Other roles use the **canonical template** filenames in the table below (`eversis-role-<role>.mdc`); add those files when you split behavior out of the core packs — they are **not** all shipped in agent-collections (delegated prompts + skills carry most role behavior).

**Claude Code subagents:** the Claude adapter also writes four subagents under `.claude/agents/` (from `adapters/claude/agent-map.yaml`): `eversis-context-engineer` (research), `eversis-architect` (plan), `eversis-plan-reviewer` (plan review; may write only `*.plan-review.md`) and `eversis-code-reviewer` (review, read-only). The Engineering Manager delegates research, planning and code review to them; the Architect starts the Plan Reviewer once per plan scope, and the Engineering Manager starts it only as a fallback.

## How roles work

Each role defines:

- **Purpose** — What it optimizes for and what it refuses to do.
- **Packaging** — Which rule file and prompts implement it in Cursor.
- **Tools** — MCP servers, terminal, and Cursor Agent capabilities you enable in **Cursor Settings → MCP**.
- **Skills** — Reusable procedures in **`.ai/skills/`**; load content through **`eversis-collections` MCP** (`eversis_skills_get`, **`eversis_skill_run_script`** for allowlisted automation, etc.).
- **Handoffs** — Which prompt or approval gate comes next (human gates after research and plan per **`eversis-agent-core.mdc`**), not ad-hoc mode switches.

## Agent Handoff Diagram

import PeleDiagram from '@site/src/components/PeleDiagram';

export const handoffFlow = `flowchart TD
    ba["Business Analyst<br/>@eversis-analyze-materials"] -->|Start implementation| em["Engineering Manager<br/>@eversis-implement"]
    em -->|Delegates| ce["Context Engineer"]
    em -->|Delegates| arch["Architect<br/>(plan)"]
    em -->|Delegates| se["Software Engineer"]
    em -->|Delegates| devops["DevOps Engineer"]
    em -->|Delegates| e2e["E2E Engineer"]
    em -->|Delegates| pe["Prompt Engineer"]
    em -->|Delegates| uir["UI Reviewer"]
    arch -->|Starts once per plan scope| pr["Plan Reviewer<br/>(review-plan)"]
    em -.->|Fallback only| pr
    em -->|Code review, same run| cr["Code Reviewer<br/>@eversis-review"]`;

<PeleDiagram
  id="agent-handoff"
  source={handoffFlow}
  label="Agent handoffs. The Business Analyst, with @eversis-analyze-materials, hands over to the Engineering Manager, who starts implementation with @eversis-implement. The Engineering Manager delegates to the Context Engineer, the Architect, the Software Engineer, the DevOps Engineer, the E2E Engineer, the Prompt Engineer and the UI Reviewer. The Architect starts the Plan Reviewer once per plan scope; the Engineering Manager starts it only as a fallback. After implementation the Engineering Manager runs the Code Reviewer with @eversis-review in the same run."
/>

## Roles by phase

### 📋 Product ideation

#### Business Analyst

- **Focus:** orchestrating discovery workshop materials into **Jira-ready epics and stories**, or iterating on an existing backlog.
- Cleans transcripts, extracts tasks, runs quality review, and formats for Jira — with **human gates** before sync.
- **Invoke:** `@eversis-analyze-materials` or `/eversis-analyze-materials`.

### 🛠 Development

#### Context Engineer

- **Focus:** requirements, context, and domain understanding for a task.
- Gathers information from Jira, Confluence, codebase, and attachments; produces **`*.research.md`** under `docs/specs/`.
- Delegated via `@eversis-implement` → internal research prompt.

#### Architect

- **Focus:** solution design and **implementation plans** with phases, Technical Context, and acceptance checks.
- Produces **`*.plan.md`** — the Architect starts the Plan Reviewer once per plan scope and appends a disposition for each BLOCKER, then you approve the plan, bound to its `Plan Revision`, before broad code changes.

#### Plan Reviewer

- **Focus:** adversarial stress-test of implementation plans before coding.
- Produces **`*.plan-review.md`** with `Reviewed Plan Revision` and verdict `APPROVED` or `REVISIONS NEEDED`; each BLOCKER names one of six categories.
- Runs once per plan scope, started by the Architect (the Engineering Manager only as a fallback).
- Delegated via `@eversis-implement` → internal [Review Plan](../prompts/internal/review-plan) prompt.

#### Engineering Manager

- **Focus:** **orchestrating** the Implement phase — research → plan → plan review → code → code review in the same run → Fine.
- Delegates by task type; enforces human gates and **Fine → QA comment draft**.
- **Invoke:** `@eversis-implement` or `/eversis-implement` + `eversis-engineering-manager.mdc`.

#### Software Engineer

- **Focus:** implementing the **agreed plan** (backend and frontend).
- For UI: design system, accessibility, and `@eversis-review-ui` with Figma + Playwright MCP.

#### Prompt Engineer

- **Focus:** designing and optimizing **LLM application prompts** (runtime prompts, not Cursor packaging).

#### DevOps Engineer

- **Focus:** infrastructure, **CI/CD**, observability, and cloud cost governance.

### ✅ Quality

#### Code Reviewer

- **Focus:** structured code review (PASS / BLOCKER / SUGGESTION).
- **Invoke:** `@eversis-review` or `/eversis-review` + `eversis-code-reviewer.mdc`.

#### UI Reviewer

- **Focus:** **read-only** UI verification — Figma (EXPECTED) vs browser (ACTUAL).
- **Invoke:** `@eversis-review-ui` or `/eversis-review-ui`.

#### E2E Engineer

- **Focus:** **Playwright** end-to-end tests for critical user journeys.

### ⚙️ Cursor customization

#### Cursor customization engineer

- **Focus:** designing, creating, and reviewing **Cursor packaging** — rules, skills, prompts, `AGENTS.md`.
- **Invoke:** `@eversis-create-custom-agent` and related `eversis-create-custom-*` prompts.

#### Cursor customization orchestrator

- **Focus:** coordinating **multi-step** customization (research → create → review).
- See [orchestrator](./cursor-customization-orchestrator).

---

## Reference tables

### 📋 Product ideation

- **[Business Analyst](./business-analyst)** — converts workshop materials into Jira-ready epics and stories.

| Role                                   | Eversis packaging (rules / prompts)                                | Role summary                                                  | Typical MCP / tools                               |
| -------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------- | ------------------------------------------------- |
| [Business Analyst](./business-analyst) | `eversis-role-business-analyst.mdc` · `@eversis-analyze-materials` · [analyze-materials](../prompts/public/analyze-materials) | Converts workshop materials into Jira-ready epics and stories | Atlassian, Figma, PDF Reader, Sequential Thinking |

### 🛠 Development

- **[Context Engineer](./context-engineer)** — gathers requirements, builds context, and identifies gaps before planning.
- **[Architect](./architect)** — designs solutions and creates implementation plans.
- **[Plan Reviewer](./plan-reviewer)** — stress-tests plans before coding begins.
- **[Engineering Manager](./engineering-manager)** — orchestrates implementation by delegating to specialized roles.
- **[Software Engineer](./software-engineer)** — implements code against the approved plan.
- **[Prompt Engineer](./prompt-engineer)** — designs, optimizes, and secures LLM application prompts.

| Role                                         | Eversis packaging (rules / prompts)                                                                                | Role summary                                                                                    | Typical MCP / tools                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| [Context Engineer](./context-engineer)       | `eversis-role-context-engineer.mdc` · [research](../prompts/internal/research) (via [implement](../prompts/public/implement)) | Gathers requirements, builds context, identifies gaps                                           | Atlassian, Figma, PDF Reader, Sequential Thinking           |
| [Architect](./architect)                     | `eversis-role-architect.mdc` · [plan](../prompts/internal/plan) (via [implement](../prompts/public/implement))                | Designs solutions, creates implementation plans (read-only — no build/test)                     | Atlassian, Context7, Figma, PDF Reader, Sequential Thinking |
| [Plan Reviewer](./plan-reviewer)             | [review-plan](../prompts/internal/review-plan) (via [implement](../prompts/public/implement))                                 | Stress-tests plans before coding; produces `.plan-review.md`                                    | Context7, Sequential Thinking                                 |
| [Engineering Manager](./engineering-manager) | `eversis-role-engineering-manager.mdc` · **`eversis-engineering-manager.mdc`** in this repo · [implement](../prompts/public/implement) | Orchestrates implementation by delegating to specialized roles                                  | Atlassian, Sequential Thinking                              |
| [Software Engineer](./software-engineer)     | `eversis-role-software-engineer.mdc` · [implement](../prompts/public/implement) (internal delegates on role page)            | Implements code against the plan                                                                | Context7, Figma, Playwright, Sequential Thinking            |
| [Prompt Engineer](./prompt-engineer)         | `eversis-role-prompt-engineer.mdc` · [engineer-prompt](../prompts/internal/engineer-prompt) (via [implement](../prompts/public/implement)) | Designs, optimizes, and secures LLM application prompts (runtime prompts, not Cursor packaging) | Context7, Sequential Thinking                               |

### 🏗 Infrastructure and DevOps

- **[DevOps Engineer](./devops-engineer)** — automates infrastructure, CI/CD, and cloud cost governance.

| Role                                 | Eversis packaging (rules / prompts)                             | Role summary                                                          | Typical MCP / tools                                                                          |
| ------------------------------------ | --------------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| [DevOps Engineer](./devops-engineer) | `eversis-role-devops-engineer.mdc` · [implement](../prompts/public/implement) (internal delegates on role page) | Infrastructure automation, CI/CD, cloud governance, cost optimization | Context7, Sequential Thinking, AWS API, AWS Docs, GCP Gcloud, GCP Observability, GCP Storage |

### ✅ Quality

- **[Code Reviewer](./code-reviewer)** — reviews code quality, security, and correctness.
- **[UI Reviewer](./ui-reviewer)** — verifies the UI matches Figma design.
- **[E2E Engineer](./e2e-engineer)** — creates and maintains Playwright end-to-end tests.

| Role                             | Eversis packaging (rules / prompts)                                                                 | Role summary                                                                         | Typical MCP / tools                              |
| -------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------ |
| [Code Reviewer](./code-reviewer) | `eversis-role-code-reviewer.mdc` · **`eversis-code-reviewer.mdc`** in this repo · [review](../prompts/public/review) | Reviews code quality, security, correctness (structured PASS / BLOCKER / SUGGESTION) | Atlassian, Context7, Figma, Sequential Thinking  |
| [UI Reviewer](./ui-reviewer)     | `eversis-role-ui-reviewer.mdc` · [review-ui](../prompts/public/review-ui)                            | Verifies UI matches Figma design (read-only verification)                            | Figma, Playwright, Context7                      |
| [E2E Engineer](./e2e-engineer)   | `eversis-role-e2e-engineer.mdc` · [implement-e2e](../prompts/internal/implement-e2e) (via [implement](../prompts/public/implement)) | Creates and maintains Playwright E2E tests                                           | Playwright, Context7, Figma, Sequential Thinking |

### ⚙️ Cursor customization (delegated prompts)

- **[Cursor customization engineer](./cursor-customization-engineer)** — designs and reviews Cursor packaging (rules, skills, prompts).
- **[Cursor customization orchestrator](./cursor-customization-orchestrator)** — coordinates multi-step Cursor customization work.

| Role                                                                     | Eversis packaging (rules / prompts)                                                   | Role summary                                                                                            | Typical MCP / tools           |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------- |
| [Cursor customization engineer](./cursor-customization-engineer)         | `eversis-role-cursor-customization.mdc` · [create-custom-agent](../prompts/public/create-custom-agent) (and related create-custom prompts) | Designs, creates, reviews, and improves Cursor packaging — rules, skills, prompts, project instructions | Context7, Sequential Thinking |
| [Cursor customization orchestrator](./cursor-customization-orchestrator) | Composed workflow · [create-custom-agent](../prompts/public/create-custom-agent) (and related) | Coordinates complex, multi-step Cursor customization (research → create → review)                       | Sequential Thinking           |

### 🔧 Internal workers (not user-invocable)

These workers are not used as standalone **`@`** prompts. They are delegated from the [Cursor customization orchestrator](./cursor-customization-orchestrator) flow (isolated context per step).

- **[Customization researcher](./cursor-customization-researcher)** — analyzes codebases and docs to extract patterns.
- **[Customization artifact creator](./cursor-customization-artifact-creator)** — creates and modifies Cursor packaging files.
- **[Customization artifact reviewer](./cursor-customization-artifact-reviewer)** — validates quality and consistency of artifacts.

| Worker                          | Page                                                                               | Role                                                                          |
| ------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Customization researcher        | [cursor-customization-researcher](./cursor-customization-researcher)               | Analyzes codebases and documentation, extracts patterns (read-only summaries) |
| Customization artifact creator  | [cursor-customization-artifact-creator](./cursor-customization-artifact-creator)   | Creates and modifies Cursor packaging files per specification                 |
| Customization artifact reviewer | [cursor-customization-artifact-reviewer](./cursor-customization-artifact-reviewer) | Validates quality and consistency of artifacts (read-only findings)           |
