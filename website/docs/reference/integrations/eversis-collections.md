---
sidebar_position: 2
title: Agent Collections MCP
---

# Agent Collections MCP

**Server key:** `eversis-collections`  
**Type:** stdio  
**Package:** [`mcp/eversis-collections-mcp/`](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/tree/master/mcp/eversis-collections-mcp) — **not published to npm**; build from a clone.

The **local first-party MCP (Model Context Protocol) bridge** for Agent Collections. It connects your coding agent — **Cursor**, **Claude Code** or **Pi** — to procedural **skills** (source: `.ai/skills/eversis-*/SKILL.md`), **Word `.docx` chapter tools** (Business Manager Docs), and **allowlisted repository scripts** — in one server alongside third-party MCPs. The installer writes the entry into each selected host's MCP file: `.cursor/mcp.json` (Cursor), `.mcp.json` (Claude Code) or `.pi/mcp.json` (Pi).

Unlike third-party servers that run via `npx`, this server **must be built** before the agent can call its tools.

## Capabilities

- **Skills in the agent** — List, read, and validate `eversis-*` skill packages; run allowlisted per-skill scripts.
- **Business Manager Docs** — Read and edit Word `.docx` release documentation by chapter (summary maps, append/update, table cells).
- **Repo automation** — Run the allowlisted root script `sync-adapters` and skill validation from the agent or CI.

## Which Agents and Prompts Use It

| Agent / prompt                                                               | When                                                                                                                                                        |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Engineering Manager** (`@eversis-implement`)                               | Skill discovery during implement; **`eversis-fine-handoff`** on Fine, plus **`eversis-promote-domain-knowledge`** when Fine's optional second draft applies |
| **QA practice** (`@eversis-qa-workflow`)                                     | QA skills on demand (`eversis-planning-tests`, regression, AC verify, …)                                                                                    |
| **Code Reviewer** (`@eversis-review`)                                        | Procedural review skills via `eversis_skills_get`                                                                                                           |
| **Business Analyst** (`@eversis-ba-docs-planner`, `@eversis-ba-docs-writer`) | Word chapter tools for release documentation                                                                                                                |
| **Context Engineer** (Research step)                                         | `eversis_context_get`/`list` — budget-aware read of `docs/context/<project>/` (see [Domain Context (SSOT)](../../domain-context))                           |
| **All agents**                                                               | When `eversis-agent-core` instructs skill discovery before broad implementation                                                                             |
| **Any agent (on request)**                                                   | `eversis-import-confluence-knowledge` (seed domain context from an existing Confluence page), `eversis-audit-domain-knowledge` (periodic review)            |
| **Contributors**                                                             | `eversis_skills_validate` (same checks as `npm run validate` in the MCP package)                                                                            |

## Tool inventory (18 tools)

| Group              | Tools                                                                                                                                                                                      | Count |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| **Skills**         | `eversis_skills_list`, `eversis_skills_get`, `eversis_skills_validate`, `eversis_skill_run_script`                                                                                         | 4     |
| **Repo**           | `eversis_repo_run_script` (`sync-adapters`)                                                                                                                                                | 1     |
| **Domain context** | `eversis_context_get`, `eversis_context_list`, `eversis_context_sync`                                                                                                                      | 3     |
| **Word / BA Docs** | `generate_summary_map`, `read_chapter`, `append_chapter`, `update_chapter`, `update_table_cell`, `list_section_elements`, `inspect_document`, `validate_docx`, `backup_docx`, `upload_to_sharepoint` (stub) | 10    |

## Tool reference

Each entry: **Focus** (goal), **How to use** (when the agent calls it), **Outcome** (what you get back).

:::note Keep in sync
When adding or changing MCP tools, update this section and the matching **Tool reference** in [`mcp/eversis-collections-mcp/README.md`](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/mcp/eversis-collections-mcp/README.md). The package README also documents document compatibility, environment variables, and tests.
:::

### Skills

#### `eversis_skills_list`

- **Focus:** Discover all `eversis-*` skill packages under `.ai/skills/`.
- **How to use:** Enabled MCP; Agent calls at the start of implement/review when `eversis-agent-core` instructs skill discovery.
- **Outcome:** JSON list of `{ id, name, description, userInvocable }` from each `SKILL.md` frontmatter. `userInvocable` is `false` when the skill is hidden from the person's `/` menu (`user-invocable: false`); a skill without the key reports `true`.

