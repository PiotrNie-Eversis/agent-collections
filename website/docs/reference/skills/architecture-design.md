---
sidebar_position: 2
title: Architecture Design
---

# Architecture Design

**Folder:** `.ai/skills/eversis-architecture-designing/`  
**Used by:** Architect

Provides a structured 5-step process for designing solution architecture. Plan authoring is delegated to **`eversis-creating-implementation-plans`** — see [Creating Implementation Plans](./creating-implementation-plans).

## Process

### Step 1: Understand the Business Goal

Analyze the task requirements and business context to ensure the solution addresses the actual problem.

### Step 2: Analyse the Codebase

Use the `eversis-codebase-analysing` and `eversis-implementation-gap-analysing` skills to understand existing architecture and identify what needs to change.

### Step 3: Ask Clarifying Questions

Identify ambiguities and missing information before committing to a design.

### Step 4: Design the Solution

Create the architecture following established patterns and principles.

### Step 5: Author the Plan

Load **`eversis-creating-implementation-plans`** to produce the `.plan.md` artifact using `plan.example.md`. The Plan Reviewer validates the plan via `@eversis-review-plan` before implementation. The Architect starts it once per plan scope, after Technical Context is filled and the plan passes the structure check, then appends a disposition for each BLOCKER and returns the gate content; the Engineering Manager starts the reviewer only as a fallback. The procedure is the section "Plan review (Architect)" of the [Plan](../prompts/internal/plan) prompt.

## Boundaries

The Architect role is design-only. It may run the structure validator `scripts/validate-spec-artifacts.mjs` on the plan file, start the Plan Reviewer subagent once per plan scope, and append the `Dispositions` section to `*.plan-review.md` (or save a report the reviewer returned as text, verbatim). It never edits the reviewer's text or verdict, never edits application source code, and never runs build, test, lint, typecheck or deployment commands.

## Enforced Patterns

| Category | Patterns |
|---|---|
| **Software Design** | DRY, KISS, DDD, TDD, CQRS, SOLID |
| **Architecture** | Hexagonal, Layered, Modular |
| **UI/UX** | Atomic Design, WCAG |
| **Security** | OWASP TOP10 |

## Connected Skills

- `eversis-creating-implementation-plans` — plan template, structure, and definition-of-done rules
- `eversis-codebase-analysing` — Understand existing architecture.
- `eversis-implementation-gap-analysing` — Focus on necessary changes only.
- `eversis-technical-context-discovering` — Establish project conventions.
- `eversis-sql-and-database-understanding` — Database schema and data model design.
