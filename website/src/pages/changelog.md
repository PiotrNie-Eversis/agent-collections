---
title: Changelog
---

:::tip Source of truth
This page is **generated** from [`CHANGELOG.md`](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/CHANGELOG.md) in the repository root. Edit that file only, then run `node scripts/sync-changelog.mjs` (or rely on `website` `prestart` / `prebuild`). Do not hand-edit this page.
:::

# Changelog

All notable changes to **Agent Collections** (`agent-collections`) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Policy

- **Release unit:** one SemVer git tag on this repository (core `.ai/`, plus adapters / installer / MCP when present).
- **Breaking changes:** every breaking release **must** include a **Migration** subsection with consumer steps (see [README](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/README.md) upgrade contract).
- **Project-owned paths** are never overwritten by upgrade tooling without explicit opt-in (see README).

## [Unreleased]

## [0.7.2] — 2026-12-17

### Changed

- **CI tests the framework on Pi 1.7.0 (AC-385)** — the `pi-load-check:pinned` job (merge requests and `develop` pushes that touch Pi-related paths) now installs Pi 1.7.0 instead of 1.5.0 (`PI_VERSION_PINNED`). The load check, the Pi adapter unit tests and the process rules and file exclusions integration tests pass on Pi 1.7.0. The minimum Pi version stays 1.5.0; it is no longer checked in CI.
- **CI runs the Pi search filter tests that need `rg` (AC-386)** — both Pi CI jobs (`pi-load-check:pinned` and `pi-load-check:latest`) now install `rg` (the Debian `ripgrep` package) before the tests and print its version in the job log. The search filter tests of the file exclusions extension that call the real `rg` now run in CI. Before, 65 of them skipped because the job image has no `rg`, and the job stayed green. Three of them still skip, because the job runs as root and root can read every file. The file exclusions integration test now also calls Pi's built-in `grep` tool. Nothing changes for consumer projects.

### Fixed

- **Windows: `--link-mode symlink` creates junctions again (AC-380)** — in Git Bash the junction command the installer ran always failed and its error was hidden, so a local install with `--link-mode symlink` copied every skill into `.claude/skills/` and `.cursor/skills/`, printed one `Link failed for <name> — copied instead` warning per skill (100 for Claude Code and Cursor) and created no junction. The installer now creates the directory junctions with Node, and a skill whose link still fails is copied with one warning per mirror that gives the count and the first error (`Could not link <count> of <total> skill package(s) into <mirror>/ — copied instead (first error: <message>)`). On every OS this one warning replaces the warning per skill. Local Windows installs recorded with `linkMode` symlink get junctions on the next `--upgrade --sync`.

## [0.7.1] — 2026-12-17

### Fixed

- **Pi on Windows: a search through `..` behind a link is checked, and judging stops sooner (AC-113)** — in Git Bash, `grep -rn x link/../src` and `cd link && grep -rn x ../src` go up from the target of a link or junction, but the file-exclusion extension read `..` as text on Windows. Such a search could be left unchecked and show lines of an excluded file. On Windows a folder with `..` behind a link or junction now never counts as reaching nothing, so its result is checked line by line. The file lookups for one checked result now also stop after 1.5 seconds; on Windows the old count limit alone took 6–10 seconds. Lines after the limit are hidden and counted, as before.
- **Pi load check passes when Pi has no model set up (AC-280)** — since Pi 1.7.0, Pi writes a "Warning: No models available. …" block (a header line plus two indented doc paths) to stderr when no model or provider is set up. The load check runs Pi without a model or provider keys, so it always got this block and failed, although every prompt and skill loaded. The check now shows the block as `info: Pi has no model set up (expected; the check runs without provider keys): <header line>` instead of failing. Any other stderr text still fails the check and is named in the problem, also when the warning is present; the raw `Pi stderr:` block in the report stays unfiltered.

## [0.7.0] — 2026-12-16

### Added

- **Hosts block the plan until the research gate is approved (AC-284)** — a plan can no longer be written or edited with file tools while the research gate of its task is open. Claude Code runs the new hook `.claude/hooks/eversis-research-gate-guard.cjs` from a `PreToolUse` entry (matcher `Write|Edit|MultiEdit`) in `.claude/settings.json`, in the main session and inside subagents; the gate-state reader `.claude/hooks/eversis-gate-state.cjs` sits next to it. Pi gets the extension `.pi/extensions/eversis-research-gate.ts`, which blocks Pi's `edit` and `write` tools on a plan. Cursor is not enforced: the Cursor hook behaviour the guard needs was not checked on a real Cursor build, so no Cursor hook is written and the Engineering Manager's gate rules stay an instruction there. Guarded plans are `*.plan.md` files under `docs/specs/`. A plan in a task folder is paired with every `*.research.md` directly in that folder; a plan directly in `docs/specs/` is paired with research files directly in `docs/specs/` that have the same stem or the same task key (`proj-123`, not `proj-1230`). When several research files pair, the worst state wins. The gate counts as approved when the `Approve research…` item in `## Human gates` is struck through and carries the person's words in a non-empty quote (recommended: ``1. ~~Approve research~~ — 2026-01-02 (`ok`)``). Not blocked: research files, plan reviews and every other file, shell and MCP writes of a plan, and a plan with no paired research file or no research gate. The block message names the research file and the open gate line, says how to record a real approval, and says that only the person, not the agent, may correct the gate or write the plan; in Claude Code it starts with `eversis-research-gate-guard: refused:`. When the reader fails, Claude Code asks the person in the main session and refuses in a subagent; Pi blocks. `--doctor` gains the lines `Claude research gate guard entry` and `Claude research gate guard self-test`.

### Fixed

- **Vendored upgrade without `rsync` no longer deletes the framework (AC-377)** — in a `--vendor=copy` install, `--upgrade` run with the vendored installer (`vendor/agent-collections/scripts/setup-agent-collections.sh`) on a machine without `rsync` copied the framework onto itself: each directory was removed before it was copied, so `.ai/`, `adapters/`, `scripts/` and `templates/` disappeared from `vendor/agent-collections/`. The vendor step now sees that the framework already lives in the vendor directory and skips the copy. If an earlier upgrade already emptied it, restore the committed copy from Git (`git checkout -- vendor/agent-collections`) before upgrading again.
- **Vendored skills mirrors are the same on every OS (AC-378)** — in vendored installs (submodule or copy) the committed `.claude/skills/eversis-*` and `.cursor/skills/eversis-*` mirrors followed `linkMode` and the OS of whoever ran `--upgrade --sync` last: Windows committed copies, macOS / Linux committed symlinks. Mixed teams got a large mirror diff on every upgrade, and committed symlinks broke Windows checkouts without `core.symlinks`. Vendored Claude Code and Cursor mirrors are now always copies, like the Pi mirror, whatever `--link-mode` or the recorded `linkMode` says; the recorded value is kept, and a typed `--link-mode symlink` with Claude Code or Cursor selected prints one warning. Hand-changed entries are copied to `.claude/pre-agent-collections-backup/skills/` / `.cursor/pre-agent-collections-backup/skills/` first (one summary line per mirror), and the installer records its copies in the new `.agent-collections/claude-skills-mirror.json` / `.agent-collections/cursor-skills-mirror.json`. Skills-mirror manifest hashes now read CRLF as LF in text files, so `.agent-collections/pi-skills-mirror.json` no longer changes between Windows and macOS / Linux. Local installs are unchanged.

### Migration

- **Vendored skills mirrors: re-run the upgrade once (AC-378)** — the pin owner runs `setup-agent-collections.sh --upgrade --sync` once, on any OS, with a framework version that has this fix (bump the submodule pin first), and commits the result.
  - `git status` shows `.claude/skills/eversis-*` and `.cursor/skills/eversis-*` changing from symlinks to folders (on macOS / Linux-made mirrors), plus the new `.agent-collections/claude-skills-mirror.json` and `.agent-collections/cursor-skills-mirror.json`. Commit all of them.
  - Symlinks (and Windows junctions) are only unlinked, never deleted recursively, so the vendored framework is not touched, and they are not backed up.
  - If the run reports backups, review `.claude/pre-agent-collections-backup/` and `.cursor/pre-agent-collections-backup/`, then delete them and do not commit them. The replaced content is also in Git history.
  - `.agent-collections/pi-skills-mirror.json` may change once.
  - Every teammate who runs `--upgrade --sync` must use a framework version with this fix. An older installer on macOS / Linux makes symlinks again.
- **Research gate guard: upgrade and check existing approvals (AC-284)** — run `setup-agent-collections.sh --upgrade --sync` to get the new `PreToolUse` entry in `.claude/settings.json`, the guard and reader in `.claude/hooks/` and the Pi extension, and commit them. `--doctor` checks the entry and runs the guard's self-test. Cursor gets no hook (not enforced).
  - The guard trusts the struck-through gate line in the research file's `## Human gates` section until the harness records approvals itself. That section is plain text the agent can edit, so an approval the agent writes itself still passes.
  - A task with an open research gate and an existing plan can no longer edit that plan with file tools until the gate is recorded. This also applies to plans kept directly in `docs/specs/` whose research file has the same stem or task key. A plan directly in `docs/specs/` with no task key in its name is not paired with a research file of an unrelated name.
  - Existing research approvals keep working with no edit when the struck-through gate line carries the person's quote in backticks or double quotes (also typographic `“…”` / `„…”`), on one line or, for backticks, continued over several lines of the same list item.
  - A gate struck through with no quote (for example `— pending` or `**Done**.`) stays open: the person records their quote on that line to edit the plan again.
  - If the guard blocks wrongly, the person (not the agent) corrects the gate in the research file or writes the plan.

## [0.6.0] — 2026-12-15

### Fixed