#### `eversis_skills_get`

- **Focus:** Load procedural content from a skill folder.
- **How to use:** Agent passes `skillId` (folder name) and optional `relativePath` (`SKILL.md`, `references/…`, `assets/…`); optional `startLine` / `endLine` for partial reads.
- **Outcome:** JSON with resolved file path and full or ranged text content.

#### `eversis_skills_validate`

- **Focus:** CI-quality validation of every skill package.
- **How to use:** Call from Agent or run `npm run validate` / `node dist/cli.js validate`; set `treatWarningsAsErrors: true` (or `--strict`) in CI.
- **Outcome:** JSON report of errors and warnings (frontmatter, directory name match, `SKILL.md` presence, length hints, removed frontmatter keys such as `user-invokable` (error)).

#### `eversis_skill_run_script`

- **Focus:** Run deterministic, allowlisted scripts bundled under `.ai/skills/eversis-*/scripts/`.
- **How to use:** Agent passes a script key from the MCP allowlist (e.g. stats helpers for skill authoring).
- **Outcome:** JSON with `exitCode`, `stdout`, and `stderr`.

#### `eversis_repo_run_script`

- **Focus:** Run allowlisted maintenance scripts at the repository root.
- **How to use:** Agent passes `script`: `sync-adapters` (the only allowlisted key; it runs `adapters/sync.mjs`).
- **Outcome:** JSON with `exitCode`, `stdout`, and `stderr`.

### Domain context {#domain-context}

Read, list, and refresh **domain context** — durable, cross-task knowledge (a confirmed business rule, a reusable integration pattern) stored as plain Markdown in `docs/context/`. Full concept: [Domain Context (SSOT)](../../domain-context).

#### `eversis_context_list`

- **Focus:** Discover which components exist across both layers (`docs/context/<project>/` and `docs/context/global/`).
- **How to use:** No arguments. Example: `eversis_context_list()`.
- **Outcome:** JSON array of component names with their source layer (`project` or `global`).

#### `eversis_context_get`

- **Focus:** Read one named component — project layer first, falling back to global.
- **How to use:** Pass `component` (the name from `eversis_context_list`). Example: `eversis_context_get({ component: "billing" })`.
- **Outcome:** JSON with the file's content and frontmatter; on a global-layer result, also a staleness flag comparing the local copy against the `domain-context` remote. Updates the file's `last_consulted` field as a side effect.

#### `eversis_context_sync`

- **Focus:** Pull the latest `domain-context` content into `docs/context/global/`.
- **How to use:** Optional `branch` (defaults to `main`). Example: `eversis_context_sync({ branch: "main" })`.
- **Outcome:** JSON with `{ synced, message }` — runs a `git subtree pull --squash`; failures are reported, never silently retried.

### Word (Business Manager Docs)

**Docx paths:** Pass a **project-relative** path under the consumer project (container `/workspace`), e.g. `.playwright-mcp/backups/file.docx`. Host absolute paths (`/Users/...`) are not visible inside the MCP container. `/workspace` is the consumer project only when `.agent-collections/install-selection.json` is present (same rule as domain context); without it, resolution falls back to the image cwd. Cursor sets host MCP `env.CONSUMER_PROJECT_ROOT`; vendored Claude Code sets it to `../..` (the project root, resolved against `vendor/agent-collections/`); vendored Pi sets the same `../..`, and local Pi sets the absolute project root.

#### `generate_summary_map`

- **Focus:** Map `.docx` headings to stable `chapter_id` values (`sec-0`, `sec-1`, …).
- **How to use:** First step when onboarding a document; pass `docx_path` and optional `output_md_path`.
- **Outcome:** Writes `*.summary.md` next to the doc (unless `output_md_path` is set) with section table including `hasTables` / `hasImages` flags. Locale-aware heading detection (Polish `Nagwek*`, French `Titre*`, etc.).

#### `read_chapter`

- **Focus:** Read current body text for one section before editing.
- **How to use:** Pass `docx_path` and `chapter_id` from the summary map.
- **Outcome:** Plain-text section body (heading line excluded).

