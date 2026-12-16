# specs

Feature **research** and **implementation plan** artifacts for Agent Collections delivery (mandatory Delivery Standard).

Part of the project deliverables triad with [`docs/context/`](../context/) and [`docs/plans/`](../plans/) — see [`docs/architecture/agents-md-standard.md`](../architecture/agents-md-standard.md).

Canonical rule: [`.ai/rules/orchestration/spec-driven-development.md`](../../.ai/rules/orchestration/spec-driven-development.md).

## Naming convention

`docs/specs/<key>-<topic>/` — ticket key, then at most three hyphen-separated topic words (e.g. `docs/specs/proj-123-context-management/`). Research and plan file names repeat the folder name.

```text
docs/specs/proj-123-context-management/
  proj-123-context-management.research.md
  proj-123-context-management.plan.md
```

| Artifact | When |
|----------|------|
| `*.research.md` | Before plan (Full / SDD); human approve before planning |
| `*.plan.md` | Before implementation; human approve before broad code |
| `*.plan-review.md` | Optional plan validation |

Do **not** start implementation without approved research and plan when SDD applies.

**Implement** entry (`eversis-implement`) must run the **adequacy checklist** before Research/Plan SKIP — see skill `eversis-orchestrating-implementation`.

## This repository (`agent-collections`)

All `docs/specs/*/` subfolders are **tracked on `develop`**, regardless of ticket prefix or naming. `master` leaves them out (`.release-exclude`), so only this `README.md` ships with the framework tree.

## Consumer projects

Use the same `docs/specs/<key>-<topic>/` convention (e.g. `docs/specs/proj-123-context-management/`). Whether those folders are committed or gitignored is a **project choice** — document it in your stack / AGENTS if needed.