- **Submodule teammates build the MCP image before the first start (AC-283)** — the installation guide, the README, the migration guide and the installer summary now tell teammates of a submodule install to run `docker compose -f vendor/agent-collections/docker-compose.yml build eversis-collections` after `git submodule update --init --recursive`; the installation guide also adds the read-only `setup-agent-collections.sh --doctor` check. The committed MCP configuration then connects on the first IDE start instead of timing out while the image builds. Teammates do not run the installer; `--upgrade --sync` stays the pin owner's step and a repair when the committed configuration is missing.
- **Vendored Claude Code on Windows starts the MCP server through Git Bash (AC-299)** — vendored installs (copy or submodule) wrote `bash -c` for `eversis-collections` in `.mcp.json` on every OS. On Windows `bash` on the `PATH` is often the WSL relay, so with a WSL distro that has no `/bin/bash` (for example Docker Desktop's) the server died at start and Claude Code showed "Connection closed"; a hand fix was lost on the next `--upgrade`. When the installer runs on Windows it now writes `cmd /c … scripts\mcp-bash.cmd -c …`: `cmd` changes to the project folder and runs the new shim `scripts/mcp-bash.cmd`, which finds Git Bash (`CLAUDE_CODE_GIT_BASH_PATH`, the usual Git for Windows folders, then next to `git.exe` on `PATH`, never `bash` from `PATH`) and runs the same locator as before. Every vendored Claude Code install, on every OS, now copies `scripts/mcp-bash.cmd`. Without Git Bash the shim prints that Git for Windows (Git Bash) is required and names `CLAUDE_CODE_GIT_BASH_PATH`. The macOS / Linux entry is unchanged.
- **`release:master` and `pi:load-check` on Windows start Git Bash, not the WSL relay (AC-304)** — both scripts started `bash` from `PATH`, which from PowerShell or cmd is often the WSL relay, so with a WSL distro that has no `/bin/bash` the run stopped at once. On Windows they now find Git Bash in the same order as `scripts/mcp-bash.cmd` (`CLAUDE_CODE_GIT_BASH_PATH`, the usual Git for Windows folders, then next to `git.exe` on `PATH`, never `bash` from `PATH`); when only Git's `usr\bin\bash.exe` is found, Git's `usr\bin` and `mingw64\bin` folders go in front of `PATH` so the script finds its tools. Without Git for Windows they stop with a message that Git for Windows (Git Bash) is required and that names `CLAUDE_CODE_GIT_BASH_PATH`. On Windows the Pi load check now passes one PATH variable to the installer (it used to pass both `Path` and `PATH`). macOS / Linux are unchanged. Maintainer tooling of this repository only; consumers have nothing to do.
- **Vendored Claude Code: one .mcp.json entry for Windows, macOS and Linux (AC-372)** — the vendored `eversis-collections` entry in `.mcp.json` followed the OS of whoever ran the installer last: a run on Windows wrote `cmd /c … scripts\mcp-bash.cmd`, a run on macOS / Linux wrote `bash -c`. Teammates on the other OS lost the server without an error, and skills quietly fell back to local files. The entry now runs `docker compose -f vendor/agent-collections/docker-compose.yml run --rm -T eversis-collections` directly, with `CONSUMER_PROJECT_ROOT` set to `../..` in MCP `env`, so it is the same on every OS. Claude Code must start in the project root, because the `-f` path is relative. The installer no longer writes `scripts/mcp-bash.cmd`. Pi now uses the same entry too (see the Pi entry below).
- **Pi: one shell-free `.pi/mcp.json` entry for Windows, macOS and Linux (AC-373)** — the Pi `eversis-collections` entry ran `bash -c`. On Windows `bash` on the `PATH` is often the WSL relay, so the server never started and skills quietly fell back to local files. Vendored Pi now uses the same direct `docker compose -f vendor/agent-collections/docker-compose.yml run --rm -T eversis-collections` entry as vendored Claude Code, with `CONSUMER_PROJECT_ROOT` set to `../..`, identical on every OS. Local Pi runs `docker` with the absolute framework path and the absolute project root (each `$` in the root written as `$$`; on Windows both paths in `C:/...` form). The installer no longer writes `scripts/run-eversis-collections-mcp.sh`. Pi must start in the project root, because Pi reads `.pi/` only from the folder it starts in. Checked on Pi 1.5.0 and newer.

### Migration

- **Pi: re-run the upgrade once (AC-373)** — run `setup-agent-collections.sh --upgrade --sync` once with a framework version that has this fix (bump the submodule pin first), and commit `.pi/mcp.json` (vendored).
  - `scripts/run-eversis-collections-mcp.sh` is no longer used and can be deleted. The installer does not delete it for you.
  - **Local Pi:** `AGENT_COLLECTIONS_HOME` set at run time no longer changes the framework path. Re-run the installer after you move the framework. A local-mode `.pi/mcp.json` holds this machine's paths and should not be committed.
  - Start Pi in the project root. A Pi session started in a subfolder gets no project MCP server, skills or prompts.
- **Vendored Claude Code: re-run the upgrade once (AC-372)** — run `setup-agent-collections.sh --upgrade --sync` once, on any OS, and commit `.mcp.json`.
  - This replaces the earlier mixed-team local-entry advice and the "commit `scripts/mcp-bash.cmd`" step below.
  - Teammates who added a local-scope `eversis-collections` entry as that workaround remove it (`claude mcp remove --scope local eversis-collections`), because a local entry overrides the project entry.
  - `scripts/mcp-bash.cmd` is no longer used and can be deleted.
  - `scripts/run-eversis-collections-mcp.sh` is no longer used either, also with Pi — see the Pi migration entry above.
  - Sessions started in a subfolder need a local entry with an absolute `-f` path — see [Agent Collections MCP](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/reference/integrations/eversis-collections.md) for the command.
  - Every teammate who runs `--upgrade --sync` must use a framework version with this fix (bump the submodule pin first). An older installer writes the per-OS entry again.
- **Vendored Claude Code on Windows: new `.mcp.json` entry and `scripts/mcp-bash.cmd` (AC-299)** — run `setup-agent-collections.sh --upgrade --sync` and commit `.mcp.json` and `scripts/mcp-bash.cmd` (every vendored Claude Code install gets the file, also on macOS / Linux).
  - **Mixed Windows and macOS / Linux teams:** `.mcp.json` is committed, so the `eversis-collections` entry follows the OS of whoever ran the installer last. Teammates on the other platform add a local-scope entry (`claude mcp add --scope local eversis-collections …`), which takes precedence over the project entry — see [MCP setup](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/getting-started/mcp-setup.mdx) and [Agent Collections MCP](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/reference/integrations/eversis-collections.md) for the commands.
  - **Hand-made shim:** if you created your own `scripts/mcp-bash.cmd` as a workaround, the installer replaces it with its file of the same name; check `git diff scripts/mcp-bash.cmd` after the upgrade.
  - **Pi on Windows:** `.pi/mcp.json` was not changed by this entry; the Pi migration entry above replaces its `bash -c` entry.

## [0.5.0] — 2026-11-30

### Added

- **Pi plan review in a separate session (AC-185)** — the Pi tool `eversis_independent_review` gets a plan mode: with `mode: "plan"`, the ticket key and the spec folder it runs `/eversis-review-plan` in a separate, clean Pi session (no `edit` or `write` tool, the same `bash` guard), once per plan scope. The result starts with `Review context: separate Pi session (independent)` and ends with the usage line; the main session saves the report text as `<key>-<topic>.plan-review.md` and appends the dispositions. If it does not run, the result gives `/eversis-review-plan` fresh-session steps, and a plan review in the main session starts with `Review context: same session as planning (not independent)`. This replaces the 0.4.0 interim behaviour, where Pi ran plan review in the main session with that same-session label. The separate plan review session costs extra tokens: one more clean Pi session per plan scope. Code review mode is unchanged.

## [0.4.0] — 2026-11-30

### Migration

- **One plan review per plan scope, approval bound to the plan revision (AC-181, AC-182, AC-183, AC-184)** — after the upgrade, Full Flow planning works differently; nothing in your plans needs a manual edit.
  - **Old plans and reports:** a plan without a `Plan Revision` row counts as revision 1, and an old struck-through plan gate with a quote counts as approval of revision 1; that approval stays valid until the first material change, which adds the row with revision 2. An old `*.plan-review.md` without `Reviewed Plan Revision` counts as a review of revision 1. A run in the middle of the old review loop keeps its settled verdict.
  - **New gate message and no automatic re-review:** the plan gate now shows the current revision, the reviewed revision and verdict, where the review ran, each BLOCKER with its category and disposition, and "review covers revision N, current revision N+1" after a material fix. A fix after the review, or a change you ask for at the gate, no longer starts another review; ask for a new plan review explicitly when you want one. Approval is recorded as `revision <N>, <YYYY-MM-DD>` with your exact words.
  - **New Claude Code files:** `--upgrade --sync` writes `.claude/agents/eversis-plan-reviewer.md` and `.claude/hooks/eversis-plan-review-guard.cjs`. The writers replace a file of either name without checking for the GENERATED marker, so if you made your own file with one of these names, rename it first.
  - **The Architect starts the Plan Reviewer:** it starts one more subagent, which costs tokens and uses one level of subagent nesting. With `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=1` (nesting off), or in a Cursor-only install, you get the Engineering Manager fallback: the Engineering Manager starts the reviewer (in Cursor-only, it runs the plan review prompt, possibly in the same session) and says so at the gate.
  - **Write limit:** the Plan Reviewer may write only `*.plan-review.md`. On Claude Code a `hooks` block in its agent file runs the guard; Claude Code runs agent-file hooks only while that subagent is active and, for a project agent, only after you accept workspace trust. Exit 2 blocks the write; any other non-zero exit does not. The limit is not enforced for Bash writes, and in Cursor it is an instruction only (whether Cursor runs agent-file hooks is unverified). The write limit is not yet verified by hand.
  - **Running sessions:** a Claude Code session that is already open may need a session restart before it offers the new Plan Reviewer agent.
  - **Pi:** plan review runs once per plan scope in the main session and starts with `Review context: same session as planning (not independent)`. If the separate Pi plan review session ships in the same release, it costs extra tokens for that session.
- **Pi searches are filtered, and Pi's search tools turn on (AC-113)** — after the upgrade, start a **new** Pi session (`/new` or a new `pi`): `/reload` and resumed sessions keep their old tools. No settings file changes.
  - **Search tools:** in a new session where nobody chose tools, the extension turns on Pi's `grep`, `find` and `ls` tools, whose results are filtered exactly. They cost about 560 tokens per request. If you have your own `defaultTools` list (user or project level) or pass a tool option, nothing changes: add `"+grep", "+find", "+ls"` to the list yourself. Opt out with `{"defaultTools": ["-grep", "-find", "-ls"]}`.
  - **Searches in `bash`:** recursive `grep`, `rg` and `git grep` are never refused, but their results hide lines of excluded files (`[N lines hidden by .piignore]`) and lines that cannot be matched to an allowed file, with notices.
  - **Everyday forms lose output** in projects with excluded files: `npx eslint $(rg -l foo)` and `rg -l foo | xargs prettier --write`; `git status && grep -rn x .`, `npm test && grep -rn x .`, `sed -n 1,20p a.ts; grep -rn x .`, `echo "label"; grep -rn x .`; `grep -rhn`, `| sort | uniq -c`, `| awk '{print $2}'`, `--replace`, `-b --column`, UTF-16 files; `| sort -u | wc -l`; `rg x . | wc -l` where the search can reach an excluded file, and `git grep x | wc -l` (add `2>/dev/null` to keep the number); matches in files that the same call wrote or edited (`npm run format > log && grep …`, `mv a b && grep …`, `grep -rn x src && sed -i …`); `sudo apt install rg`; messages about excluded paths and usage errors of the search. In folders without excluded files too, other commands' lines and matches without a file name are hidden beside `git grep`, a wrapper such as `timeout`, a `shellCommandPrefix`, `rg` with `RIPGREP_CONFIG_PATH`, `POSIXLY_CORRECT`, a call that also writes files, or a search with `$DIR`, `| cut`, `| sed`, `| awk`. Run the commands one by one, or use the `grep` tool.
  - **Hidden failures:** a test, build or git command in the same call as a search loses its lines also when it fails, and the exit code is the last command's, so a failure can be invisible. A notice tells the agent not to report its result from this call, to run checks again on their own, and not to repeat a command that changes something before knowing whether it ran. The agent can still ignore it.
  - **Windows:** if you replaced `bash` with `powershell` as Pi's Windows guide shows, you get neither the filter nor the search tools until you use `["read", "powershell", "edit", "write", "grep", "find", "ls"]`; searches run through `powershell` stay unfiltered.
  - **Still not covered:** wildcard and variable reads (`cat .env*`), `find -exec`, `xargs`, `bash -c`, other search tools, `git show` / `git diff`, names and total counts of excluded files, and the rest listed in the Pi guide.

### Added

- **Pi filters project searches and turns its search tools on (AC-113)** — the file-exclusion extension now judges the result of every `bash` call that holds a recursive `grep` (also `ggrep`, and behind `busybox` or `eval`), `rg` or `git grep`: a line is shown only when it names an allowed file and its text stands in that file; other lines are hidden and counted (`[N lines hidden by .piignore]`), also the lines of other commands in the same call, with a notice. No search is refused, and a call without a search is untouched; only a call that just names a search tool (`rg --version`, `command -v rg`) or cannot be read but holds a search word is judged as well. In a new session where nobody chose tools, the extension turns on Pi's `grep`, `find` and `ls` tools. The Pi guide's canary check no longer puts the secret word in its prompts and now includes a shell search.

### Changed

- **Plan review model (AC-181, AC-182, AC-183, AC-184)** — every plan has a `Plan Revision` (starts at 1; the Architect raises it for a material change and writes the reason in the Changelog), and the person's approval is valid only for the revision they saw. The Plan Reviewer runs once per plan scope, started by the Architect after the plan passes the structure check; the Engineering Manager starts it only as a fallback, and the old loop of up to three review rounds is gone. A BLOCKER must name one of six categories (invalid architecture; security, privacy or authentication; unsupported irreversible or high-cost decision; integration, data, migration, rollout or rollback failure; unresolved execution-critical decision; contradiction with research or omitted requirement) with evidence, consequence and minimum correction; style, wording, template conformance and bookkeeping are at most warnings. The report names its `Reviewed Plan Revision`, is append-only, and the Architect appends a `Dispositions` table (fixed, accepted with evidence, or escalated). The Engineering Manager passes `review: start`, `review: none` or `review: dispositions <report path>` in every Architect delegation. Quick Flow and the readiness block are unchanged.

### Fixed

- **Pi no longer refuses a search that leaves out an excluded folder (AC-113)** — in a command such as `grep -rn x . --exclude-dir dist`, `--exclude package-lock.json` or `rg x -g dist`, the option value after a space was taken for a file to read, so the command was refused. These values are now skipped, the command runs, and its result goes through the search filter. A real file operand, as in `grep x .env --exclude-dir dist`, is still blocked.

## [0.3.0] — 2026-11-24

### Migration

- **Shared exclusion list grows for every agent (AC-113)** — after the upgrade, Cursor, Claude Code, OpenCode and Pi also exclude lockfiles (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, …), more build folders (`out/`, `target/`, `.turbo/`, `.cache/`), logs (`*.log`, `logs/`), video, audio, PDFs and archives, source maps and minified files, and more key files (`*.p12`, `*.pfx`, `id_rsa*`). Claude Code now denies reading them (for example `package-lock.json`) through `permissions.deny`. Images (`.png`, `.jpg`, …) stay readable, so UI verification screenshots are not affected.
  - **PDFs:** read them through the pdf-reader MCP (`--mcp-servers …,pdf-reader`). In Pi the block reason points there, and pdf-reader calls are checked against the list. In Claude Code and Cursor, pdf-reader is not restricted by path and can read any project file, `.env` included; enable it there only if that is acceptable.
  - **Keeping a class readable:** add its exact negation (for example `!*.pdf` or `!package-lock.json`) to your own lines, outside the framework block, in each installed agent's ignore file (`.cursorignore`, `.claudeignore`, `.opencodeignore`, `.piignore`), then re-run the installer. It works for every agent, Claude Code included, but only for the agents whose file holds the line. A narrower re-allow (a single folder) does not win against the framework block.
  - `.env.example` becomes readable for every agent except Claude Code, whose deny list has no exceptions.
  - Pi now applies area-profile excludes through `.piignore`.

### Added

- **Pi keeps files out of reach (AC-113)** — a Pi install writes `.piignore`, the fourth ignore file next to `.cursorignore`, `.claudeignore` and `.opencodeignore`, with the same shared section (a drift test keeps it identical) and your own lines kept on every run. The generated extension `.pi/extensions/eversis-file-exclusions.ts` enforces it: excluded paths are blocked in `read`, `edit`, `write` and explicit `grep` / `ls` paths and hidden from `grep` / `find` / `ls` results; PDF reads are redirected to the pdf-reader MCP, and pdf-reader calls (also from codemode) are checked against the list; the agent cannot edit `.piignore` or the framework extensions; common shell reads such as `cat .env` are blocked by a heuristic (`EVERSIS_FILE_EXCLUSIONS=warn` turns only that check into a notice). The independent review session loads the same extension. The Pi guide adds a canary check, troubleshooting and how to limit shell access (Pi has no approval mode).

### Changed

- **Shorter guided release preview (AC-237)** — the dry run of `npm run release:master` now shows every commit it copies plus one line with the count of skipped commits per reason (for example `68 work-only, 2 already on master`), and the list is not repeated after the confirm; `npm run release:master -- --verbose` shows the full list. Both release scripts also accept a bare `--`, `release:version --dry-run` says the site changelog "would be regenerated", "non breaking" (with a space) no longer counts as breaking, and a failed tag lookup in the copy-mode preview now ends "Nothing written."
- **Submodule update guide (AC-241)** — the installation guide now explains how to update a vendored submodule: pin a release tag or follow `master`, the detached HEAD, the `origin/master` name clash, and what teammates get. The wording on when `--upgrade --sync` moves the pin is corrected.

### Fixed

- **Pi deselect removes the file-exclusion extension (AC-113)** — re-running the installer without `pi` now also removes `.pi/extensions/eversis-file-exclusions.ts`, and the summary names it; `.piignore` stays, like the other ignore files.

## [0.2.0] — 2026-11-20

### Migration

- **Hand-ported Pi setups stop a first install too (AC-157)** — a run without `--agents` now stops with exit 1 before writing anything when `.pi/` holds a Pi setup the framework did not generate, not only `--upgrade` / `--sync`: a first install (also `--non-interactive`, and in an interactive terminal before the agent wizard), a `--sync` without a record and a plain re-run. No stop when the record on disk lists `pi` or records a Pi deselect. Without a loaded record the message names `--sync --non-interactive --agents <current>,pi` (migrate) and `--sync --non-interactive --agents <current>` (keep Pi out), with the `--mcp-servers`, `--profile`, `--vendor` and `--link-mode` you typed; with an invalid record on disk, without `--sync`. CI jobs that install such a project need one explicit `--agents`.
- **Skill `/` menu flag: the old spelling is no longer read (AC-175)** — rename `user-invokable` to `user-invocable` in your own `SKILL.md` files; a skill with only the old key now shows in the `/` menu. Read `userInvocable` from `eversis_skills_list`. `eversis_skills_validate` now fails on the old key with an error that names the rename, also without `--strict`.

### Added

- **Versioned releases (AC-236)** — `npm run release:version [-- X.Y.Z] [--dry-run] [--yes]` on `develop` moves `[Unreleased]` to a dated version heading, bumps `package.json` and commits `chore(release): X.Y.Z`; `npm run release:master` then offers an annotated `vX.Y.Z` tag on the copied commit and pushes it after a confirm, and reminds you when a release has unreleased entries but no version.

### Removed

- **Legacy `user-invokable` support in the MCP server (AC-175)** — the `eversis-collections` MCP server no longer reads the `user-invokable` frontmatter key, and `eversis_skills_list` no longer returns the `userInvokable` field.

## [0.1.0] — 2026-11-19

### Migration

- **MCP server image on Node 24 (AC-170)** — an `eversis-collections` image you already built still runs Node 20, because the installer skips the build when the image exists. First update the framework itself (`git pull` in the framework checkout, or update the submodule or vendored copy), then rebuild the image once: `setup-agent-collections.sh --upgrade --sync --build-mcp` (or `docker compose build eversis-collections` next to the framework's `docker-compose.yml`). A rebuild from an old framework copy builds Node 20 again. Docker must be running.
- **Skill `/` menu flag is spelled `user-invocable` (AC-172)** — rename `user-invokable` to `user-invocable` in your own `SKILL.md` files; Claude Code reads only `user-invocable`. The MCP server still accepts the old key for one release, and `eversis_skills_validate` warns about it (a `--strict` run fails). Read `userInvocable` from `eversis_skills_list`; `userInvokable` stays for one release with the same value. A skill without the key now reports `true` (was `false`).
- **Atlassian MCP v2 endpoint (AC-144)** — Atlassian removes `https://mcp.atlassian.com/v1/mcp` on 2027-03-01. Run `setup-agent-collections.sh --upgrade --sync`: it moves an `atlassian` entry whose URL is exactly the v1 URL to `https://mcp.atlassian.com/v2/mcp` in `.cursor/mcp.json`, `.mcp.json` and `.pi/mcp.json`, and keeps every other setting on that entry. A custom URL (for example a proxy) is not changed. The installer never edits `~/.cursor/mcp.json` — if you copied the entry there, change the URL by hand. Authorize the Atlassian connection again after the switch.
- **Hand-ported Pi setups stop the upgrade (AC-143)** — `setup-agent-collections.sh --upgrade` / `--sync` without `--agents` now exits 1, before writing anything, when `pi` is not selected and `.pi/` holds a Pi setup the framework did not generate. Re-run with `--agents <current>,pi` to migrate (hand-made files get a `.pre-agent-collections.bak` copy; `.pi/skills/eversis-*` entries that are not identical framework copies are copied to `.pi/pre-agent-collections-backup/skills/`) or `--agents <current>` to keep Pi out; CI jobs that upgrade such a project need one of these flags. Remove a legacy `scripts/gen-pi-adapter.mjs`, `scripts/pi-rule-map.yaml` and `sync:agents` scripts — the installer now reports them.
- **Pi minimum version 1.5.0 (AC-134)** — the Pi adapter now needs Pi 1.5.0 or later. Update Pi, then re-run `setup-agent-collections.sh --upgrade --sync`. Start ticket work in Pi with `/eversis-implement <ticket>`: a plain request no longer loads the research, plan and review gates.
- **Domain-context `/workspace` mount** — existing consumers whose `.cursor/mcp.json` / `.mcp.json` was generated before this fix may still mount the wrong tree. Re-run `setup-agent-collections.sh --upgrade --sync`. **Cursor:** that refresh writes `env.CONSUMER_PROJECT_ROOT` `${workspaceFolder}` (or add that env value by hand). **Vendored Claude Code** (copy/submodule): the same `--upgrade --sync` replaces the old docker entry with a `bash -c` locator and installs `scripts/run-eversis-collections-mcp.sh` — do not hand-set `${CLAUDE_PROJECT_DIR:-.}` as the portable fix. Until then Compose falls back to `${PWD}`, which is often the vendor tree when `-f` points at `vendor/agent-collections/docker-compose.yml`.

### Fixed

- **Creating a role rule now registers it with every host (AC-173)** — skill `eversis-creating-agents` and prompt `eversis-create-custom-agent` name rule files as the repo does (`.ai/rules/<area>/<role>.md`, no `eversis-` prefix — the adapters add it), add a step that registers the rule in the Cursor, Claude Code and Pi `rule-map.yaml` files with the activation per host and runs `npm run sync:adapters` and `sync:adapters:check`, and check that the rule appears in every host output (the sync check does not report an unregistered rule). The rule template `agent.template.md` no longer starts with a subagent-style frontmatter block, and the docs page "Creating role rules" says the activation lives in the maps. The Pi row states the 1024-character `description` limit.
- **Pi notes in the scaffolded `AGENTS.md` (AC-169)** — `templates/AGENTS.template.md` now has an optional "Channel notes (Pi)" section with the same facts as the root `AGENTS.md` (small always-on core, `.pi/prompts/`, project trust and `/reload`, keep the root `AGENTS.md`, context compaction), marked as removable when Pi is not selected; `docs/architecture/agents-md-standard.md` lists the Pi appendix next to the Cursor one, and the installer test checks the section after `--agents=pi`.
- **All docs site diagrams use Pele (AC-176)** — the team guide, Domain Context, add-a-fact and blog diagrams are now drawn with Pele and follow the light and dark themes, with a text description for screen readers. The Claude Code, Cursor and Pi pages show the delivery cycle as a diagram with a plan review step before you approve the plan, and a "Tools at each stage" table. The Plan Reviewer page says the plan arrives "ready for plan review", and the Fine-handoff diagram description says there is no As-Is Pack comment without a `confluence_url`. Diagrams render at their natural size: narrow diagrams are no longer stretched, and wide ones shrink only to the width of the text column. The team guide diagrams now run top to bottom.
- **Docs site workflow pages show review inside the Implement run (AC-171)** — Standard, Frontend and E2E flow pages, the Workflow Overview, agent reference pages, the SDLC diagram and the home page show code review in the same Implement run before Fine, two approvals before code (research, plan), and standalone `/eversis-review` as optional (`pause before review` / `review later`). The SDLC diagram and the Fine-handoff diagram are now drawn with Pele and follow the light and dark themes.
- **Installer messages (AC-166)** — the commands in the missing / invalid `install-selection.json` messages and in the "Recovery:" hint after a failed step now work when pasted in the project root of a vendored project (`bash vendor/agent-collections/scripts/setup-agent-collections.sh …`, by the same rule as the hand-ported Pi stop message), and keep a `--vendor` / `--link-mode` you typed. After an upgrade or a sync that reused the record, the "Recovery:" command is `--upgrade --sync --non-interactive` with only the selection flags you typed, so the re-run keeps the recorded selection and existing MCP entries (after a failed Pi stage it adds `--agents` with `pi`, so Pi is retried); after a fresh install it shows this run's agents, MCP servers and profile, or named placeholders such as `<profile>` with a line to fill them in, instead of `${agents}`. The "Deselection:" summary names `.agent-collections/pi-skills-mirror.json` among the files removed when Pi is omitted. The start-of-run legacy Pi warning says "Legacy Pi generator found" only when a generator file or `package.json` script exists; legacy-marked `.pi/` files get their own "Legacy-marked Pi files found" header that says what the run does with them.
- **One spelling for the skill `/` menu flag (AC-172)** — the 4 `eversis-creating-*` skills now use `user-invocable: false`, so Claude Code hides them from `/` as the 0.0.1 entry stated (the `/eversis-create-custom-*` commands stay). The MCP server reads `user-invocable`; `eversis_skills_list` returns `userInvocable` (a missing key gives `true`, was `false`); `eversis_skills_validate` warns about `user-invokable`; `eversis-creating-skills` documents the key.
- **Broken links and paths in generated rules, commands and prompts (AC-168)** — rule text copied into `CLAUDE.md`, `.cursor/rules/*.mdc` and the Pi `eversis-rule-*` skills now links to the other rules where they are emitted (before, links such as `./spec-driven-development.md` pointed at files that do not exist next to the copy). Command files, prompts and skills point at the current docs site paths (`website/docs/reference/…`), the BA docs prompts no longer name a role rule and a spec that do not ship, and the project stack template names `AGENTS.md` (repository root) instead of a link that broke outside `.cursor/rules/`. Re-run `setup-agent-collections.sh --upgrade --sync` to refresh generated files.
- **Root and architecture docs match the installer (AC-168)** — `README.md`, `AGENTS.md` and `docs/architecture/` now list Pi wherever they list adapters, say that the Pi skills mirror is always copied and that the installer mirrors `.cursor/skills`, list `.pi/extensions/eversis-review.ts`, `.claude/agents/` and `.claude/hooks/` among the outputs, describe the ignore-file merge, area profiles and `AGENTS.md` bootstrap as shipped, name `.claude/CLAUDE.md` for Claude Code project notes, and list the installer flags `--target`, `--vendor`, `--project-name`, `--gitignore-agent-artifacts`, `--force` and `--doctor`. Comments in `.gitignore` and the ignore files describe the `develop` / `master` release split; no ignore pattern changed.
- **Docs site statements that no longer matched the framework (AC-168)** — the site says it is hosted at agent-collections.vercel.app; the `eversis-collections` MCP page lists 18 tools (with `validate_docx`), `sync-adapters` as the only repo script and `.ai/skills` as the skills source, for Cursor, Claude Code and Pi; Pi review is shown as running automatically in a separate Pi session; human approval is limited to research, plan and posting the QA comment; the agents overview counts thirteen roles and lists all seven shipped rules and the Claude subagents; pages no longer say "both adapters", "framework for Cursor" or "MVP". The skills sidebar is sorted alphabetically again (the sort matched an old page id).
- **Prompts, skills and READMEs that named things that do not exist (AC-168)** — removed references to a `eversis-generating-test-data` skill, a `validate-cursor-markdown-links.mjs` script, `eversis-ui-reviewer` and `eversis-e2e-engineer` (now the `eversis-review-ui` and `eversis-implement-e2e` prompts). The `agent-core` rule reads domain context through `docs/context/<project>/INDEX.md` as its own router says, and the Engineering Manager rule no longer names a "plan validation" human gate. `.ai/README.md`, the Cursor and Claude adapter READMEs, the MCP README (all 18 tools, `CONSUMER_PROJECT_ROOT`) and `scripts/README.md` match the code. Re-run `setup-agent-collections.sh --upgrade --sync` to refresh the generated rules.

- **Pi skills backup skips the installer's own copies (AC-159)** — after each successful Pi stage the installer writes `.agent-collections/pi-skills-mirror.json` (not git-ignored) with a SHA-256 content hash for each `.pi/skills/eversis-*` entry it copied. A later upgrade, sync or Pi deselect replaces or removes an entry that still matches its recorded hash with no backup and no warning, so an outdated framework copy no longer fills `.pi/pre-agent-collections-backup/skills/`; any other entry that is not an identical framework copy is still backed up. Without a valid manifest one upgrade behaves as before and then writes it; a Pi deselect removes it. The hand-ported Pi stop message now prints an installer path you can paste in the project root (project-relative when vendored, `"$AGENT_COLLECTIONS_HOME/…"` when it names the running framework, else the quoted absolute path) and lists the `.pi/skills/eversis-*` entries first, one line per skill. The summary recounts legacy-marked `.pi/` files after the Pi stage: it shows the current count of files that still carry the marker, or says they were migrated and where the old copies stay.
- **Installer upgrade of legacy Pi ports, worktrees and the Pi skills mirror (AC-143)** — an upgrade no longer half-prunes a hand-ported `.pi/` (it stops and names both commands, see Migration); after an explicit Pi deselect the log lists the hand-made `.pi/prompts/eversis-*.md` and legacy-marked files left in place. A `.pi/skills/eversis-*` folder or file that is not an identical framework copy (no matching framework skill, or different content — an outdated framework copy included) is now copied to `.pi/pre-agent-collections-backup/skills/<name>` (timestamped when a different backup exists) before a Pi deselect or the Pi mirror removes or replaces it, with a warning naming the reason; before, it was deleted without a copy. Every run warns about a legacy Pi generator (`scripts/gen-pi-adapter.mjs`, `scripts/pi-rule-map.yaml`, `package.json` scripts named `sync:agents*` or calling those files, `.pi/` files marked `GENERATED by scripts/gen-pi-adapter.mjs`), and the summary repeats it. An install into a linked git worktree now names `docs/context/<project>/` after the main project instead of the worktree folder; the recorded `ssot.projectContextPath` is reused on upgrade; the new `--project-name NAME` flag (and the now documented `SSOT_PROJECT_SLUG` variable) sets the name explicitly (kebab-cased), and either one replaces the recorded path. A `proj/.bare` repository with worktrees uses `proj` as the name. The `.pi/skills/eversis-*` mirror is now always copied, whatever `--link-mode` says, so a tool writing into `.pi/skills/` can no longer change `vendor/agent-collections/` or the shared framework checkout; `.claude/skills/` and `.cursor/skills/` are unchanged.
- **Portable rules without framework-repo facts (AC-145)** — `spec-driven-development` no longer claims `docs/specs/*/` is gitignored in this repository (section renamed to *Committing spec folders*), and the Delivery Standard block, Engineering Manager, Fine handoff and Code reviewer rules plus the generated `CLAUDE.md` header drop internal ticket ids (TASK-515/520/528–530). Re-run `setup-agent-collections.sh --upgrade --sync` to refresh generated files.
- **Pi load check hardening (AC-139)** — the pinned CI job now also runs when `.ai/rules/**` or `adapters/sync.mjs` changes, since both feed the generated `.pi/` tree. When Pi exits, `npm run pi:load-check` kills Pi's whole process group, so no background process is left and the run no longer waits for the timeout when one keeps Pi's output open; a process that leaves Pi's group (e.g. `setsid`) and holds that output now ends the run at the timeout's kill step (about timeout + 3 s, reported as timed out) instead of when that process exits. A failed `get_commands` response split across two output chunks now ends the wait at once and fails with "Pi sent no successful get_commands response". Lines of Pi's "MCP servers need attention" notice that are neither `config:` nor `<server>: failed:` show as `info: MCP notice: …` instead of being dropped. New stub-Pi tests (`/bin/sh`, no real Pi) cover a normal exit with a background process, the split failed response, a Pi that hangs and ignores SIGTERM, and a `setsid` process that holds Pi's output (skipped without `perl`). The installation page now says the check runs weekly against the latest Pi release.
- **Ticket spec folder name** — instructions that create a ticket's research, plan, or plan review now use `docs/specs/<key>-<topic>/`, with file names that repeat the folder name (`<key>-<topic>.research.md`, `<key>-<topic>.plan.md`, `<key>-<topic>.plan-review.md`). Lookup still keeps an existing key-only `docs/specs/<key>/` folder. A new install's specs README teaches the `ac-2-context-management` example.
- **Docs site metadata origin** — production canonical, Open Graph, Twitter image, hreflang, and sitemap URLs now use `https://agent-collections.vercel.app` instead of `http://localhost:3000`.
- **Docx tools relative paths** — relative `docx_path` / `output_md_path` / `backup_dir` resolve against the consumer workspace (`/workspace`) via `resolveWorkspaceRoot` (requires `.agent-collections/install-selection.json`; host MCP `env.CONSUMER_PROJECT_ROOT` same as domain-context). Host absolute paths (`/Users/...`) stay unsupported.
- **Checkpoint no longer ends Implement** — a completed, tested plan task that is not the last one still writes a `CHECKPOINT:` row in the plan changelog, then a `RESUMED:` row in the same turn. The session continues through the remaining tasks, Review, and Fine unless the person asks to stop. The public domain-context Implement diagram matches that contract.
- **Domain-context tools used the vendor tree as `/workspace`** — Cursor `docker compose -f vendor/agent-collections/docker-compose.yml` often has `PWD` = the compose-file directory, so `eversis_context_list` failed with `install-selection.json not found under /workspace`. Host MCP `env.CONSUMER_PROJECT_ROOT` (written by `mcp-merge.mjs`), Compose bind `${CONSUMER_PROJECT_ROOT:-${PWD}}:/workspace`, and `resolveWorkspaceRoot` (use `/workspace` only when `install-selection.json` is there) fix the mount. INDEX first-column markdown links (`[name](./name/index.md)`) are stripped so `eversis_context_get` no longer treats `/` as path traversal. See Migration above.
- **Cursor MCP User vs project doubling** — the installer already writes catalog servers into the workspace `.cursor/mcp.json`. Cursor also loads `~/.cursor/mcp.json` (Settings badge **User**), so the same ids in both files appeared twice. Setup now **warns** on that overlap (ids only; it never edits the User file). README and the MCP setup playbook no longer recommend merging `templates/mcp.json` into User config; workspace catalog is the default, User MCP is for personal servers.
- **AWS API MCP crash on MCP Python SDK 2.x** — `uvx awslabs.aws-api-mcp-server@latest` resolved `mcp>=1.23.0` to SDK 2, which renamed `McpError` to `MCPError`. That package (`1.5.4`) still imports `McpError`, so the process exits before initialize. Installer template `templates/mcp.json` now passes `--with mcp<2` for `awslabs.aws-api-mcp-server` only. Drop the pin when that package supports SDK 2.
- **AWS Documentation MCP `mcp<2` pin is unsatisfiable** — `awslabs.aws-documentation-mcp-server==1.2.0` depends on `mcp[cli]>=2.0.0,<3.0.0`. A blanket `--with mcp<2` made uvx fail with "No solution found". That server is unpinned again; keep the pin on the API server only.
- **Upgrade/sync SSOT URL wipe** — `--upgrade --sync` without `--ssot-source` no longer writes `null` over `ssot.externalSsotRepo` in `.agent-collections/install-selection.json` (same preserve for `ssot.confluenceSpaceKey` when `--confluence-space-key` is omitted). Pass `--ssot-source ""` or `--ssot-source=` to clear the recorded URL.
- **Vendor install home marker** — `--upgrade --sync` / install no longer writes `.agent-collections/framework-home.txt` (an absolute machine path) when `vendorMode` is `submodule` or `copy`. Leftover files from older installers are deleted. Local mode still writes the gitignored pointer.
- **Installer submodule skew (`--framework-prefix`)** — `--upgrade --sync` no longer passes new `adapters/sync.mjs` flags into an older vendor pin (`unknown argument: --framework-prefix`). A clean submodule is aligned to the launching installer SHA; a dirty pin or missing SHA fails with recovery git commands (never `checkout --force`)
- **Vercel docs deploy** — `vercel.json` install/build paths are relative to the dashboard Root Directory `website` (no nested `cd website`); matches prior agent-collections.vercel.app config
- **`docs/specs/` gitignore scope** — `.gitignore` only excluded `docs/specs/task-*/`, so local research/plan folders from non-TASK work (ad-hoc analysis, framework self-improvement) were not ignored and could be committed by mistake. Broadened to `docs/specs/*/` (all subfolders local-only, regardless of ticket prefix); untracked three already-committed leaked folders (`cursor-collection-migration/`, `pilot-feedback-framework-deltas/`, `website-changelog-sync/`) going forward — kept on disk, not purged from history. Since then the rule is gone: spec folders are tracked on `develop` and release-excluded on `master` (`.release-exclude`)
- **`docs/context/` gitignore scope** — this repo committed `docs/context/agent-collections/` (TASK-515 delivery-index traceability) and `docs/context/eog/` (TASK-542 pilot evidence) as reference material instead of applying its own `--gitignore-agent-artifacts` pattern to itself. Broadened `.gitignore` to `docs/context/*/` (same pattern already applied to `docs/specs/*/`); untracked both folders going forward — kept on disk, not purged from history. Reworded the 2 live references that cited `docs/context/eog/` as a browsable repo path (`isolation-strategy.md`, migration guide). Since then the rule is gone: context folders are tracked on `develop` and release-excluded on `master` (`.release-exclude`)
- **Docs-triad README scaffolding** — the installer only wrote a `README.md` for `docs/specs/`; `docs/context/` and `docs/plans/` were scaffolded as empty directories, contradicting the framework's own documented install contract. `scaffold_project()` now writes all three, and re-running the installer (`--upgrade`/`--sync`) backfills any README missing from a previously-scaffolded project without overwriting an existing (project-owned) one. This repo's own `docs/context/README.md` was added directly (the installer refuses to run against its own source checkout)
- **`eversis-code-reviewing` discovery** — the skill's `description` had no explicit trigger/exclusion clause, so keyword-based skill routing (e.g. a plain "review this" request) could match a host's generic, non-framework code-review tooling instead, skipping the spec/plan-driven Review stage (research/plan check, STRICT FORBIDDEN constraints, project test suite). Reworded the description to name the Implement/Review-session trigger explicitly and add a host-neutral "Do NOT use" clause (ad-hoc diff review / auto-fix / inline PR comments) so it stays accurate across Claude Code, Cursor, and OpenCode instead of hardcoding one host's tool name
- **`eversis-creating-skills` / `eversis-create-custom-*` host-exclusivity claims** — `eversis-creating-skills/SKILL.md`'s `description` and consumption paragraph, and `eversis-create-custom-skill.md`'s body, asserted Cursor+MCP as the _only_ way skills are listed/read/consumed — false for Claude Code, which discovers `.ai/skills/eversis-*` natively via symlinked `.claude/skills/` with no MCP involved (same bug class as the `eversis-code-reviewing` fix above). `eversis-create-custom-instructions.md` additionally claimed "this repository is Cursor-only", contradicted by this repo's own `AGENTS.md` and Claude Code adapter. Reworded all four to name the current host's native mechanism or the `eversis-collections` MCP, depending on the adapter, without hardcoding a single host as exclusive. Also dropped the dead pre-rebrand `<!-- Cursor Collections -->` footer comment from all 4 `eversis-create-custom-*` prompts (no functional role, legacy framework name); the `prompt_role: "Cursor customization orchestrator"` frontmatter and its role link were left untouched — verified as a genuinely Cursor-specific workflow pattern, not a host-neutrality bug
- **Gate-closing rule allowed an agent to act past its own declared approval gate** — an agent could declare `Next gate: awaiting approval` and then continue straight into implementation in the _same response_, treating the message that triggered writing the artifact (e.g. "write the plan") as if it had also authorized acting on it — no new user reply was ever required. Generalized the existing "state the proposal and stop" rule (previously scoped only to Quick-Flow reclassification) into a hard requirement for _every_ declared gate in `eversis-orchestrating-implementation/SKILL.md` and `engineering-manager.md`: once a gate is declared, the turn ends there, unconditionally, regardless of what triggered it. Added a fail-closed re-ask scoped specifically to _plausible-but-uncertain_ approval attempts (not every non-approval reply) — a message that's clearly a question, an edit request, or ordinary clarification is handled directly, not treated as needing an approval check. Formalized the informal `## Human gates` checklist pattern (already used ad hoc in 3 of this repo's own plans) into both `plan.example.md` and `research.example.md`, requiring the literal closing phrase to be quoted as persisted evidence, not a paraphrased inference
- **Code-review→Fine loop had no rigorous PASS definition, no mandatory re-check after a fix, no iteration cap, and no independence from the implementing context** — codified PASS as a checkable predicate (zero open BLOCKER findings + every visible DoD/AC checkbox verified checked) in both `eversis-orchestrating-implementation/SKILL.md` and `eversis-code-reviewing/SKILL.md`; replaced discretionary "re-run review when needed" with a mandatory full re-review (every DoD/AC item, not just the fixed one) after any fix; added a 3-pass iteration cap with escalation to the human, mirroring the existing plan-review loop's cap; required Code Review to run as a genuinely separate delegated context from the implementer, mirroring the existing UI-Reviewer isolation pattern ("self-review is not verification")
- **`(Cursor-only)` / Cursor-exclusive host labels on two host-neutral orchestration steps** (same bug class as the `eversis-code-reviewing` and `eversis-creating-skills` fixes above) — `eversis-orchestrating-implementation/SKILL.md` labeled its Step 5 ("Declare Fine and produce QA comment draft") `(Cursor-only)` in 3 places, and `eversis-technical-context-discovering/SKILL.md` labeled its Step 1 (project-instruction discovery) as Cursor-specific in 3 places; both steps already behaved host-neutrally (Step 1 reads the host-neutral `AGENTS.md` first) and both labels contradicted other framework files describing the same steps with no host scoping. Removed the label from all 6 lines, plus 1 more in the published Docusaurus mirror `website/docs/reference/skills/technical-context-discovery.md` (found via a broader sweep run for this fix, not caught by the original narrow report) — 7 lines across 3 files total, no behavior change

### Added

- **Docs site build fails on a raw Mermaid block (AC-179)** — `npm run website:build` (and any `npm run build` in `website/`) now runs `npm run website:diagrams:check` after the generated pages are written. It exits 1, naming each `file:line`, when a `.md`/`.mdx` file under `website/docs`, `website/blog` or `website/src` has a ```` ```mermaid ```` code fence, and shows how to draw the diagram with the `PeleDiagram` component. Before, such a block rendered as plain code and the build passed. `website/README.md` states the rule.
- **Sync check reports an unregistered rule (AC-178)** — `npm run sync:adapters:check` now fails, naming the file, when a rule file under `.ai/rules/` (other than `README.md`) is in no adapter rule map. Before, such a rule was silently left out of Cursor, Claude Code and Pi while the check passed. Rule files that no host emits on purpose (the four "seed" excerpts of skills) are listed with a reason in the new `adapters/rules-not-emitted.yaml`. The `eversis-creating-agents` skill, the `eversis-create-custom-agent` prompt and the adapter docs describe the check.
- **Pi coding agent support (AC-14)** — Pi is a third full, opt-in agent adapter generated from `.ai/`. Choose it with `--agents=pi` (alone or with `cursor` / `claude`), the `pi — Pi coding agent (pi.dev)` checkbox, or menu options `6) Pi only` / `7) Cursor + Claude + Pi`. The install writes `.pi/APPEND_SYSTEM.md` (always-on rules, plus `.cursor/rules/eversis-project-stack.mdc` once it differs from the template), `/eversis-*` prompt templates in `.pi/prompts/`, the framework skills mirror and `eversis-rule-*` role-rule skills in `.pi/skills/`, `eversis-collections` in `.pi/mcp.json` (a `bash -c` locator; check with `pi mcp list`), and a once-seeded `.pi/settings.json`. A Pi-only extension (`.pi/extensions/eversis-context-budget.ts`) compacts the session once when context use crosses `EVERSIS_CONTEXT_BUDGET_PERCENT` (default 50) and resumes the interrupted task only when the agent was mid-task; Cursor and Claude Code keep "window fill is not a trigger". Pi runs as an isolated install stage: a Pi failure keeps the other agents' output, leaves `pi` out of `install-selection.json`, prints `agent-collections setup completed with failures (pi)` and exits 1; a missing `pi` CLI is a warning only. Deselecting Pi removes only framework-generated `.pi/` files (`.pi/settings.json` and `.pi/mcp.json` stay). Pi loads `.pi/` only after project trust; run `/reload` after a re-sync. `node adapters/sync.mjs` defaults stay `cursor,claude` (add `--agents …,pi`). Not included yet: Pi ignore files (AC-113), subscription sign-in (AC-111), token-economy rules (AC-112), isolated workspace (AC-114). See `adapters/pi/README.md`.
- **Pi review context (AC-135)** — Pi has no sub-agents, so a review inside `/eversis-implement` runs in the same session that wrote the code. In Pi, every review result now starts with `Review context: same session as implementation (not independent)` or `Review context: fresh session (independent)`, the QA comment draft repeats it, and `/eversis-review <key>` in a new Pi session finds the task's `docs/specs/` folder from the key. The Pi adapter README and the installation page explain how to get an independent review today. Cursor and Claude Code are unchanged.
- **Independent code review in Pi (AC-136)** — a new Pi-only extension, `.pi/extensions/eversis-review.ts`, adds the `eversis_independent_review` tool. At the review step of `/eversis-implement`, and again after every blocker fix, the agent calls it, and the tool runs `/eversis-review` in a separate Pi session that has not seen the implementing conversation: it gets only the review prompt, the spec folder and the repository, has no `edit` / `write` tools, and has writing shell commands blocked by a short pattern list (edit-restricted, not read-only: it can still run tests). The result starts with `Review context: separate Pi session (independent)`, and the agent goes on to Fine only on PASS. Token cost: about one extra review run per review, repeated after each blocker fix; the result ends with a `Review usage:` line. When the separate session cannot run, the tool says `Independent review did not run` with the reason and gives the fresh-session steps; a model supplied only by a Pi extension (`pi.registerProvider`) is one such case. The extension imports Pi's own SDK at runtime and adds no npm dependency. Cursor and Claude Code are unchanged. See `adapters/pi/README.md` (Review in Pi).
- **Pi load check (AC-138)** — `npm run pi:load-check` (`scripts/pi-load-check.mjs`) installs the framework for Pi into a temp project, starts Pi in RPC mode with an isolated `HOME` and no provider keys, and fails when Pi drops a generated prompt or skill (named in the output), an extension does not load, or `.pi/mcp.json` has config errors. It also fails if the real `~/.pi/agent` changed. GitLab CI runs it (stage `verify`) on the pinned Pi (`PI_VERSION_PINNED`, 1.5.0) for merge requests and `develop` pushes that touch Pi-related paths, and on the latest Pi release in a weekly schedule on `develop` or a manual web pipeline. Tested range: Pi 1.4.0–1.5.0. See `adapters/pi/README.md` (Load check) and `scripts/README.md` (Pi load check in CI).
- **Installation seed step** — the getting-started installation page tells a consumer with a Confluence As-Is Pack or a `docs/specs/` history to run `eversis-import-confluence-knowledge` after MCP setup. `--confluence-space-key` still only records the key; the installer does not call Confluence.
- Fine can draft an inline As-Is Pack comment when a promotion candidate has `confluence_url`.
- **Add a domain fact without closing a ticket** — `eversis-add-domain-knowledge` (`user-invocable: true`) drafts one durable project-knowledge fact and writes `docs/context/<project>/` locally only after the person approves that draft. The person commits. Close-out promotion stays `user-invocable: false`.
- **Docs changelog sync** — Root `CHANGELOG.md` is the single editable SSOT (SemVer + prior history); `website/src/pages/changelog.md` is generated via `scripts/sync-changelog.mjs` (`prestart`/`prebuild`); `--check` drift gate; `vercel.json` for docs deploy
- **TASK-515 close-out** — Q6 hygiene: retarget `.ai/` deep-links from `cursor-collections` to Agent Collections paths; `docs/context/agent-collections/delivery-index.md` traceability (CQ2 waiver); installer Claude deselect prune for generated `CLAUDE.md` / `.claudeignore`; area profiles drop generic `charts/**` exclude (consumer overlay for true infra); targeted website SSOT wording (`.ai/prompts`, slash commands)
- **Installer UX (TASK-515 umbrella)** — Interactive agents checkbox + domain-profile select (`agents-prompt.mjs`, `profile-prompt.mjs`); shared inquirer deps helper
- **TASK-598** — Cursor adapter emits thin slash commands under `.cursor/commands/eversis-*.md` from `.ai/prompts/{public,internal}/` (HYBRID: SSOT pointer + optional Executable section); deny list `adapters/cursor/command-deny.yaml`; included in `sync:adapters:check`
- **TASK-598 follow-up** — Slash command files put `prompt_description` as the first paragraph for Cursor `/` menu summary; GENERATED marker moved to end of file
- **Wave D — docs + validation (TASK-515 / 541, 539, 540, 542)**
  - Getting-started guides under `website/docs/getting-started/` (CC-analog stems) + migration from Cursor Collections
  - Framework reference `documentation/agent-collection.md` and WF/WNF `docs/architecture/requirements-traceability.md`
  - Docusaurus site under `website/` (rebrand Agent Collections; Vercel at agent-collections.vercel.app; changelog generated from root SSOT)
  - EOG pilot context / WNF-03 measurement notes under `docs/context/eog/`
- **Wave C — self-contained distribution (TASK-515 / 533–538, 530, 532; 521 verify)**
  - Bootstrap without sibling `cursor-collections` symlinks (skills/prompts/commands + BA Docs rule links removed; Q1: no full `.cursor` skills mirror)
  - MCP package `mcp/eversis-collections-mcp/` resolving `.ai/skills` via `AGENT_COLLECTIONS_HOME` (Q2; no `CURSOR_COLLECTIONS_HOME` in default template)
  - Installer `scripts/setup-agent-collections.sh` (local / submodule / copy) with selection `.agent-collections/install-selection.json` (Q3)
  - Domain profiles `adapters/profiles/{frontend,backend,fullstack}.yaml` (Q4) + area profiles `area-*-scope.yaml` / `area-fullstack.yaml` (TASK-530)
  - Wizard axes `--agents` / `--mcp-servers` / `--profile` + `--non-interactive`; upgrade `--upgrade` with fail-safe (TASK-537 / S-01…S-04)
  - Reference `AGENTS.md` filled (TASK-532); install selection schema doc
  - Root scripts: `mcp:build`, `mcp:test`, `installer:smoke`

### Changed

- **MCP server image runs Node 24 (AC-170)** — both stages of `mcp/eversis-collections-mcp/Dockerfile` now use `node:24-slim`, a supported Node LTS release (was `node:20-slim`, past end of life). The server package requires Node 22 or later; the image now meets it, with support until April 2028.
- **Upgrade remembers an explicit Pi deselect (AC-156)** — an explicit `--agents` without `pi` now records `"deselectedAgents": ["pi"]` in `.agent-collections/install-selection.json` when Pi was in the record or `.pi/` held Pi content. A later `setup-agent-collections.sh --upgrade --sync` without `--agents` then no longer stops on a kept hand-ported `.pi/` and no longer removes or backs up its `.pi/skills/eversis-*` entries again; it removes only marker-bearing generated Pi files and logs that the rest of `.pi/` stays. One explicit `--agents <current>` is now enough for CI jobs that keep a hand-ported `.pi/` (before, every run needed the flag). `--agents <current>,pi` still migrates and clears the field; a failed Pi stage never records it, and projects with no recorded deselect keep the stop.
- **Plan review runs before you approve the plan (AC-171)** — in Full Flow the Engineering Manager runs the Plan Reviewer before the plan gate, so you approve the plan and the plan-review summary in one step. Code starts right after that approval in the same run. The separate confirmation before execution now appears only as a recovery step, when your approval is missing or the plan changed after you approved it. Plan review stops the run only on blockers; warnings and assumptions are listed in the summary. Changes you ask for at the gate go back through plan review, and you see what changed and approve again.
- **Release to master copies core commits (AC-153)** — `scripts/release-to-master.sh` now copies each core commit of `develop` to `master` as its own commit, in `develop` order, with the original author and date and a `(cherry picked from commit <sha>)` line. Work-only and empty commits are skipped; a commit that is already on `master` is not copied again. The script stops and writes nothing on a commit that mixes core and work-only paths, a merge commit, a copy conflict, a commit made only on `master`, or when the result differs from `develop` without the work-only paths. The old single snapshot commit is now the repair mode `--snapshot`; `--allow-diverged` works only with it. `npm run release:master` passes `--snapshot` through, and the `master` CI check no longer adds a note for copied commits. Copy mode needs git 2.40 or later.
- **Atlassian MCP uses the v2 endpoint (AC-144)** — the MCP template and the docs now give `https://mcp.atlassian.com/v2/mcp`, and `--upgrade` / `--sync` moves an existing `atlassian` entry that still has exactly the old v1 URL to v2 (other settings kept; a one-line notice asks you to authorize the connection again).
- **Pi loads the process rules on demand (AC-134)** — `.pi/APPEND_SYSTEM.md` is now a small always-on core, and six of the seven rules are role skills; `eversis-fine-handoff` stays a framework skill. A new extension, `.pi/extensions/eversis-process-rules.ts`, adds them after an `eversis-*` command or while a plan Pi edited still has an open checkbox, and otherwise hides `eversis-*` skills from the listing. On a full install the system prompt drops from 42,902 to 4,556 characters in a session without a command, and rises to 57,908 on a command. New role skills: `eversis-rule-agent-core`, `eversis-rule-testing-and-terminal`, `eversis-rule-accessibility`. In Pi, `eversis-add-domain-knowledge` runs as `/skill:eversis-add-domain-knowledge`. Cursor and Claude Code do not change. CI now runs the Pi adapter unit tests and a stub-model integration test on the pinned and latest Pi.
- **AC-62 — `eversis-review-codebase` report path** — Code quality reports now write to `docs/reports/code-quality-report.md` instead of the repository root. Root placement (maximum visibility) is superseded by alignment with other `docs/` agent deliverables. Existing root `code-quality-report.md` was moved; see `docs/reports/README.md`.
- **Domain Context “Tools and skills”** — The published page now teaches the read → Fine promote (project layer) → optional later GitLab publish (global) loop, with a scan table and three skill cards. Workflow Overview no longer says the Fine draft writes straight to `domain-context`.
- **`eversis-collections` MCP server now runs via Docker Compose (breaking)** — the framework-generated `.cursor/mcp.json` / `.mcp.json` entry, `templates/mcp.json`, and `setup-agent-collections.sh --build-mcp` all now emit/build a `docker compose -f <path>/docker-compose.yml run --rm -T eversis-collections` invocation instead of a bare `node dist/index.js` process. A multi-stage `Dockerfile` (`mcp/eversis-collections-mcp/Dockerfile`) and a root `docker-compose.yml` (bind-mounts its own directory to `/repo`, hardcodes `AGENT_COLLECTIONS_HOME=/repo` inside the container) replace the local Node build/run flow as the sole documented and installer-generated path. `npm run build`/`npm run mcp:test` are unchanged as the in-image build step and contributor dev-loop commands — Node.js ≥ 22 remains required only for developing the package, not for running it.

  **Migration:** Install Docker Engine + Compose v2. Re-run `setup-agent-collections.sh` with `--build-mcp` and the same `--mcp-servers` selection you used before (including `eversis-collections`) to both build the image and overwrite your `.mcp.json` / `.cursor/mcp.json` entry with the new Docker Compose shape. If you hand-maintain your MCP config outside the installer, replace the `eversis-collections` entry's `"command": "node", "args": [".../dist/index.js"]` yourself with the Docker Compose shape shown in [MCP Setup](https://agent-collections.vercel.app/docs/getting-started/mcp-setup) — it will not update on its own. Any locally-built `mcp/eversis-collections-mcp/dist/` from the old flow may be safely removed — it is no longer read by the generated MCP entry.

- **TASK-515 Continuity** — Implement sessions auto-run `eversis-review` then Fine + QA draft in-session (no wait for human `/eversis-review`); opt-out: `pause before review` / `review later`; SDD gate table + agent-core / orchestration skill / Channel notes aligned
- **Installer Next steps** — agent-aware (Cursor stack `.mdc` vs Claude `AGENTS.md`); vendor submodule/copy marked done + teammate `git submodule update --init --recursive`; local mode clarifies no in-repo `.ai/`
- **MCP wizard** — interactive MCP server selection no longer requires `--build-mcp` (`--build-mcp` = force rebuild only; missing `dist` still builds)
- **Installer docs** — `.agent-collections/` purpose, `--collections-home` one-liners, Claude vs Cursor stack customisation (`install-selection.md`, getting-started, Claude adapter README, root README)
- **TASK-598** — Docs updated: adapter-mapping emit matrix, Cursor adapter README, README / AGENTS Channel notes for `/eversis-*`
- **TASK-541** — Root README rewritten for human-first documentation UX (progressive disclosure: hero → workflows with human gates → quick start → install/upgrade facts), aligned with cursor-collections README pattern while keeping Agent Collections facts (`AGENT_COLLECTIONS_HOME`, adapters, MVP limits)
- README links getting-started + migration; documents deferred docs hosting
- README quick start is self-contained; upgrade CLI path implemented via installer
- Adapter sync accepts `--agents cursor,claude,opencode` (OpenCode remains placeholder)

### Removed

- **Mermaid theme on the docs site (AC-176)** — `@docusaurus/theme-mermaid` is removed; every diagram on the site is drawn with Pele.
- **`documentation/` folder (AC-168)** — its only file, `documentation/agent-collection.md`, duplicated the docs site [Framework reference](https://agent-collections.vercel.app/docs/framework) and had drifted from it (no Pi adapter). The docs site page is now the only copy; README, the docs site and the requirements traceability table link to it.

## [0.0.1] — 2026-08-05

Placeholder pre-distribution version. Self-contained bootstrap and installer are not included yet. Cursor rules adapter generator is present under `adapters/cursor/`; Claude Code adapter under `adapters/claude/` (root `CLAUDE.md`); OpenCode placeholder under `adapters/opencode/`; umbrella sync CLI at `adapters/sync.mjs`.

### Added

- **Core SSOT (`.ai/`)** — Wave A foundation:
  - Inventory and directory structure for Agent Collections core
  - Orchestration rules under `.ai/rules/orchestration/`
  - Domain rules under `.ai/rules/{frontend,backend,devops,architecture,shared-types}/`
  - Skill packages (45) under `.ai/skills/` and prompts (16 public + 12 internal) under `.ai/prompts/`
- **Versioning and upgrade contract** — documented in root `README.md` (local sync, submodule bump, CLI upgrade forward-ref; project-owned opt-in rules)
- **Local-only story specs** — `docs/specs/task-*/` gitignored for MVP (research/plan stay on disk, not published with the framework tree)
- **Mandatory spec-driven development (Delivery Standard)** — `.ai/rules/orchestration/spec-driven-development.md` (+ pointer from `agent-core`); documented in README / AGENTS / `docs/specs/README.md`; Jira story template block in `eversis-jira-task-formatting` (stable prompt ids + optional Cursor attach note)
- **Adapter mapping specification** — canonical architecture/mapping doc at `docs/architecture/adapter-mapping.md` (Cursor / Claude / OpenCode field maps, emit matrix, `rule-map` contract); pointer from `.ai/README.md` (TASK-523)
- **Isolation strategy (TASK-528)** — canonical cross-tool ignore and area-scoping strategy at `docs/architecture/isolation-strategy.md` (packaging matrix, area profiles, WNF-03 estimation + orientation-without-noise); pointer from `adapter-mapping.md` / `.ai/README.md`; path globs remain TASK-530
- **Synchronized ignore triad (TASK-529)** — root `.cursorignore`, `.claudeignore`, and `.opencodeignore` with shared secrets/build + cross-tool packaging classes (§4); checklist in `isolation-strategy.md` §8.1; no heavy-infra/`apps/**` in framework root; `adapters/sync.mjs` unchanged; future installer merges missing classes without wipe (opt-in)
- **Cursor adapter (TASK-524)** — `adapters/cursor/` with `rule-map.yaml` and zero-deps `generate.mjs` (`node adapters/cursor/generate.mjs`, optional `--out`); generates framework `.cursor/rules/*.mdc` from `.ai/rules` (replaces symlink bootstrap for mapped rules; BA Docs symlinks and consumer `eversis-project-stack.mdc` left untouched)
- **OpenCode adapter placeholder (TASK-525)** — `adapters/opencode/` + root `opencode.jsonc` (`$schema` + `instructions` globs → `.ai/rules`); maturity `placeholder` only (not a shipped adapter); minimal Cursor exclusion in `.cursorignore` (full ignore triad → TASK-529)
- **Claude Code adapter (TASK-526)** — `adapters/claude/` with `rule-map.yaml` and zero-deps `generate.mjs` (`node adapters/claude/generate.mjs`, optional `--out`); generates root `CLAUDE.md` (H2 per mapped rule, full inline; id/source parity with Cursor map); ignore / monorepo isolation deferred to TASK-528–530
- **Adapter sync CLI (TASK-527)** — `adapters/sync.mjs` (+ `package.json` scripts `sync:adapters` / `sync:adapters:check`) regenerates Cursor then Claude deterministically; `--check` validates no drift and Cursor↔Claude id/source map parity; does not touch project-owned stack / BA Doc symlinks; OpenCode out of sync MVP

### Migration

No consumer migration required for `0.0.1` (first placeholder). When upgrading from a future `0.0.x` / `0.1.x` with breaking changes, follow the **Migration** notes in that release and the [README](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/README.md) upgrade modes.

## Prior history (cursor-collections lineage)

Entries below predate Agent Collections SemVer releases (`0.0.1` and later). They preserve the dated Keep a Changelog narrative from the cursor-collections → Agent Collections migration era for continuity. They are **not** SemVer tags of this repository.

## 2026-07-29

### Fixed

- **Framework `.gitignore`** — removed consumer-local ignore block so framework `.cursor/` product paths and `mcp.json` stage normally; consumer setup still writes that block for app repos.
- **SDLC diagram** — light connector opacity `0.5` for visible phase continuity.
- **GCP Gcloud docs** — troubleshooting for `gcloud executable not found` (install SDK / PATH).

### Changed

- **Implement readiness review suggestions** — Standard Flow first-content + Research DELTA; English **needs verification** QA signal; Plan REFRESH in mirror; agent-core Plan adequacy; `AGENTS.md` pointer. See [Orchestrating Implementation](/docs/reference/skills/orchestrating-implementation).
- **Implement readiness P0 hardening** — exact four-line readiness block as first content; adequacy checklist before Research SKIP; updated QA/bugfix and analyze entry signals; same-session research file for CREATE/DELTA. See [Orchestrating Implementation](/docs/reference/skills/orchestrating-implementation).
- **Workflow Overview** — Implement Role/Prompt bullets aligned with Ideate and Review; Quick/Full table kept.

## 2026-07-28

### Changed

- **Implement readiness:** `@eversis-implement` / `/eversis-implement` — mandatory first-response readiness block; entry signals skip Ideate when plan + research exist. See [Orchestrating Implementation](/docs/reference/skills/orchestrating-implementation).

## 2026-06-19

### Added

- **Implementing filters (Phase I):** `eversis-implementing-filters` — Next.js URL-sync for filterable lists; Nest flat Zod variant; gated by Agent skills policy. Docs: [implementing-filters](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/skills/implementing-filters.md).
- **Agent skills policy (OSS governance):** stack template, agent-core, orchestration, and docs — mitigates wrong skill activation across consumer projects.

### Changed

- **Agent artifacts local-only (framework repo)** — `docs/specs/*/`, `docs/context/*/`, and `docs/plans/*` (except README) gitignored; normative BA Docs spec on [business-docs-workflow](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/specs/business-docs-workflow.md).
- **Breaking:** Skill rename **`eversis-qa-comment`** → **`eversis-fine-handoff`** — same Fine-turn QA comment draft contract; new docs page [Fine Handoff](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/skills/fine-handoff.md). See [CHANGELOG.md](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/CHANGELOG.md) for consumer migration steps.

## 2026-05-13

### Removed

- **Legacy standalone docs MCP packages** — Deleted `mcp/eversis-docs-mcp/` (Python) and `mcp/eversis-docs-mcp-node/` (Node). Business Manager Docs `.docx` tools ship only via [`mcp/eversis-collections-mcp/`](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/tree/main/mcp/eversis-collections-mcp) and **`eversis-collections`** in **`.cursor/mcp.json`**.

### Added

- **`.cursor/commands/`** — New directory with four thin Cursor `/` project command files (`eversis-implement.md`, `eversis-review.md`, `eversis-analyze-materials.md`, `eversis-review-ui.md`). Each delegates to the canonical `.cursor/prompts/public/*.md` without duplicating workflow bodies. Type `/` in Cursor Chat or Agent to invoke from the dropdown.
- **Business Manager Docs (Word)** — Public prompts **`eversis-ba-docs-planner`** / **`eversis-ba-docs-writer`** ([**`eversis-ba-docs-planner.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/prompts/public/eversis-ba-docs-planner.md), [**`eversis-ba-docs-writer.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/prompts/public/eversis-ba-docs-writer.md)) with attach-on-demand rules [**`eversis-ba-docs-planner.mdc`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/rules/eversis-ba-docs-planner.mdc) / [**`eversis-ba-docs-writer.mdc`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/rules/eversis-ba-docs-writer.mdc). Uses the same **`eversis-collections`** MCP `.docx` tools (no separate docs server in Cursor config).
- **`eversis-collections` MCP — `.docx` chapter tools** — `generate_summary_map`, `read_chapter`, `update_chapter`, `upload_to_sharepoint` (stub); implementation under [`mcp/eversis-collections-mcp/src/docx/`](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/tree/main/mcp/eversis-collections-mcp/src/docx); tests in [`chapters.test.ts`](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/mcp/eversis-collections-mcp/tests/chapters.test.ts).
- **Business Docs normative spec** — [`website/docs/specs/business-docs-workflow.md`](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/specs/business-docs-workflow.md) (BA Word workflow requirements; migrated from local `docs/specs/` in 2026-06-19).
- [**`website/docs/workflow/business-manager-docs.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/workflow/business-manager-docs.md) — docs site workflow page.

### Changed

- [**`eversis-implement.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/prompts/public/eversis-implement.md), [**`eversis-review.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/prompts/public/eversis-review.md), [**`eversis-analyze-materials.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/prompts/public/eversis-analyze-materials.md), [**`eversis-review-ui.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/prompts/public/eversis-review-ui.md) — Usage section updated to document both `@` attachment and the new `/eversis-*` project command as equivalent invocations.
- [**`documentation/agent-collection.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/documentation/agent-collection.md) — "How to run a prompt" section: added step 3 for `/` project commands; slash naming clarification distinguishing Docusaurus URL slugs from vendor-neutral multi-agent `.cursor/commands/`.
- **`website/docs/intro.md`** — Intro updated: `@` attachment and `/eversis-*` project commands are the two valid Cursor invocations.
- **`website/docs/prompts/overview.md`** — "How to invoke" block with comparison table of `/` commands and `@` equivalents.
- **`website/src/components/SdlcDiagram/index.tsx`** — `aria-label` updated for `@` or `/eversis-*` project commands.
- [**`eversis-creating-prompts/SKILL.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/skills/eversis-creating-prompts/SKILL.md) — Step 7 extended with guidance on thin `.cursor/commands/` siblings; Step 8 checklist item added.
- [**`documentation/agent-collection.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/documentation/agent-collection.md) — Clarified SSOT policy for agents vs. human-facing `website/docs/`; Business Manager Docs / Word tooling cross-links.
- **`README.md`** — Phase table (`@` / `/`, **Business Manager Docs** row), quick start (**MCP** step documents `.docx` tools), prompts table (**`eversis-ba-docs-*`**), **MCP servers** / **Summary** for Word tools on **`eversis-collections`**; QA comment references (`SKILL.md` primary; website links optional).
- **`website/docs/skills/overview.md`** — Notice blockquote: skills catalog is human browsing only; agents use MCP or `SKILL.md`.
- **`website/docs/workflow/overview.md`** — "Status: Fine" link points to `eversis-qa-comment` `SKILL.md`.
- **`.cursor/commands/`** — Added `eversis-ba-docs-planner.md` and `eversis-ba-docs-writer.md`; six thin `/` commands total.
- [**`AGENTS.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/AGENTS.md) — `.docx` chapter tools on **`eversis-collections`** and BA docs prompts (single MCP for skills + Word tooling).
- [**`mcp/eversis-collections-mcp/README.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/mcp/eversis-collections-mcp/README.md) — Tool table and dependencies for `.docx` chapter tools (`JSZip`, `@xmldom/xmldom`).
- [**`docs/specs/README.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/docs/specs/README.md) — Index entry for business-docs-workflow spec folder.
- **`website/docs/getting-started/mcp-setup.md`**, **`website/docs/integrations/overview.md`**, **`website/docusaurus.config.ts`**, **`website/package.json`** / **`website/README.md`** — Docs site navigation and MCP copy aligned with unified **`eversis-collections`** Word tools where applicable.

## 2026-05-11

### Changed

- **`eversis-qa-comment`** skill ([`.cursor/skills/eversis-qa-comment/SKILL.md`](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/skills/eversis-qa-comment/SKILL.md)) — **mandatory** QA comment draft on **Fine** (no longer optional); two-phase human gate: draft in Fine turn, Atlassian MCP `addCommentToJiraIssue` only after explicit approval; expanded readability rules (Before / After framing, jargon gloss, outcome-first ordering). Breaking: adopting teams should expect a QA draft artifact on every Fine.
- **`qa-comment.example.md`** — added "avoid vs prefer" contrast section using an OAuth callback scenario to illustrate human-readable bullet writing.
- [**`eversis-engineering-manager.mdc`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/rules/eversis-engineering-manager.mdc) — QA Handoff Policy: Fine always produces the draft in the same turn; Atlassian MCP call requires explicit human approval.
- [**`eversis-agent-core.mdc`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/rules/eversis-agent-core.mdc) — added step 5 to Orchestration: QA draft is a required Fine output; Jira publication requires human approval.
- [**`eversis-implement.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/prompts/public/eversis-implement.md) — added workflow step 10 (Fine + QA draft) and updated "What It Does" list.
- **Workflow docs** — [Overview](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/workflow/overview.md) **Status: Fine** updated; [Standard](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/workflow/standard-flow.md), [Frontend](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/workflow/frontend-flow.md), and [E2E](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/workflow/e2e-flow.md) — optional tip replaced with mandatory QA draft note.
- [**`website/docs/skills/qa-comment.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/skills/qa-comment.md) — rewritten: user story, readability expectations, Atlassian MCP publishing instructions.
- **`website/docs/skills/overview.md`** — `eversis-qa-comment` table row updated to **mandatory draft after Fine**.
- **`README.md`** — QA section updated to mandatory draft after Fine; Atlassian MCP posting described.
- **`CHANGELOG.md`** — this entry also in root changelog.
- [**`documentation/agent-collection.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/documentation/agent-collection.md) — QA handoff subsection added under Part A Workflow.

## 2026-05-05

### Added

- **`docs/plans/`** directory with [`docs/plans/README.md`](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/docs/plans/README.md) and a local plan file for `.mdc` frontmatter `globs` normalization (plan file no longer committed after 2026-06-19 local-only policy).

### Changed

- [**`.cursor/rules/eversis-accessibility.mdc`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/rules/eversis-accessibility.mdc) — `globs` field converted from a comma-separated string to a **YAML list** to match the canonical template and be unambiguous across Cursor versions.
- **`documentation/agent-collection.md`** — rules format section now documents the three `.mdc` activation modes: `alwaysApply: true`, `globs: [...]` YAML list, and `globs: []` / `alwaysApply: false` (role rules attached on demand with `@`).
- [**`.cursor/skills/eversis-creating-agents/SKILL.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/skills/eversis-creating-agents/SKILL.md) — frontmatter table extended with the three-mode reference and a note that `globs` must be a YAML list with `**/` prefixed patterns.
- **`README.md`** — step 3 of "Getting started" mentions the three `.mdc` rule modes with a link to the framework doc; "Using this framework in another repository" step 3 mentions `docs/plans/`.
- [**`.cursor/rules/eversis-code-reviewer.mdc`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/rules/eversis-code-reviewer.mdc) — added `## STRICT FORBIDDEN` section with three hard limits (file scope, documentation comments, new package-manager dependencies); violations classify as **BLOCKER** in the PASS / BLOCKER / SUGGESTION output.
- [**`.cursor/rules/eversis-agent-core.mdc`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/rules/eversis-agent-core.mdc) — added `## Hard limits (implement)` mirroring the same three prohibitions so they apply during implementation (`alwaysApply: true`), not only at review.
- [**`.cursor/skills/eversis-code-reviewing/SKILL.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/tree/main/.cursor/skills/eversis-code-reviewing) — Step 3 extended with mandatory verification of the three `STRICT FORBIDDEN` constraints (scope, documentation comments, dependencies).
- **`README.md`** — Roles and documentation section notes the `STRICT FORBIDDEN` limits and their cross-rule enforcement.
- [**`.cursor/rules/eversis-agent-core.mdc`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/rules/eversis-agent-core.mdc) — added `## Skills discovery` section: before broad implementation the agent checks `.cursor/skills/` for a domain-matching package; prefers `eversis-collections` MCP tools (`eversis_skills_list` / `eversis_skills_get`) when available, otherwise reads `SKILL.md` directly; reinforces that the folder must not be registered as Cursor Agent Skills.
- [**`README.md`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/README.md) — Skills section extended with a Discovery bullet explaining the `eversis-agent-core.mdc` skills-check behavior.

## 2026-05-04

### Added

- Skill **`eversis-qa-comment`** under [`.cursor/skills/eversis-qa-comment/`](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/tree/main/.cursor/skills/eversis-qa-comment) — manual, English **QA / Jira** comment after orchestration reaches **Fine**; few-shot template **`qa-comment.example.md`**; consumed via **`eversis-collections` MCP** (`eversis_skills_get`). Agents **suggest** use when appropriate and **do not** run the skill automatically.
- Documentation: **[QA Comment](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/skills/qa-comment.md)** skill page (usage, rules, example output, link to canonical few-shot in repo).

### Changed

- [ **`eversis-engineering-manager.mdc`**](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/.cursor/rules/eversis-engineering-manager.mdc) — **QA Handoff Policy** (Fine → suggest `eversis-qa-comment`, never auto-invoke).
- **Workflow docs** — [Overview](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/workflow/overview.md) (**Status: Fine** + optional QA comment); [Standard](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/workflow/standard-flow.md), [Frontend](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/workflow/frontend-flow.md), and [E2E](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/workflow/e2e-flow.md) flows — aligned tips for optional QA handoff.
- **[Skills overview](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/website/docs/skills/overview.md)** — `eversis-qa-comment` in Quality table and agent–skill matrix; total skills **33**.
- **[README](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/README.md)** — optional QA handoff after Implement / Fine, standard-flow example line, Skills and Summary mentions.

## 2026-04-23

### Changed (breaking for repository layout and permalinks)

- Moved all **`eversis-*` skill packages** from **`.github/skills/`** to **`.cursor/skills/`** so rules, prompts, and skills for Cursor live under **`.cursor/`**. The **`eversis-collections` MCP** finds the repo by walking to **`.cursor/skills`**. If you set **`EVERSIS_COLLECTIONS_ROOT`**, it must point to a checkout that contains **`.cursor/skills`**. **GitHub** URLs that used **`/tree/.../.github/skills/...`** are invalid; use **`/tree/.../.cursor/skills/...`**.

### Changed (breaking for deep links and MCP `skillId` values)

- Renamed all **`.github/skills/eversis-*`** topic directories to **`.github/skills/eversis-*/`**. (Skill packages were under **`.github/skills/`** at the time; they have since been moved to **`.cursor/skills/`** — see above.)

## 2026-04-22

### Removed (breaking)

- **`.github/prompts/`**, **`.github/internal-prompts/`**, and **`.github/agents/`** — the repository is **multi-agent**. Prompts live under **`.cursor/prompts/`** (attach with `@`); copies for this documentation site are generated under `website/docs/prompts/` via **`sync-prompts`**. Role behavior is expressed with **`.cursor/rules/eversis-*.mdc`** and **[AGENTS.md](https://gitlab3.eversis.com/eversis-ai/agent-collections/-/blob/master/AGENTS.md)**. As of **2026-04-23**, skills live under **`.cursor/skills/eversis-*/`**; consume them in Agent through the **`eversis-collections` MCP** (not a separate **Agent Skills** UI path).

### Changed

- Rebranded documentation and the Docusaurus site to **Agent Collections**; installation and prerequisites describe **Cursor** (no legacy non-Cursor assistants or VS Code `chat.*Locations` for prompts/agents).
- Updated **README**, **documentation/agent-collection.md**, **.cursor/rules** copy, and skills (**creating-\*** and **technical-context-discovering**) for Cursor outputs; replaced legacy instruction templates under **eversis-creating-instructions** with Cursor-oriented templates.
- Renamed **website** package to **`agent-collections-docs`**.

## 2026-04-10

### Changed

- `/eversis-implement` prompt — Fixed chronic UI verification skipping: added mandatory UI task inventory at plan review (step 2), proactive dev server URL collection before implementation (step 3), elevated `[REUSE]` UI verification to a prominent task type with explicit delegation instructions (step 6), added mandatory UI Verification Gate before code review (step 8), and explicit code review delegation step (step 9); references `eversis-implement-ui.prompt.md` for full verification workflow instead of duplicating it
- Engineering Manager agent (`eversis-engineering-manager`) — Added "UI Verification Enforcement" subsection with 4-point checklist (inventory at plan review, early dev server URL collection, process in order, gate code review); strengthened `eversis-ui-reviewer` delegation with mandatory emphasis and "never skip" guardrail
- UI Reviewer agent (`eversis-ui-reviewer`) — Added "Tool-to-URL mapping" rule clarifying that all Figma data (URLs, node IDs, file keys) must go through `figma` tool and Playwright is only for dev server navigation

## 2026-04-01

### Changed

- Renamed Figma MCP server key from `figma-mcp-server` to `figma` across all agents, prompts, skills, MCP configuration, and documentation — aligns with Figma's recommended server naming in their official docs

## 2026-03-30

### Added

- Backend development skill `eversis-implementing-backend`

### Changed

- Updated `eversis-implementing-backend` skill reference in `eversis-software-engineer` agent
- Updated `eversis-implementing-backend` as a conditional skill in `implement` prompt for backend API tasks

## 2026-03-20

### Changed

- `/eversis-implement` prompt — Now auto-detects missing context and missing plan; delegates to `eversis-context-engineer` for research and `eversis-architect` for planning before implementation, with user confirmation between phases
- `/eversis-plan` prompt — Moved from public `.github/prompts/` to internal `.github/internal-prompts/`; no longer invoked directly by users — the Engineering Manager delegates to the Architect automatically when a plan is needed
- `/eversis-research` prompt — Moved from public `.github/prompts/` to internal `.github/internal-prompts/`; no longer invoked directly by users — the Engineering Manager delegates to the Context Engineer automatically when research is needed
- Engineering Manager agent (`eversis-engineering-manager`) — Added `eversis-context-engineer` to subagents; added structured workflow to decide between research, planning, and implementation phases; added delegation rules for `eversis-context-engineer` (missing context) and `eversis-architect` (missing plan); added Sequential Thinking usage for phase routing decisions
- Business Analyst agent (`eversis-business-analyst`) — Replaced "Deep-dive Research per Task" and "Prepare Implementation Plan" handoff buttons with single "Start Implementation" handoff routing to Engineering Manager
- Context Engineer agent (`eversis-context-engineer`) — Replaced "Prepare Implementation Plan" handoff button with "Start Implementation" handoff routing to Engineering Manager
- Updated website documentation: moved `/eversis-plan` and `/eversis-research` prompt pages from public to internal section; updated agents overview, prompts overview, workflow docs, and getting started pages

## 2026-03-17

### Added

- Engineering Manager agent (`eversis-engineering-manager`) — Orchestrates the implementation phase by delegating tasks to specialized agents (Software Engineer, E2E Engineer, DevOps Engineer, Architect, Code Reviewer, UI Reviewer) based on the implementation plan; uses Sequential Thinking for ambiguous routing; auto-triggers code review if no review phase is defined; tracks progress via plan checkboxes
- Internal prompts directory (`.github/internal-prompts/`) — Agent-only prompts not visible in the slash command menu, used exclusively for sub-agent delegation by the Engineering Manager
- Internal prompt `eversis-implement-common-task` — Base implementation workflow for Software Engineer delegated tasks (backend and non-Figma frontend)
- Internal prompt `eversis-implement-ui-common-task` — Extends `eversis-implement-common-task` with UI-specific behaviors for Figma-based frontend tasks
- Internal prompt `eversis-implement-ui` — Full UI implementation + verification loop orchestration for the Engineering Manager
- Documentation page for the Engineering Manager agent on the website
- Documentation pages for all new internal prompts on the website

### Changed

- `/eversis-implement` prompt — Rewritten to route through the Engineering Manager agent instead of Software Engineer; now delegates tasks to specialized agents based on plan task types (`[CREATE]`, `[MODIFY]`, `[REUSE]`)
- Architect agent (`eversis-architect`) — Handoff now routes to Engineering Manager instead of Software Engineer; removed "Start UI Implementation" handoff button (consolidated into single "Start Implementation"); reformatted tools list YAML; updated plan template to include `[REUSE]` UI verification tasks delegated to `eversis-ui-reviewer`
- Architecture Designing skill (`eversis-architecture-designing`) — Updated plan phases to run only fast tests/checks per phase (unit, integration, linters, build); added code review phase requirement using `eversis-code-reviewer` with `eversis-review.prompt.md`; added `[REUSE]` UI verification task pattern for Figma-based features
- UI Reviewer agent (`eversis-ui-reviewer`) — Removed "Start UI Implementation" and "Implement UI Fixes" handoff buttons (Engineering Manager now owns the verify-fix loop); added explicit dev server URL confirmation requirement; added authentication/login screen detection and escalation; added "reading source code is NOT verification" guardrail
- Code Reviewer agent (`eversis-code-reviewer`) — Added explicit mention of e2e tests alongside unit and integration tests in verification requirements
- Software Engineer agent (`eversis-software-engineer`) — Removed `atlassian/search` from tool access (Atlassian context now gathered by Engineering Manager)
- `/eversis-plan` prompt — Minor update
- `/eversis-review-ui` prompt — Minor update
- `/eversis-review` prompt — Minor update
- Prompts reorganized into public and internal categories on the documentation website with separate sidebar sections
- Moved 7 infrastructure/DevOps prompts from public `.github/prompts/` to internal `.github/internal-prompts/` (`eversis-deploy-kubernetes`, `eversis-implement-e2e`, `eversis-implement-observability`, `eversis-implement-pipeline`, `eversis-implement-terraform`)
- Updated agents overview documentation with Engineering Manager in the handoff diagram and agent summary table
- Updated prompts overview documentation with public/internal prompt distinction and delegation table
- Updated workflow documentation (standard flow, frontend flow, e2e flow) to reflect Engineering Manager orchestration

### Removed

- `/eversis-implement-ui` public prompt — Consolidated into `/eversis-implement`; UI implementation is now handled internally by the Engineering Manager's delegation to Software Engineer + UI Reviewer
- `/eversis-clean-transcript` prompt — Removed (functionality available through `/eversis-analyze-materials`)
- `/eversis-create-jira-tasks` prompt — Removed (functionality available through `/eversis-analyze-materials`)

## 2026-03-08

### Added

- Ensuring Accessibility skill (`eversis-ensuring-accessibility`) — WCAG 2.1 AA compliance, semantic HTML, ARIA patterns, keyboard navigation, focus management, screen reader support, and color contrast requirements
- Implementing Forms skill (`eversis-implementing-forms`) — Form architecture, schema-based validation, field composition, error handling, multi-step form flows, and accessible form patterns
- Frontend Optimization skill (`eversis-optimizing-frontend`) — Rendering optimization, code splitting, memoization strategies, bundle size control, asset optimization, and memory management with React-specific reference patterns
- Frontend Review skill (`eversis-reviewing-frontend`) — Frontend-specific code review criteria: component anti-patterns, hooks quality, rendering correctness, accessibility and performance spot-checks, module organization with React-specific reference checklist
- Writing Hooks skill (`eversis-writing-hooks`) — Custom hook and composable patterns: naming, composition, stable return shapes, lifecycle cleanup, and testing strategies with React-specific reference patterns
- React-specific reference files (`references/react-patterns.md`) for implementing-frontend, optimizing-frontend, reviewing-frontend, and writing-hooks skills
- Documentation pages for all 5 new skills on the website

### Changed

- Software Engineer agent (`eversis-software-engineer`) — Added 4 new frontend skills to skills list (`eversis-implementing-forms`, `eversis-writing-hooks`, `eversis-ensuring-accessibility`, `eversis-optimizing-frontend`); added `eversis-ui-reviewer` as subagent for verification delegation; reformatted tools list
- Code Reviewer agent (`eversis-code-reviewer`) — Added `eversis-reviewing-frontend` skill for frontend-specific review criteria
- UI Reviewer agent (`eversis-ui-reviewer`) — Rewritten to emphasize subagent usage pattern, mandatory tool-based verification (never mental comparison), transparent error reporting with LOW confidence; reformatted tools list
- Frontend Implementation skill (`eversis-implementing-frontend`) — Refactored to focus on component patterns and composition, moved accessibility to dedicated `eversis-ensuring-accessibility` skill; added React-specific reference file
- UI Verification skill (`eversis-ui-verifying`) — Rewritten with 5-step verification process, verification order (stop on first CRITICAL failure), and improved report format
- `/eversis-implement-ui` prompt — Rewritten to use `eversis-ui-reviewer` as subagent (not `/eversis-review-ui` prompt call); added `eversis-ensuring-accessibility` skill; clarified that SE must never verify UI itself
- `/eversis-review-ui` prompt — Simplified to delegate entirely to `eversis-ui-verifying` skill workflow; fixed "all differences" wording to align with skill's stop-on-critical-failure rule
- Updated website documentation for Software Engineer, Code Reviewer, UI Reviewer agents and `/eversis-implement-ui`, `/eversis-review-ui` prompts
- Updated skills overview: skill count 25 → 30, added new skills to Development and Quality tables, updated agent–skill matrix
- Fixed Architect agent docs — added 7 missing skills (multi-cloud, cloud cost, CI/CD, Terraform, secrets, Kubernetes, observability)
- Fixed DevOps Engineer agent docs — added missing `eversis-codebase-analysing` skill
- Fixed Frontend Flow workflow docs — added `eversis-ensuring-accessibility` to required skills, updated subagent terminology

## 2026-03-06

### Added

- DevOps Engineer agent (`eversis-devops-engineer`) — Senior DevOps Engineer and Consultant persona specializing in Golden Paths, automation, and Cloud governance; mandatory architect sub-agent delegation for all design decisions; multi-cloud guardrails with FinOps alerts (>10% cost increase triggers alert); three-option output strategy (Golden Path, Cost-Optimized, Velocity); mandatory skill-loading chains for 8 task types; tools include AWS API MCP, AWS Docs MCP, GCP gcloud/observability/storage MCPs, Context7, Sequential Thinking
- Multi-Cloud Architecture skill (`eversis-designing-multi-cloud-architecture`) for selecting and integrating services across AWS, Azure, and GCP with service comparison and multi-cloud pattern references
- CI/CD Implementation skill (`eversis-implementing-ci-cd`) for pipeline design patterns and deployment strategies
- Kubernetes Implementation skill (`eversis-implementing-kubernetes`) for deployment patterns, Helm charts, and cluster management
- Observability Implementation skill (`eversis-implementing-observability`) for logging, monitoring, alerting, and distributed tracing patterns
- Terraform Modules skill (`eversis-implementing-terraform-modules`) for reusable Terraform modules across AWS, Azure, and GCP with per-cloud module references
- Secrets Management skill (`eversis-managing-secrets`) for secrets management patterns in cloud and Kubernetes environments
- Cloud Cost Optimization skill (`eversis-optimizing-cloud-cost`) for rightsizing, tagging strategies, and spending analysis with tagging standards reference
- AWS cost analysis prompt (`/eversis-analyze-aws-costs`) for cost optimization and tagging compliance audit with hybrid IaC + live API approach
- GCP cost analysis prompt (`/eversis-analyze-gcp-costs`) for cost optimization and labeling compliance audit with hybrid IaC + live API approach
- Infrastructure audit prompt (`/eversis-audit-infrastructure`) for multi-scope audit (AWS/Azure/GCP/K8s/CI-CD) covering security, cost, and best practices
- Kubernetes deployment prompt (`/eversis-deploy-kubernetes`) for deployments, Helm charts, and workload configurations
- CI/CD pipeline prompt (`/eversis-implement-pipeline`) for pipelines with deployment stages and environment protection
- Terraform implementation prompt (`/eversis-implement-terraform`) for Terraform modules and cloud infrastructure provisioning
- Observability implementation prompt (`/eversis-implement-observability`) for metrics, logs, traces, and alerting solutions

### Changed

- Updated Architect agent (`eversis-architect`) with handoff to DevOps Engineer for infrastructure implementation
- Renamed 7 new infrastructure skill directories with `eversis-` prefix (continuation of 2026-03-05 prefix migration)
- Renamed 7 new infrastructure prompt files with `eversis-` prefix
- Updated all skill cross-references in architect agent, devops engineer agent, and all 7 infrastructure SKILL.md files
- Updated all skill references in 7 infrastructure prompt files

## 2026-03-05

### Changed

- Added `eversis-` prefix to all Cursor customization artifacts to prevent naming collisions when used alongside project-specific customizations
- Renamed all 18 skill directories to include `eversis-` prefix (e.g., `code-reviewing` → `eversis-code-reviewing`, `creating-agents` → `eversis-creating-agents`)
- Renamed all 15 prompt files to include `eversis-` prefix (e.g., `/create-custom-agent` → `/eversis-create-custom-agent`, `/implement` → `/eversis-implement`)
- Renamed worker agents to include `eversis-` prefix: `cursor-customization-researcher` → `eversis-cursor-customization-researcher`, `cursor-customization-artifact-creator` → `eversis-cursor-customization-artifact-creator`, `cursor-customization-artifact-reviewer` → `eversis-cursor-customization-artifact-reviewer`
- Updated all cross-references between artifacts to use prefixed names

### Added

- Naming convention instruction (`.github/instructions/naming-conventions.instructions.md`) enforcing `eversis-` prefix on all artifact filenames, frontmatter names, and cross-references
- `eversis-` prefix explanation note in README for external users

## 2026-03-02

### Added

- Custom agent creation prompt (`/create-custom-agent`) for creating new `.agent.md` files via the orchestrator — researches existing patterns, guides design decisions, creates and validates the agent file
- Custom skill creation prompt (`/create-custom-skill`) for creating new `SKILL.md` files via the orchestrator — enforces gerund naming, creates supporting resources alongside the skill file
- Custom prompt creation prompt (`/create-custom-prompt`) for creating new `.prompt.md` files via the orchestrator — identifies correct agent routing, ensures prompt follows established patterns
- Custom instructions creation prompt (`/create-custom-instructions`) for creating new `.instructions.md` or `project-instructions.md` files via the orchestrator — helps decide between repo-level and file-scoped instructions

### Changed

- Creating Agents, Creating Skills, Creating Prompts, and Creating Instructions skills marked as internal (agent-only) — hidden from the slash command menu via `user-invokable: false` in SKILL.md frontmatter while remaining accessible to agents
- New `/create-custom-*` prompts serve as the recommended user-facing entry points for Cursor customization workflows, replacing direct skill invocation

## 2026-03-01

### Changed

- Restructured README around the full product development lifecycle: Product Ideation → Development → Quality
- Reorganized Agents, Skills, and Prompts sections into lifecycle phase groups (Product Ideation, Development, Quality)
- Moved Context Engineer from Product Ideation to Development agents
- Renamed "Backlog" phase to "Product Ideation" across the entire README
- Updated workflow examples to show `/research` under Development (not Product Ideation)
- Replaced flat prompt/agent listings with per-phase tables in "Using This Repository" section
- Updated Summary to reflect full lifecycle framing
- Renamed agent: `eversis-workshop-analyst` → `eversis-business-analyst`
- Renamed agent: `eversis-business-analyst` → `eversis-context-engineer` (old Business Analyst became Context Engineer)
- Renamed prompt: `/workshop-analyze` → `/analyze-materials`
- Renamed prompt: `/transcript-clean` → `/clean-transcript`
- Renamed prompt: `/code-quality-check` → `/review-codebase`
- Renamed prompt: `/e2e` → `/implement-e2e`
- Renamed skill: `task-extraction` → `task-extracting`
- Renamed skill: `task-quality-review` → `task-quality-reviewing`
- Renamed skill: `frontend-implementation` → `implementing-frontend`
- Renamed skill: `ui-verification` → `ui-verifying`
- Renamed skill: `architecture-design` → `architecture-designing`
- Renamed skill: `code-review` → `code-reviewing`
- Renamed skill: `codebase-analysis` → `codebase-analysing`
- Renamed skill: `implementation-gap-analysis` → `implementation-gap-analysing`
- Renamed skill: `task-analysis` → `task-analysing`

## 2026-02-27

### Added

- Cursor customization engineer agent (`eversis-cursor-customization-engineer`) for designing, creating, reviewing, and improving all GitHub Cursor customization artifacts — custom agents, skills, prompts, and instructions
- Cursor customization orchestrator agent (`eversis-cursor-customization-orchestrator`) for coordinating complex, multi-step Cursor customization engineering tasks by decomposing work into focused subtasks and delegating to specialized workers
- Cursor customization researcher worker agent (`cursor-customization-researcher`) for gathering, analyzing, and summarizing information from codebases and documentation — read-only research specialist for orchestrator delegation
- Cursor customization artifact creator worker agent (`cursor-customization-artifact-creator`) for building and modifying Cursor customization artifacts based on detailed specifications — creation specialist for orchestrator delegation
- Cursor customization artifact reviewer worker agent (`cursor-customization-artifact-reviewer`) for evaluating Cursor customization artifacts against best practices, workspace consistency, and structural correctness — review specialist for orchestrator delegation
- Orchestrator pattern documentation (`docs/orchestrator-pattern.md`) describing the orchestrator + specialized workers architecture as an alternative to monolithic agents, addressing context window degradation in complex multi-step tasks
- Creating Agents skill (`creating-agents`) with agent file template, structural conventions, and validation checklist for building `.agent.md` files
- Creating Skills skill (`creating-skills`) with naming conventions, body structure guidelines, progressive disclosure patterns, templates, and examples for building `SKILL.md` files
- Creating Prompts skill (`creating-prompts`) with prompt file template, workflow focus guidelines, and validation checklist for building `.prompt.md` files
- Creating Instructions skill (`creating-instructions`) with templates for repository-level and granular instruction files, decision framework for instruction vs. skill placement

### Changed

- Adopted gerund-form naming convention (`verb-ing` + `object`) as the standard for all skill directories, documented in README and enforced by the Creating Skills skill
- Existing skills will be adapted to follow the new gerund-form naming convention in separate upcoming pull requests

## 2026-02-24

### Added

- Workshop Analyst agent (`eversis-workshop-analyst`) for converting discovery workshop materials (transcripts, designs, codebase context) into Jira-ready epics and user stories
- Transcript Processing skill (`transcript-processing`) for cleaning raw workshop/meeting transcripts and extracting structured business-relevant content
- Task Extraction skill (`task-extraction`) for identifying and structuring epics and user stories from workshop materials
- Task Quality Review skill (`task-quality-review`) for analyzing extracted tasks for quality gaps, missing edge cases, and improvement opportunities
- Jira Task Formatting skill (`jira-task-formatting`) for transforming extracted tasks into Jira-ready format with field mapping and markdown compatibility
- Workshop analysis prompts: `/workshop-analyze`, `/transcript-clean`, `/create-jira-tasks`

## 2026-02-18

### Added

- SQL & Database engineering skill covering schema design (naming conventions, primary key strategies, data types, normalisation), performant SQL writing, indexing strategies, join optimisation, locking mechanics, transactions, query debugging with EXPLAIN ANALYZE, and ORM integration (TypeORM, Prisma, Doctrine, Eloquent, Entity Framework, Hibernate, GORM). Applies to PostgreSQL, MySQL, MariaDB, SQL Server, and Oracle

## 2026-02-17

### Added

- Frontend Implementation skill (`frontend-implementation`) for accessibility, design system usage, component patterns, and performance guidelines
- UI Verification skill (`ui-verification`) for verification criteria, tolerances, checklists, and severity definitions

### Changed

- Consolidated `eversis-frontend-software-engineer` agent into `eversis-software-engineer` - frontend capabilities are now handled via skills
- Updated `eversis-software-engineer` tool guidelines with frontend-specific scenarios (Figma, Playwright, design tokens)
- Made skills tool-agnostic by removing hardcoded tool names
- Refactored `implement-ui.prompt.md` and `review-ui.prompt.md` to reference skills instead of duplicating content

### Removed

- `eversis-frontend-software-engineer` agent (replaced by `eversis-software-engineer` + frontend skills)

## 2026-02-15

### Added

- Code quality check prompt (`/code-quality-check`) for comprehensive repository analysis covering dead code detection, duplication identification, improvement opportunities, and architecture review

## 2026-02-08

### Added

- Technical context discovery skill for codebase exploration and understanding

### Changed

- Refactored agents, prompts, and skills to follow a consistent standard
- Improved architecture-design plan example with expanded detail
- Updated implementation-gap-analysis and task-analysis examples
- Streamlined agent definitions by extracting workflow logic into prompts and skills

## 2026-02-07

### Added

- Skills support for modular, domain-specific agent capabilities (architecture-design, code-review, codebase-analysis, e2e-testing, implementation-gap-analysis, task-analysis)

### Changed

- Cleaned up repository structure

## 2026-02-05

### Changed

- Switched default model to Claude Opus 4.6
- Updated documentation for VS Code 1.109 compatibility

## 2026-02-03

### Removed

- GitHub MCP integration
- Cursor Spaces usage from agents

## 2026-01-29

### Fixed

- Updated tool names to follow new VS Code naming pattern

## 2026-01-21

### Fixed

- Updated Atlassian MCP URL to new recommended endpoint

## 2026-01-15

### Changed

- Removed "(Preview)" label from model names in all prompt files for consistency

## 2026-01-08

### Changed

- Updated package name

## 2026-01-07

### Changed

- Updated agent tools for improved functionality and testing capabilities

## 2025-12-18

### Added

- Frontend Software Engineer agent with UI implementation workflow
- UI implementation prompt with iterative UI verification process

## 2025-12-16

### Changed

- Standardized tool names across all agents

## 2025-12-15

### Changed

- Separated workflow instructions from agent identity definitions

## 2025-12-12

### Added

- Language consistency guidelines for agents

### Changed

- Code reviewer now runs automatically after implementation

## 2025-12-11

### Added

- external license requirement documentation

## 2025-12-10

### Changed

- Updated review prompt model to Claude Opus 4.5

## 2025-12-08

### Added

- Domain-specific Cursor Spaces support for agents
- Code reviewer as a subagent of the software engineer

## 2025-12-02

### Added

- VS Code version requirement documentation (1.99+)

### Changed

- Generalized software engineer agent (previously backend-specific)
- Standardized agent descriptions and enforced instructions usage
- Switched agents to use Claude Opus

## 2025-11-28

### Added

- Figma MCP Server integration for UI verification
- Git-committer agent with automated commit message generation

## 2025-11-26

### Added

- `eversis-` prefix for all agent names for namespace consistency
- Atlassian resource accessibility checks

## 2025-11-23

### Added

- Detailed MCP tool usage guidelines for all agents (Context7, Playwright, Figma, Atlassian)

## 2025-11-21

### Added

- Sequential Thinking MCP integration for complex problem-solving
- Data Engineer agent

## 2025-11-20

### Added

- MCP server configurations (Playwright, Context7, Figma Dev Mode, Atlassian)
- UI/Figma verification agent and review workflow
- Frontend Software Engineer agent (initial base)

## 2025-11-19

### Added

- MCP configuration for workspace and user-level setups
- LICENSE file and updated README

## 2025-11-14

### Added

- Agent-based architecture with handoffs (Architect, Business Analyst, Software Engineer, Code Reviewer)

### Changed

- Updated models to GPT-5.1 across prompts
- Specified Figma MCP usage in research workflow

## 2025-11-05

### Changed

- Planning prompt now focuses on tasks only, excluding improvements

## 2025-11-03

### Added

- New operational mode and additional tools

## 2025-10-31

### Changed

- Narrowed Atlassian/Jira access scope
- Enhanced planning and research prompts with implementation analysis guidelines

## 2025-10-29

### Added

- Plan prompt with task-specific implementation focus

## 2025-10-28

### Added

- Initial project setup with EditorConfig, Prettier, Husky, and project tooling configurations
- Automated commit message generation prompt
- Security review configuration and documentation