#### `append_chapter`

- **Focus:** Add new paragraphs **without** removing existing content, tables, or images.
- **How to use:** Preferred for additive edits on **TEXT-SAFE** or **IMAGE-CONTAINS** sections; pass `new_content` with `\n\n` between paragraphs; optional `requires_graphics_review`.
- **Outcome:** Saved `.docx` with appended paragraphs; confirmation message with paragraph count.

#### `update_chapter`

- **Focus:** **Replace** entire section body with new plain text.
- **How to use:** Only on **TEXT-SAFE** sections with no tables/images; read with `read_chapter` first if merging existing text. See [BA Docs safety](#ba-docs-safety) below.
- **Outcome:** Saved `.docx` with replaced body; optional graphics-review placeholder paragraph.

#### `update_table_cell`

- **Focus:** Edit cells inside Word tables within a section.
- **How to use:** After `list_section_elements` confirms **TABLE-CONTAINS**; update one cell (`row`, `col`, `new_content`) or append a row (`action: append_row`, `row_values`).
- **Outcome:** Saved `.docx`; message describing the cell or row change.

#### `list_section_elements`

- **Focus:** Classify a section before choosing an edit tool.
- **How to use:** Call per `chapter_id` before `append_chapter`, `update_chapter`, or `update_table_cell`.
- **Outcome:** JSON with `content_type` (`TEXT-SAFE`, `TABLE-CONTAINS`, `IMAGE-CONTAINS`, `MIXED`), counts, and character total.

#### `inspect_document`

- **Focus:** Pre-flight analysis of an entire `.docx` before the first edit session.
- **How to use:** Especially when plan status is UNVERIFIED; pass `docx_path` only.
- **Outcome:** JSON with BOM flag, heading locale, per-section `content_type` summary, warnings, and `READY` / `WARNINGS` / `ERROR` status.

#### `validate_docx`

- **Focus:** OOXML health check — confirm Word can still open the file.
- **How to use:** Call after every edit that changes a `.docx`; pass `docx_path`. Do not rely on `unzip -t` alone.
- **Outcome:** JSON with `status` (`PASS` or `FAIL`), reasons and warnings.

#### `backup_docx`

- **Focus:** Timestamped binary backup before any modification.
- **How to use:** **Always** call before the first write in a BA Docs session; optional `backup_dir` (defaults to `backups/` beside the file).
- **Outcome:** Path to the backup copy on disk.

#### `upload_to_sharepoint`

- **Focus:** Publish finished documentation to SharePoint.
- **How to use:** Stub only — validates that `docx_path` exists.
- **Outcome:** Message that upload is not implemented; publish manually or extend this MCP for your tenant.

**Security:** `eversis_skill_run_script` and `eversis_repo_run_script` only run paths on a fixed allowlist in this package. New scripts require a PR that adds the file and the key in `src/skillScripts.ts` or `src/repoScripts.ts`. Tools that call external APIs (e.g. cloud cost APIs) are not bundled here by default; add them only with explicit env/credential requirements and review.

## Supported workflows

### Implement with skills

```text
@eversis-implement <ticket>
  ↳ Agent calls eversis_skills_list / eversis_skills_get (e.g. eversis-fine-handoff on Fine)
  ↳ You approve research and plan at human gates, and approve before the Fine QA comment is posted
```

### Business Manager Docs

```text
@eversis-ba-docs-planner → plan with chapter_ids and content types
@eversis-ba-docs-writer
  ↳ backup_docx → inspect_document → list_section_elements
  ↳ TEXT-SAFE → append_chapter or read_chapter + update_chapter
  ↳ TABLE-CONTAINS → update_table_cell
```

Full playbook: [Business Manager Docs workflow](../../main-flow/workflow/business-manager-docs).

### BA Docs safety {#ba-docs-safety}

Before editing any `.docx` through MCP:

- **Always** call `backup_docx` before the first write in a session.
- **Prefer `append_chapter`** for additive edits — it preserves tables and images.
- **`update_chapter` replaces the entire section body** — use only on **TEXT-SAFE** sections (no tables, no images); for tables use `update_table_cell`.

## Configuration

### Workspace (this repository)

```bash
docker compose build eversis-collections
```

Enable **`eversis-collections`** in **Cursor → Settings → MCP**, then restart Cursor.

```json
{
  "eversis-collections": {
    "command": "docker",
    "args": [
      "compose",
      "-f",
      "docker-compose.yml",
      "run",
      "--rm",
      "-T",
      "eversis-collections"
    ],
    "type": "stdio"
  }
}
```

`docker-compose.yml` bind-mounts **two** separate volumes: `.:/repo` (the framework checkout, resolved relative to `docker-compose.yml`'s own directory — the `-f` path is what points Compose at that file) and `${CONSUMER_PROJECT_ROOT:-${PWD}}:/workspace` (your consumer project). How `CONSUMER_PROJECT_ROOT` is set depends on the host:

- **Cursor** — the installer writes it into MCP `env` as `${workspaceFolder}`.
- **Vendored Claude Code** (copy or submodule under `vendor/` — a copy of the framework inside your repo) — `.mcp.json` runs `docker` directly: `"command": "docker"`, `"args": ["compose", "-f", "vendor/agent-collections/docker-compose.yml", "run", "--rm", "-T", "eversis-collections"]`, `"env": {"CONSUMER_PROJECT_ROOT": "../.."}`. The entry is the same on Windows, macOS and Linux: there is no shell, no `${…}` token and no helper script, so the OS of the installer run does not matter. Compose uses the folder of the `-f` file (`vendor/agent-collections/`) as its project folder and resolves the relative `../..` against it, so `/workspace` is the project root. Do not replace `../..` with `${CLAUDE_PROJECT_DIR:-.}`.
  - **Start Claude Code in the project root.** The `-f` path is relative, so Compose looks for it in the folder where Claude Code starts the server. Claude Code finds `.mcp.json` from a subfolder too (it reads it from a parent folder), but it starts the server in the session folder. From a subfolder Compose prints `open <root>/<subfolder>/vendor/agent-collections/docker-compose.yml: no such file or directory` and Claude Code shows "Connection closed". If you need sessions in a subfolder, add the local entry in [Claude Code sessions in a subfolder](#claude-code-sessions-in-a-subfolder).
- **Absolute (non-vendored) Claude Code** — still uses MCP `env` `${CLAUDE_PROJECT_DIR:-.}` and a baked `AGENT_COLLECTIONS_HOME` fallback on the `-f` path.
- **Pi** (opt-in, `.pi/mcp.json`) — Pi starts the server with `docker` directly, without a shell, so the entry holds no `${…}` token and no helper script.
  - **Vendored:** the same entry as vendored Claude Code above (`-f vendor/agent-collections/docker-compose.yml`, `CONSUMER_PROJECT_ROOT` `../..`), identical on Windows, macOS and Linux.
  - **Local:** `-f <framework path>/docker-compose.yml` and `env.CONSUMER_PROJECT_ROOT` set to the absolute project root. Pi expands `$` in `env`, so each `$` in the root is written as `$$`. On Windows the installer writes both paths as `C:/...` paths. `AGENT_COLLECTIONS_HOME` is not read when Pi starts the server, so re-run the installer after you move the framework. A local-mode `.pi/mcp.json` holds this machine's paths; do not commit it.
  - **Start Pi in the project root.** Pi reads `.pi/mcp.json` (and all of `.pi/`) only from the folder it starts in; it does not look in parent folders. A session started in a subfolder gets no project MCP server, skills or prompts.
  - Pi reads `.pi/mcp.json` only after project trust; check it with `pi mcp list`.

`${PWD}` is only a fallback (`PWD` is often the compose-file directory when `-f` is `vendor/agent-collections/docker-compose.yml`). Domain-context tools read `docs/context/` through `/workspace`, not `/repo`, and only treat `/workspace` as the project when `install-selection.json` is there. See [Domain Context (SSOT)](../../domain-context) and [MCP Setup](../../getting-started/mcp-setup#domain-context-needs-the-project-volume-not-just-the-framework-volume).

#### Claude Code sessions in a subfolder {#claude-code-sessions-in-a-subfolder}

The vendored entry works only when Claude Code starts in the project root. To use the server in sessions started in a subfolder, add a local-scope entry with an absolute `-f` path. Run this once in the project root:

```bash
claude mcp add --scope local eversis-collections -e CONSUMER_PROJECT_ROOT=../.. -- docker compose -f "$PWD/vendor/agent-collections/docker-compose.yml" run --rm -T eversis-collections
```

- An entry added in the project root also applies to sessions started in its subfolders.
- Keep the server name before `-e`. `-e` takes several values, so `-e CONSUMER_PROJECT_ROOT=../.. eversis-collections` fails with "Invalid environment variable format".
- **Windows:** in Git Bash `$PWD` gives a `/c/...` path. Use the Windows path instead, with forward slashes, for example `C:/path/to/project/vendor/agent-collections/docker-compose.yml`, or run the command in PowerShell, where `$PWD` is a Windows path.
- Claude Code stores local entries per project path. On Windows the drive-letter case must match how the project is opened: VS Code opens `c:/Users/...`, while a PowerShell run may store `C:/Users/...`.
- A local entry overrides the project entry in `.mcp.json`. Remove it when you no longer need it: `claude mcp remove --scope local eversis-collections`.

### Consumer project (framework outside workspace)

1. Clone the framework once and set **`AGENT_COLLECTIONS_HOME`** to that checkout (must contain `.ai/skills` and `docker-compose.yml`).
2. Bootstrap with `setup-agent-collections.sh --build-mcp` — see [Installation — Step 2](../../getting-started/installation#step-2--install-into-your-project).
3. Enable **`eversis-collections`** in Cursor MCP settings, approve the project server when Claude Code asks, or trust the project in Pi. Then restart the agent.

The setup script writes `docker compose -f ${env:AGENT_COLLECTIONS_HOME}/docker-compose.yml run --rm -T eversis-collections` in your project's `.cursor/mcp.json` (local mode) — the `-f` path is the only place `AGENT_COLLECTIONS_HOME` is used; Compose resolves the `.:/repo` bind mount relative to that file's own directory. For Cursor, the second volume uses host `CONSUMER_PROJECT_ROOT` `${workspaceFolder}`. Absolute (non-vendored) Claude Code still uses `${CLAUDE_PROJECT_DIR:-.}` in MCP `env`. Vendored Claude Code uses the relative `../..` above. Vendored Pi uses the same `../..` entry; local Pi writes the absolute framework and project paths (see above). `${PWD}` is only a fallback. Export `AGENT_COLLECTIONS_HOME` where the Cursor process can see it — see [Installation](../../getting-started/installation).

## Do not register skills as Agent Skills

For this framework, consume skills through **`eversis_skills_*` MCP tools** — do **not** register `.cursor/skills/` as Cursor **Agent Skills**. See [Skills overview](../skills/overview) and [AGENTS.md](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/AGENTS.md).

## Verify

After restart, confirm tools such as **`eversis_skills_list`** appear in Cursor **Agent** or in Claude Code `/mcp`. In Pi, check the server with `pi mcp list`. If tools are missing, rebuild the image with `docker compose build eversis-collections` and check that it built successfully.

## Authentication

No OAuth or API keys. The server **runs in a Docker container**; Node.js is only needed to develop the package itself (see [`mcp/eversis-collections-mcp/`](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/tree/master/mcp/eversis-collections-mcp)'s build/test scripts). A **Docker Compose build step is required** before tools are available — unlike `npx`-based third-party MCPs.

Optional: set **`AGENT_COLLECTIONS_HOME`** when walk-up auto-detection cannot find `.ai/skills` from your workspace — it is used only to locate the right `docker-compose.yml` via `-f`, never passed into the container itself.

## Official Documentation

- [MCP package README](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/mcp/eversis-collections-mcp/README.md) — document compatibility (BOM, locale), environment variables, tests, CLI
- [MCP setup](../../getting-started/mcp-setup) — workspace vs user profile, third-party servers

## When NOT to Use

- Projects that **do not** vendor Agent Collections skills and never run `@eversis-implement`, `@eversis-review`, or BA Docs prompts (you may omit this server from your host's MCP file).
- Loading a single `SKILL.md` once by hand — you can **`@`-attach** the file or read it directly without MCP when you are not running the full orchestration workflow.
- Registering `.cursor/skills/` in Cursor **Agent Skills** UI — use this MCP instead.
