# Pi adapter

Generates the [Pi coding agent](https://pi.dev/)'s project surfaces under `.pi/` from Agent Collections core: a small always-on core in `.pi/APPEND_SYSTEM.md`, role rules as `.pi/skills/eversis-rule-*/SKILL.md`, slash commands in `.pi/prompts/eversis-*.md`, a process-rules extension that adds the rules on demand, a context-budget extension, an independent-review extension, a research-gate extension that blocks plan edits while the research gate is open, and a one-time `.pi/settings.json` seed. `.pi/skills/eversis-*/` (framework skills) and `.pi/mcp.json` are written by the installer, not by this generator (see "Generated skills" and "MCP" below). Mapping contract: [`docs/architecture/adapter-mapping.md`](../../docs/architecture/adapter-mapping.md) §6A.

Pi is **opt-in**: `adapters/sync.mjs` keeps its default `cursor,claude`, and this repository does not commit a `.pi/` tree.

## Run (from repository root)

Through the sync CLI (Pi runs last, after Cursor / Claude):

```bash
node adapters/sync.mjs --agents cursor,claude,pi --out /path/to/project
node adapters/sync.mjs --check --agents cursor,claude,pi --out /path/to/project
```

Pi only:

```bash
node adapters/pi/generate.mjs --out /path/to/project
node adapters/pi/generate.mjs --out /path/to/project --framework-prefix vendor/agent-collections
node adapters/pi/generate.mjs --out /path/to/project --check
```

- `--out <dir>` — target project root (default: this repository).
- `--framework-prefix <path>` — prepends the vendored framework path to SSOT pointers (`> SSOT: …` lines), same as the Claude generator. Absolute paths and `..` segments are rejected.
- `--check` — writes nothing; exits 1 and lists every `missing:`, `drift:` or `orphan:` file. `node adapters/sync.mjs --check --agents …,pi` delegates to this check against the real target.

The installer runs the generator for you with `--agents=pi` (see "Installer" below). Re-run after core, map or asset changes. **Do not hand-edit** generated files — they are overwritten on the next run.

## Emitted surfaces

| Path | Source | Written by | Notes |
|------|--------|------------|-------|
| `.pi/APPEND_SYSTEM.md` | Built by the generator; hard limits come from the `## Hard limits (implement)` heading of `agent-core.md` | generator | The small always-on core (see "Process rules on demand"). Plus the stack overlay (below). |
| `.pi/skills/eversis-rule-<name>/SKILL.md` | `target: skill` rules | generator | Role rules loaded on demand: `eversis-rule-agent-core`, `eversis-rule-testing-and-terminal`, `eversis-rule-accessibility`, `eversis-rule-engineering-manager`, `eversis-rule-code-reviewer`, `eversis-rule-spec-driven-development` (`/skill:<name>`). Rules flagged `process_bundle: true` are the ones the process-rules extension adds. Rules flagged `ui_note: true` start with a "UI files only" note. Rules flagged `review_context_note: true` start with the Pi review note (see "Review in Pi"). |
| `.pi/prompts/eversis-*.md` | `.ai/prompts/{public,internal}/eversis-*.md` | generator | One per prompt not in [`../claude/command-deny.yaml`](../claude/command-deny.yaml) (28 today). Front matter `description` + `argument-hint`, SSOT pointer, the Executable section (whole body when a prompt has none), and a final `**User input for this run:** $ARGUMENTS` line. |
| `.pi/extensions/eversis-process-rules.ts` | [`assets/eversis-process-rules.ts`](./assets/eversis-process-rules.ts) | generator | Regenerated on every run, with the `process_bundle` skill ids filled in. See "Process rules on demand". |
| `.pi/extensions/eversis-context-budget.ts` | [`assets/eversis-context-budget.ts`](./assets/eversis-context-budget.ts) | generator | Regenerated on every run. See "Context budget". |
| `.pi/extensions/eversis-review.ts` | [`assets/eversis-review.ts`](./assets/eversis-review.ts) | generator | Copied unchanged (plus the marker line) on every run. Registers the `eversis_independent_review` tool. See "Review in Pi". |
| `.pi/extensions/eversis-file-exclusions.ts` | [`assets/eversis-file-exclusions.ts`](./assets/eversis-file-exclusions.ts) | generator | Copied unchanged (plus the marker line) on every run. Enforces `<root>/.piignore` in Pi's tools. See "File exclusions". |
| `.pi/extensions/eversis-research-gate.ts` | [`assets/eversis-research-gate.ts`](./assets/eversis-research-gate.ts) | generator | Copied unchanged (plus the marker line) on every run. Blocks `edit` / `write` of a `docs/specs/` plan while the research gate of its task is open. See "Research gate". |
| `.piignore` | [`../../.piignore`](../../.piignore) | installer | Merged like `.cursorignore` / `.claudeignore` / `.opencodeignore` (`merge-ignore-triad.mjs`): your lines stay, the framework block is rebuilt on every run. See "File exclusions". |
| `.pi/settings.json` | [`assets/settings.json`](./assets/settings.json) | generator | **Seeded once** when absent (only `$schema`); consumer-owned afterwards, never overwritten or reported by `--check`. |
| `.pi/skills/eversis-*/` | `.ai/skills/eversis-*/` | installer | Framework skills mirror (50 today). |
| `.pi/eversis-state/` | process-rules extension, at runtime | extension | Active-plan pointer. Not generated; it ignores itself in git. See "Process rules on demand". |
| `.pi/mcp.json` | `templates/mcp.json` | installer | See "MCP". |

`fine-handoff` has `target: none`: Pi uses the mirrored framework skill `eversis-fine-handoff` instead of a second copy. Role-skill ids use the `eversis-rule-` prefix so they never collide with a mirrored framework skill (Pi keeps the first skill it discovers when two share a name); the generator fails if a role-skill id equals an `.ai/skills/eversis-*` directory name, or if its `name` exceeds 64 characters or `description` 1024.

## Markers and cleanup

Every generated file carries `GENERATED by adapters/pi/generate.mjs — do not edit; re-run the generator` (an HTML comment in Markdown, a `//` comment in the `.ts` extension). Orphan cleanup removes only marker-bearing `eversis-*.md` prompts and `eversis-rule-*` skills that the SSOT no longer produces. Hand-made files under `.pi/` that the generator does not target are never touched.

If a path the generator writes (`.pi/APPEND_SYSTEM.md`, `.pi/prompts/eversis-<id>.md`, `.pi/skills/eversis-rule-*/SKILL.md`, `.pi/extensions/eversis-process-rules.ts`, `.pi/extensions/eversis-context-budget.ts`, `.pi/extensions/eversis-review.ts`, `.pi/extensions/eversis-file-exclusions.ts`, `.pi/extensions/eversis-research-gate.ts`) already holds a hand-made regular file without the marker, a write run first copies it byte-identical to `<name>.pre-agent-collections.bak` in the same folder and prints `warning: backed up hand-made <path> to <backup path>` to stderr, then writes the generated file. If that backup already exists with different content, the copy goes to `<name>.pre-agent-collections.<YYYYMMDDTHHMMSS>.bak` instead (an identical backup is reused, so an older backup is never overwritten). Marker-bearing files and symlinks are replaced without a backup. `--check` only reports such a file as `drift:` and writes nothing. `.pi/settings.json` is seeded only and never overwritten. Same convention as the Claude adapter's `CLAUDE.md.pre-agent-collections.bak`.

## Pi-safe prompt bodies

- **Front matter** values are written as JSON-quoted strings. Pi's YAML parser rejects unquoted values containing `": "` and would silently drop those prompts.
- **`$` neutralisation:** Pi substitutes `$<digit>`, `$@`, `$ARGUMENTS` and `${…}` anywhere in a prompt and has no escape syntax. In SSOT body text the generator replaces each `$` that starts one of those patterns with `＄` (U+FF04, fullwidth dollar sign), so dollar amounts and shell snippets stay readable. Only the final `**User input for this run:** $ARGUMENTS` line stays live. The SSOT pointer line is left as-is, so a local-mode `${AGENT_COLLECTIONS_HOME}` pointer stays readable (Pi does not substitute that token).

## Project-stack overlay

When the target has `.cursor/rules/eversis-project-stack.mdc` **and** it differs from the framework template `templates/eversis-project-stack.example.mdc` **and** it carries none of the template placeholder markers (`<!-- TODO`, `replace with your product stack`), its body (front matter stripped) is appended to `.pi/APPEND_SYSTEM.md` as the consumer overlay. An absent file or an unedited seed is skipped with a one-line hint, so template placeholder text never becomes always-on. Customise that file, then re-run the sync to pick it up. Nothing else from the consumer is appended.

## Process rules on demand

Pi used to carry the process rules on every request, including a one-line question. Now a session without a command costs close to plain Pi, and a command still gets the full process.

**Always on, in every Pi session:** `.pi/APPEND_SYSTEM.md`, a small core of about 1,500 characters. It holds the hard limits, the line that runs lint, typecheck and tests after substantive code changes, one hard line that ticket work starts with `/eversis-implement <ticket>`, a pointer to the commands, and the project-stack overlay when you have one.

**Added only when active:** `.pi/extensions/eversis-process-rules.ts` adds five rule skills to the system prompt as one section, and keeps every skill in the skill listing: `eversis-rule-agent-core`, `eversis-rule-testing-and-terminal`, `eversis-rule-accessibility`, `eversis-rule-engineering-manager`, `eversis-rule-spec-driven-development`. The text is read at runtime from those skills' `SKILL.md`, so it has one source. When the rules are not active, the extension removes `eversis-*` entries from the listing. Your own skills stay listed, and `/skill:<name>` still works for every skill.

The rules turn on in two ways:

- **An `eversis-*` command.** Any of the 28 prompt commands turns them on from its first request, for the rest of that session. The state survives `--continue`, `/reload` and compaction. A new session starts without it. A command sent while the agent is busy starts the rules with the next run, and the notice says so.
- **An active plan.** When Pi edits or writes a `docs/specs/**/*.plan.md` file and the tool succeeds, the extension saves that path in `.pi/eversis-state/active-plan.json`. A new session starts with the rules on if that plan still has an open checkbox. The running session does not change, and a plan Pi never edited does not count. A plan with no open checkbox clears the pointer, and so does a session started where the plan file is absent, such as on another git branch; the rules then stay off until a command or a new plan edit. The notice names the plan and the file; delete that file if the work is abandoned.

`.pi/eversis-state/` ignores itself with its own `.gitignore`, so your `.gitignore` does not change. The extension writes only in that folder, and makes no network or shell calls. It refuses symlinks planted in that path, but the check is not atomic against another process running as the same user at the same moment. Pi deselect removes the folder.

**Exception to the Delivery Standard:** in Pi, the process runs only after a command or with an active plan. A plain request such as "implement PROJ-123" gets the hard limits and the quality checks, but not the research, plan and review gates. The only guard is the core's line telling the model to ask for `/eversis-implement` first, and a model can ignore it. Cursor and Claude Code keep their rules always on, so this applies to Pi alone. Start ticket work with the command.

**Domain knowledge:** `eversis-add-domain-knowledge` is a skill, not a prompt, so it is not one of the 28 commands, and asking in plain words may no longer find it because it is hidden from the listing. Run it with the exact command `/skill:eversis-add-domain-knowledge`. It does not turn the process rules on.

### Measured difference

System prompt as sent to the model, recorded by a stub model on Pi 1.5.0. Tokens are estimated as characters / 4.

| Request | Rules on every request (before) | Rules on demand (now) |
|---------|---:|---:|
| Session without a command | 42,902 chars (~10.7k tokens) | 4,556 chars (~1.1k tokens) |
| First request of `/eversis-implement` | 42,902 chars (~10.7k tokens) | 57,908 chars (~14.5k tokens) |

A session without a command is 89% smaller. A command run is 35% larger than before: it now carries the Engineering Manager and spec-driven rules as text, on top of the full listing.

Setup: the 50 framework skills, one consumer skill, no stack overlay, no `AGENTS.md`, and a project path of 90 characters. The listing holds each skill's absolute path, so a longer path costs more: research recorded 45,996 chars for the same "before" at a longer temp path. Your context file and overlay add to all of these numbers.

`adapters/pi/process-rules.integration.mjs` proves this on real Pi with that stub model, and fails if the section stops reaching the request. It skips when `pi` is not on PATH, and CI runs it on the pinned and latest Pi:

```bash
node --test adapters/pi/process-rules.integration.mjs
```

## Context budget

Pi can compact a long session, but Agent Collections wants compaction earlier, while the plan and its gates are still in view. The extension `.pi/extensions/eversis-context-budget.ts` compacts the session **once** when context use crosses a budget:

- **Budget:** `EVERSIS_CONTEXT_BUDGET_PERCENT` (integer 1–95); default **50**. Invalid values fall back to 50.
- **When:** on `turn_end`, when `ctx.getContextUsage().percent` reaches the budget and the previous known reading was below it or unknown (first reading, or right after a compaction). Readings that stay above the budget do not fire again. After a compaction the extension triggered, the next known reading only sets a new baseline and never fires, even when it is still over budget (a small context window whose retained context stays above the budget does not loop compaction + continuation every turn); the next compaction needs a fresh below → at/over crossing. An unknown → over-budget first reading still fires once (for example a resumed session that is already over budget).
- **Summary instructions** keep the active `docs/specs/**/*.plan.md` path (and research path), the current phase / task and its DoD state, the latest `CHECKPOINT:` / `RESUMED:` rows, any open human gate (never recorded as approved unless the human approved it), and the next step.
- **Continuation:** Pi's compaction aborts the running turn and does not resume it. When the crossing turn was **mid-task** (it had tool results), the extension sends **one** automatic message after compaction: resume the current plan task from the summary, re-read the plan file first, do not restart finished tasks, do not pass an open human gate, and — if there is no active plan — continue the interrupted task from the compaction summary. The message states it is automatic and not an approval of any gate. When the crossing turn was a **final turn** (no tool results: the agent finished, asked a question, or stopped at a gate), it compacts and shows a notice only — no unrequested run starts and nothing can be read as gate approval.

This is **Pi-only**. Cursor and Claude Code have no window-fill trigger: rule 14 of `eversis-orchestrating-implementation` (no window-fill trigger, a recorded framework decision) is unchanged.

The extension has no network access, file writes, or shell calls, and only an `import type` from `@earendil-works/pi-coding-agent` (no runtime dependency).

## Review in Pi

The Implement workflow wants code review in a context separate from the one that wrote the code: self-review is not verification (`eversis-orchestrating-implementation`, step 8). Cursor and Claude Code delegate review to a sub-agent. **Pi has no sub-agents**, so without help, when `/eversis-implement` reaches the Review stage, the same model in the same context reviews its own change. That review is weaker and is not independent.

### Automatic review in a separate Pi session

The extension `.pi/extensions/eversis-review.ts` registers one tool, `eversis_independent_review`. At the Review stage of an Implement run, and again after every blocker fix, the agent calls it with the ticket key (and the spec folder when known). The tool runs `/eversis-review <key> [<spec folder>]` in a **separate Pi session** in the same Pi process and returns that session's PASS / BLOCKER / SUGGESTION result. The agent goes on to Fine only when the result is PASS.

- **What the reviewer sees:** the review prompt, the spec folder path, and the repository through its own tools (it reads the research, plan and changed files itself). The process rules are on in that session.
- **What it does not see:** the implementing conversation. The session starts empty and keeps no session file.
- **Edit-restricted, not read-only:** the `edit` and `write` tools are removed, and `bash` commands that a short pattern list flags as writing (output redirects to a file, `rm`, `mv`, `cp`, `tee`, `sed -i`, git commands such as `commit` / `checkout` / `reset` / `push`, package installs) are blocked. `bash` still runs tests and read-only commands. The list is not a shell parser, so a determined command can still write.
- **Model:** the session uses the same model and thinking level as your session, with credentials from your Pi agent folder (login, `auth.json`, `models.json`). It loads no extensions except the process-rules and file-exclusions ones, so the review tool is not available inside it (no recursion), and the reviewer cannot read files that `.piignore` excludes (see "File exclusions"). Pi sends no `session_start` event to that session, so the search tools are not turned on there: the reviewer has `read` and `bash`, and its `bash` searches are filtered like the main session's.
- **Token cost:** each review is about one extra review run (the reviewer reads the plan, the changes and runs tests in its own context), and it repeats after each blocker fix. Pi shows a notice when it starts, and the result ends with a `Review usage: <in> in / <out> out tokens, <n> tool calls (separate session)` line.

**Limitation — models supplied by an extension:** a model that only a Pi extension supplies (`pi.registerProvider`) is not available to the clean session, because that session loads no other extensions. The tool then reports that the model is not available to a clean session and gives the fresh-session steps below. Models from login, `auth.json` or `models.json` work.

**When it cannot run:** on any failure (no model, a model not available to a clean session, a session error, an abort, an empty answer) the tool result says `Independent review did not run: <reason>.` and gives the fresh-session steps below. The result never carries the independent label, and a review the agent then does in the same session must start with the same-session label.

### Plan review in a separate Pi session

The same tool runs the plan review before the plan gate. The agent calls `eversis_independent_review` with `mode: "plan"`, the ticket key and the spec folder (required in plan mode). The tool runs `/eversis-review-plan <key> <spec folder>` in a separate Pi session of the same kind as the code review: it starts empty, has no `edit` or `write` tool, has the same `bash` guard, and loads the same two extensions. Without `mode` (or with `mode: "code"`) the tool runs the code review exactly as above.

- **Once per plan scope:** the agent calls plan mode once for a plan scope. It does not call it again after a blocker fix or after a change you ask for at the plan gate; it calls it again only when you ask for a new plan review, or for a new plan scope.
- **The main session saves the report:** the review session cannot write files, so it returns the full report text. The result starts with `Review context: separate Pi session (independent)` and ends with the `Review usage:` line, like a code review. The main session saves the text between those two lines, unchanged, as `<key>-<topic>.plan-review.md` next to the plan (a new block at the end when the file exists), appends `Dispositions`, and shows the label and usage lines at the plan gate.
- **When it cannot run:** the result says `Independent plan review did not run: <reason>.`, gives the fresh-session steps with `/eversis-review-plan <key> <spec folder>`, and never carries the independent label. A plan review the agent then does in the main session starts with `Review context: same session as planning (not independent)`.
- **Token cost:** one more clean Pi session per plan scope, with its own notice and usage line.
- **Contract:** the input (`key`, `specFolder`, `mode`), the result lines, the failure text and the `details` (`mode: "plan"` in plan mode only) are the take-over point for a later Pi runner of process roles, which must keep them unchanged.

### Review context labels

The generator makes this visible. Rules flagged `review_context_note: true` in [`rule-map.yaml`](./rule-map.yaml) (`eversis-engineering-manager`, `eversis-code-reviewer`) get a Pi host note at the top of their role skill. With it, every review result in Pi starts with one line:

- `Review context: separate Pi session (independent)` — the review ran through `eversis_independent_review`;
- `Review context: same session as implementation (not independent)` — the session that implemented or edited the change also reviewed it (for example after the tool reported a failure);
- `Review context: same session as planning (not independent)` — the planning session reviewed its own plan (only after plan mode reported that the plan review did not run);
- `Review context: fresh session (independent)` — a new session that did not implement it.

After a same-session review the result ends with the next step, and at Fine the QA comment draft repeats the `Review context:` line under **Automation & Technical Notes**.

**Fallback — get an independent review in a fresh session** (when the tool reports that the independent review did not run, or any time you want a review yourself):

1. Finish the Implement run (or stop it at Review).
2. Start a new Pi session in the project root (`pi`, or `/new` in an open session) — a clean context.
3. Run `/eversis-review PROJ-123`. With only the key, the reviewer looks for `docs/specs/proj-123/` first, then the single `docs/specs/proj-123-<topic>/` folder, and asks if more than one matches. To skip the lookup, add the path: `/eversis-review PROJ-123 docs/specs/proj-123-topic/`.
4. The result starts with `Review context: fresh session (independent)`.

Do not use `/fork`, `/clone` or `/tree` for this: they keep the earlier conversation, so the review would not be independent. The automatic review above does not use them either: its session starts empty. The note and the review extension are Pi-only: Cursor and Claude Code output is unchanged.

## File exclusions

Pi reads no ignore file of its own. The installer writes `.piignore` at the project root (gitignore syntax), the fourth sibling of `.cursorignore`, `.claudeignore` and `.opencodeignore`, and the extension `.pi/extensions/eversis-file-exclusions.ts` enforces it. The shared `# --- Agent Collections: secrets / build ---` section is identical line for line in all four framework files (a drift test in `scripts/lib/setup-agent-collections/merge-ignore-triad.test.mjs` enforces it); only the packaging section differs. With an area profile, the installer also writes the area excludes into `.piignore`. The extension re-reads `.piignore` when its modification time changes, so an edit applies on the next tool call. Without a `.piignore`, only the guard below applies.

- **Blocks (exact):** `read`, `edit`, `write`, and `grep` / `ls` with an explicit path, when the path is excluded. The reason names the rule and a better action (for example `npm ls <pkg>` for a lockfile, the source file for build output, asking the person for a secret value). It never contains file content.
- **Guard:** `edit` / `write` on `.piignore` or `.pi/extensions/eversis-*.ts` is always blocked, also through another case, a symlink or a hard link, and also without a `.piignore`. Only the person changes the list.
- **Filters:** `grep`, `find` and `ls` results drop lines whose path is excluded and end with `[N results hidden by .piignore]`. Hidden `grep` hits still count toward Pi's match limit.
- **Search tools on:** Pi's `grep`, `find` and `ls` tools are off by default. On `session_start` the extension adds them with `pi.setActiveTools()`, only when nobody chose the tools: a new session (`startup` or `new`) without messages, no `defaultTools` list at user or project level, no `--tools` / `-t`, `--exclude-tools` / `-xt`, `--no-tools` / `-nt` or `--no-builtin-tools` / `-nbt` on the command line, active built-in tools exactly `read`, `bash`, `edit`, `write`, and a `.piignore` with rules. It never removes a tool and adds nothing else; no settings file is written. Cost: about 560 tokens of tool definitions per request. Opt out with `{"defaultTools": ["-grep", "-find", "-ls"]}`; a person with an own list adds `"+grep", "+find", "+ls"`. Resumed, forked and reloaded sessions keep their tools, so an existing project gets the tools in a **new** session after the upgrade.
- **Search filter (`bash`):** the result of a call that holds a recursive `grep` / `egrep` / `fgrep` / `rgrep` / `ggrep`, `rg` or `git grep` (also inside `$( … )` or behind a wrapper such as `timeout`, `sudo`, `busybox` or `eval`) is judged line by line; a call without one is never touched. A call that only names a search tool (`rg --version`, `command -v rg`) and a command that cannot be read but holds a search word are judged too. No search is refused. A judged result shows only lines that name an allowed regular file and whose text stands in that file, bare allowed names and bounded counts, and fixed wording (empty lines, `--`, `Binary file … matches`, exact tool messages about an allowed path or a word of the command, Pi's status lines). Every other line is hidden and counted: `[N lines hidden by .piignore]` and `[M lines hidden: they could not be matched to an allowed file. …]`. When lines were hidden and the call held another command, a third notice says that its output and result are not shown, that the exit code may not be its own, and "Do not report its result from this call"; checks can be run again on their own, and a command that changes something must not be repeated before knowing whether it ran. A result stays raw only when every search is plainly written (known options and stages, plain redirects, no variable, wildcard, wrapper, `shellCommandPrefix`, `PATH` / `CDPATH` / `BASH_ENV` / `GREP_OPTIONS` / `RIPGREP_CONFIG_PATH` / `POSIXLY_CORRECT`, function, `alias`, `source` or `eval`) and prints nothing, prints only a count, or (for `grep` and `rg`) reaches no excluded file before and after the run. For `rg` and `git grep`, "nothing" and "count" also need hidden messages (`2>/dev/null`, or messages counted by `wc`; for `rg` also ignore files off), because they quote broken ignore and attributes files; so `rg x . | wc -l` (where it can reach an excluded file) and `git grep x | wc -l` lose their number. A call that writes files itself is never raw by reach, and files it changed prove nothing. On Windows a root with `..` behind a link or junction (`link/../src`) is never raw by reach, because Git Bash goes up from the link's target. Judging has fixed limits, among them 1.5 s of file lookups per result; lines after a limit are hidden. A cut judged result loses the path of Pi's full-output file. When planning or judging fails, every line of a command with a search word is hidden. The Pi guide lists the everyday forms that lose output.
- **PDF redirect:** a `read` (or explicit `grep` / `ls` path) of a PDF excluded only by the `*.pdf` class is blocked with a reason that points to the pdf-reader MCP: call `mcp__pdf_reader__outline` from codemode (found with `searchTools()`), then `mcp__pdf_reader__read` with `pages`, or `mcp__pdf_reader__search`. When no pdf-reader server is configured in the project `.pi/mcp.json` or the user-level Pi `mcp.json`, the reason asks the person to enable it (`--mcp-servers …,pdf-reader`). A PDF excluded by another rule (for example `dist/x.pdf`) gets the normal reason.
- **pdf-reader MCP check (exact):** reader servers are found by the name `pdf-reader` or the package `@sylphx/pdf-reader-mcp` / `@sylphx/anymd` in the project and user-level `mcp.json`. Tool names follow Pi's naming rule (`mcp__pdf_reader__<tool>`). For `outline`, `read`, `search` and `inspect`, every string argument except known non-path fields and `http(s)` URLs is checked like `read`: a PDF is allowed, an excluded path (`.env`, `dist/x.pdf`), a folder and a value with a glob character (`*`, `?`, `[`) are blocked. A `search` without `sources`, any other tool with a reader prefix, and Pi's resource tools (`read_mcp_resource`, `list_mcp_resources`, `list_mcp_resource_templates`) for a reader server are blocked. Calls from codemode are checked the same way.
- **Shell (heuristic):** a common read command (`cat`, `head`, `tail`, `less`, `more`, `sed` (except `sed -i` / `--in-place`, which writes and is not checked), `awk`, `rg`, `grep`, `base64`, `xxd`; PowerShell `Get-Content`, `gc`, `type`, `cat`, `Select-String`, `Format-Hex`; `-Path`, `-LiteralPath`, `-LP`, `-PSPath` and comma lists count as paths) with an excluded path argument is blocked. Package-manager, build and git commands are never blocked, but their lines are hidden when they share a call with a search that is filtered. `EVERSIS_FILE_EXCLUSIONS=warn` turns only this shell check into a notice; the exact blocks, the guard and the search filter stay on.
- **Review child:** the independent review session loads this extension too (see "Review in Pi").
- **Paths:** paths are normalized the way Pi does it (`@`, `~`, Unicode spaces, `file://`, Git Bash / WSL drive paths on Windows), and both the path as written and the path with symlinks followed are checked. Matching ignores case on macOS and Windows. On Windows, `\\?\` prefixes, NTFS stream suffixes (`.env::$DATA`), trailing dots and spaces, and 8.3 short names are handled.
- **Not covered:** paths outside the project root (for example `~/.aws/credentials` or `../other/.env`), which `.piignore` never matches, in the file tools or the shell check; the person's own `!` shell commands, MCP servers other than pdf-reader, a reader registered by another extension or installed under another package name, shell reads the heuristic misses (variables, globs such as `cat .env*`, `xargs`, `find -exec`, `bash -c`, aliases and functions, unknown wrappers, scripts and interpreters) and shell writes to `.piignore`, searches over a file list built by another command (`grep -n X $(find . -type f)`) or with a search tool named through a variable or a command (`$G -rn`, `$(echo grep)`), other search tools (`ag`, `ack`, `ugrep`, `zgrep`), `git show` / `git diff` / `git log -p`, all `powershell` results (`Select-String`, `findstr`; a `powershell` tool list also keeps the search tools off), copies of excluded files and search output saved by an earlier call, files a search creates and deletes again, Pi's full-output file of a cut search in the temporary folder, names and total counts of excluded files, live output in the terminal and RPC clients, hard links to ordinary excluded files, and a project that is not trusted (`.pi/extensions/` then does not load). In Claude Code and Cursor the pdf-reader MCP is not restricted by path at all. Removing `bash` closes the shell gaps only; Pi's `read` still opens paths outside the project root, so for those the only guarantee is running Pi in an isolated workspace, such as a container or VM without the secrets.

Tests (from the repository root): `node --test 'adapters/pi/*.test.mjs'` (unit tests, no Pi; the real `grep`, `rg` and `git grep` cases run in Git Bash on Windows and are skipped there without Git for Windows), `node --test adapters/pi/file-exclusions.win32.test.mjs` (real-filesystem cases, run on Windows; skipped elsewhere), and `node --test adapters/pi/file-exclusions.integration.mjs` (real Pi with a local stub model, no real model; the automated canary). The Pi guide on the website has the manual canary check, troubleshooting and how to limit shell access.

## Research gate

The extension `.pi/extensions/eversis-research-gate.ts` blocks Pi's `edit` and `write` tools on a plan while the research gate of its task is open. It follows the same rules as the Claude Code guard (see "Research gate guard" in [`../claude/README.md`](../claude/README.md)). Pi loads one TypeScript file per extension, so the file carries its own copy of the gate-state reader. Both readers run the same case table, [`../lib/gate-state-cases.json`](../lib/gate-state-cases.json), in their tests, and give the same block text.

- **Guarded plans:** an `edit` or `write` whose `path` has no raw `..` segment and points inside the project, under `docs/specs/`, at a name ending in `.plan.md`, directly in `docs/specs/` or in a task folder at any depth. The path is normalised the way Pi does it and resolved against the session folder; the project root and the target are taken by their real paths. On Windows the `docs/specs/` folder part ignores case; elsewhere matching is case-sensitive. The `.plan.md` suffix is case-sensitive on every platform, like the Claude Code guard, so a `*.PLAN.md` file is not guarded. Every other call is left alone.
- **Approved gate:** in the `## Human gates` section of the research file, the `Approve research…` item is struck through with `~~…~~` and, after the struck text, has a non-empty backtick quote or a non-empty double quote (`"…"`, `“…”`, `„…”` or `„…“`) on the gate line, or a backtick quote that opens on the gate line and closes on a later line of the same list item. Struck through with no quote stays open. The recommended form is ``1. ~~Approve research~~ — 2026-01-02 (`ok`)``. A research file with no `## Human gates` section or no research gate item has no gate.
- **Pairing (both layouts):** a plan in a task folder, `docs/specs/<task>/…/<name>.plan.md`, pairs with every `*.research.md` directly in `docs/specs/<task>/`. A plan directly in `docs/specs/`, `docs/specs/<stem>.plan.md`, pairs with research files directly in `docs/specs/` that have the same stem or the same task key. The task key is the lowercase leading match of `^[a-z][a-z0-9_]*-[0-9]+`, followed by the end of the stem, `-` or `.`, so `proj-1230` does not match `proj-123`. The layouts never mix. When several research files pair, the worst state wins.
- **Result:** no gate or an approved gate lets the call go ahead. An open gate, or a research file that cannot be read, blocks the call with a reason that names the research file and the gate line, says how a real approval is recorded and how the person (not the agent) can correct a wrong block. If the reader fails, the call is also blocked with the reason: Pi has no "ask" answer.
- **Limits:** the extension trusts `## Human gates`, which the agent can edit, so an approval the agent writes itself still passes. `bash` and `powershell` writes of a plan and MCP writes are not blocked. The Implement readiness block is not checked. A plan directly in `docs/specs/` whose name has no task key is not paired with a research file of an unrelated name (for example `notatki.plan.md` and `proj-123.research.md`). The extension runs only in a trusted project. The file-exclusions extension blocks `edit` / `write` on `.pi/extensions/eversis-*.ts`, so the agent cannot remove this file with Pi's file tools.

Tests: `node --test adapters/pi/research-gate.test.mjs` (no Pi).

## Generated skills

`.pi/skills/eversis-*/` is **not generated** by this script — the installer's shared `_link_agent_skills` (`scripts/lib/setup-agent-collections/link-framework.sh`) links (symlink) or copies one entry per `.ai/skills/eversis-*/` directory, the same contract as `.claude/skills/` and `.cursor/skills/`. Its stale-prune skips `eversis-rule-*` entries, which belong to this generator.

## MCP

The installer writes the `eversis-collections` server into `.pi/mcp.json` (`mcpServers` format, no `inputs`). Pi reads `.pi/mcp.json` only from the session folder (no walk-up to a parent folder), does not expand `${VAR}` in `command` / `args`, and spawns servers in the session folder without a shell. So the entry is a direct `docker` call, and Pi sessions must start in the project root:

- **Vendored** (copy / submodule): the same entry as vendored Claude Code in `.mcp.json` — `"command": "docker"`, `"args": ["compose", "-f", "vendor/agent-collections/docker-compose.yml", "run", "--rm", "-T", "eversis-collections"]`, `"env": {"CONSUMER_PROJECT_ROOT": "../.."}`. It is identical on Windows, macOS and Linux.
- **Local:** `docker compose -f <framework path>/docker-compose.yml run --rm -T eversis-collections`, with the resolved framework path in `-f` and the absolute project root in `env.CONSUMER_PROJECT_ROOT`. Pi expands `$` in `env`, so each `$` in the root is written as `$$`. In Git Bash on Windows both paths go through `cygpath -m` (`C:/...` form). `AGENT_COLLECTIONS_HOME` is not read at run time: re-run the installer after moving the framework. The file holds this machine's paths and should not be committed.

The entry was checked on Pi 1.5.0 and newer; Pi 1.4.0 was not checked.

Other selected catalog servers are copied as-is; the merge fails (as a Pi failure) if one still contains `${workspaceFolder}`, `${env:…}` or `CLAUDE_PROJECT_DIR` in `command` / `args`. Check the result with `pi mcp list`.

## Installer

- **Select:** `--agents=pi` (alone or with `cursor` / `claude`), the `pi — Pi coding agent (pi.dev)` checkbox, or numbered menu `6) Pi only` / `7) Cursor + Claude + Pi`.
- **Isolated stage:** generation, the skills mirror, deselect pruning and the `.pi/mcp.json` merge run as one Pi stage. A Pi failure prints a dedicated `pi` error with its cause, keeps the other agents' output, leaves `pi` out of `.agent-collections/install-selection.json`, shows `agent-collections setup completed with failures (pi)`, and exits 1 at the end. A Pi-only run exits 1 right after the failed stage.
- **Missing `pi` CLI:** summary warning only (`npm i -g @earendil-works/pi-coding-agent`); `.pi/` is still generated.
- **Deselect** (re-run with `--agents` without `pi`): removes framework-generated `.pi/APPEND_SYSTEM.md`, `.pi/prompts/eversis-*.md`, `.pi/skills/eversis-*` (framework skills — an entry that still matches the installer's recorded copy is removed without a backup; any other entry that is not an identical framework copy is first copied to `.pi/pre-agent-collections-backup/skills/` — and `eversis-rule-*` role skills), `.pi/extensions/eversis-context-budget.ts`, `.pi/extensions/eversis-process-rules.ts`, `.pi/extensions/eversis-review.ts`, `.pi/extensions/eversis-file-exclusions.ts`, `.pi/extensions/eversis-research-gate.ts` and `.pi/eversis-state/`, then the skills manifest `.agent-collections/pi-skills-mirror.json` (also when `.pi/` is already gone). `.pi/settings.json`, `.pi/mcp.json` and `.piignore` stay.
- **Upgrade:** `--upgrade` keeps `pi` selected when `.pi/APPEND_SYSTEM.md` carries the generator marker.
- **Hand-ported `.pi/` stops the run:** any run without `--agents` — `--upgrade` / `--sync`, and also a first install, a `--sync` without a record and a plain re-run (in an interactive terminal the agent wizard does not start) — exits 1 before writing anything when `pi` is not selected and `.pi/` holds a Pi setup the framework did not generate — a file with the legacy marker `GENERATED by scripts/gen-pi-adapter.mjs`, a `.pi/skills/eversis-*` entry (not `eversis-rule-*`), or a `.pi/prompts/eversis-*.md` without the generator marker. The message names both ways forward with your current agents, as commands you can paste in the project root: the installer path is project-relative when the installer is inside the project (for example `bash vendor/agent-collections/scripts/setup-agent-collections.sh`), `bash "$AGENT_COLLECTIONS_HOME/scripts/setup-agent-collections.sh"` when that variable names the framework that is running, and the quoted absolute path otherwise. When `install-selection.json` was loaded (`--upgrade`, or `--sync` with a record), the commands are `--upgrade --sync --agents …`. Otherwise they are `--sync --non-interactive --agents …`, repeating the `--mcp-servers`, `--profile`, `--vendor` and `--link-mode` you typed, with the agents of a valid record on disk (without `pi`) or `cursor`; when the record on disk is invalid, they leave out `--sync` and write a new record. A record on disk that lists `pi` in `agents`, but was not loaded, does not stop the run. Its `Found:` list shows the `.pi/skills/eversis-*` entries first, one line per skill. `--agents <current>,pi` migrates (the generator copies each hand-made file it replaces to `*.pre-agent-collections.bak`; `.pi/skills/eversis-*` entries are replaced by the mirror), `--agents <current>` keeps Pi out. In both paths a `.pi/skills/eversis-*` entry that still matches the content hash the installer recorded for it (see **Skills manifest** below) is the installer's own outdated copy and is replaced or removed with no backup and no warning. Every other entry that is not an identical framework copy — a real directory or regular file with no matching `.ai/skills/<name>`, or with different content (a hand-edited copy, or an outdated framework copy with no recorded hash) — is first copied to `.pi/pre-agent-collections-backup/skills/<name>` (an identical existing backup is reused; otherwise `<name>.<YYYYMMDDTHHMMSS>`), with the warning `Backed up .pi/skills/<name> to <path> (no matching framework skill)` or `… (differs from the framework skill)`. That folder is outside `.pi/skills/`, so Pi does not load it, and it never counts as a hand port or a legacy finding. After that explicit deselect, the log lists the hand-made `.pi/prompts/eversis-*.md` and legacy-marked files left in place, and the installer records the choice as `"deselectedAgents": ["pi"]` in `.agent-collections/install-selection.json` (only when Pi was in the record or `.pi/` held Pi content at the start of the run, and the Pi stage did not fail). A later `--upgrade` / `--sync` without `--agents` then does not stop: it removes only marker-bearing generated Pi files, never removes or backs up `.pi/skills/eversis-*` entries by name, and logs that the rest of `.pi/` is left in place because Pi was dropped earlier. Keep the files or delete them if Pi is no longer used. `--agents <current>,pi` still migrates and removes the field; a record without it (for example one written by an older installer) brings the stop back.
- **Legacy generator report:** every run warns (never stops, never deletes) when it finds `scripts/gen-pi-adapter.mjs`, `scripts/pi-rule-map.yaml`, `package.json` scripts named `sync:agents*` or whose command mentions `gen-pi-adapter` / `pi-rule-map`, or `.pi/` files with the legacy marker (`*.bak` copies excluded). The summary repeats the list and recounts the legacy-marked `.pi/` files after the Pi stage: `N .pi/ file(s) still carry the legacy marker …` with the current count, or, when Pi is selected, its stage succeeded and none are left, `N legacy-marked .pi/ file(s) were migrated` with where the old copies stay (`*.pre-agent-collections*.bak` files and `.pi/pre-agent-collections-backup/`). After an explicit Pi deselect that leaves none, no marker line is shown. Remove them: `setup-agent-collections.sh --upgrade --sync` replaces that generator, and its `sync:agents` script would otherwise undo the upgrade.
- **Skills mirror is a copy:** `.pi/skills/eversis-*` are always copied from `.ai/skills/`, whatever `--link-mode` says, so a tool that writes into `.pi/skills/` cannot change `vendor/agent-collections/` or the shared framework checkout. An existing symlinked mirror is replaced on the next run; re-run `--sync` to refresh the copies. `.claude/skills/` and `.cursor/skills/` still follow `--link-mode`, and the recorded `linkMode` is unchanged.
- **Skills manifest:** after each successful Pi stage the installer writes `.agent-collections/pi-skills-mirror.json`, with one SHA-256 content hash for each `.pi/skills/eversis-*` entry it copied (a file's bytes, or every file, folder and symlink in a skill folder; file mode and modification time are ignored). It is rewritten in full on each run, so skills that left the framework drop out. Before a later run replaces, stale-prunes or removes an entry, it compares the entry with that hash: a match is replaced or removed with no backup, and any other entry that is not an identical framework copy is still backed up to `.pi/pre-agent-collections-backup/skills/`. A missing, unreadable or invalid manifest (for example in a project set up by an older installer) means one upgrade with the old behaviour, which backs up outdated framework copies too; that upgrade then writes the manifest. The file sits outside `.pi/`, so Pi never loads it. It is not git-ignored: like `install-selection.json`, its content depends only on the framework version. A failed write is a warning, not a Pi failure; the next upgrade may then back up framework copies again. A Pi deselect removes it.

## Consumer project notes

- **Project trust:** Pi loads `.pi/` only after you grant project trust. Start `pi` in the project root and accept it. `AGENTS.md` / `CLAUDE.md` load without trust; nothing under `.pi/` does.
- **`/reload`:** after a re-sync, run `/reload` in an open Pi session to pick up regenerated files.
- **`APPEND_SYSTEM.md` replaces the user-level one:** a trusted project `.pi/APPEND_SYSTEM.md` replaces (does not combine with) `~/.pi/agent/APPEND_SYSTEM.md`. Move personal additions into the project overlay or a Pi skill.
- **Review the extensions before trusting:** once trusted, `.pi/extensions/eversis-context-budget.ts`, `.pi/extensions/eversis-process-rules.ts`, `.pi/extensions/eversis-review.ts`, `.pi/extensions/eversis-file-exclusions.ts` and `.pi/extensions/eversis-research-gate.ts` run inside Pi with your user privileges. They are short and dependency-free — read them first. The review extension imports Pi's own SDK (`@earendil-works/pi-coding-agent`, supplied by Pi when it loads the file) at runtime and starts a model session for each review; it still adds no npm dependencies.
- **TypeScript / ESLint:** each extension's `import type` from `@earendil-works/pi-coding-agent` does not resolve in a project that does not install Pi locally. Exclude `.pi/extensions/` from the consumer's `tsconfig` / ESLint config if their checks cover it.
- **Keep a root `AGENTS.md`:** Pi reads `AGENTS.md` or `CLAUDE.md` as its context file and prefers `AGENTS.md`. A `claude,pi` project without a root `AGENTS.md` loads the full generated `CLAUDE.md` (all seven rules) on every request, so the small core does not hold and sessions without a command stay expensive.
- **Not covered by this adapter:** subscription sign-in and model settings, further token-economy trimming, isolated workspace / sandbox.

## Load check

A new Pi release can stop loading part of the `.pi/` tree without an error you would notice (for example, it drops a prompt whose front matter it cannot parse). `scripts/pi-load-check.mjs` catches that. It uses the `pi` on your PATH:

1. Installs the framework for Pi into a temp project (`setup-agent-collections.sh --agents=pi`, non-interactive).
2. Starts `pi --mode rpc` in that project and asks for its command list (`get_commands`).
3. Runs Pi's own MCP config loader on `.pi/mcp.json`.

It fails (exit 1) when Pi exits non-zero or times out, writes to stderr (an extension that does not load), is missing a generated prompt or skill, reports an MCP `config:` error, or its MCP loader reports errors. Every problem is printed and named, for example the prompt Pi dropped. The report always starts with `Pi <version> (<label>)` and the prompt / skill counts. Exit 2 means a usage error, no `pi` on PATH, or an installer failure. A failed MCP server connection is printed as `info:` only. Pi's "Warning: No models available." block on stderr (with the indented lines after it) is expected, because the check runs without a model or provider keys, so it is printed as `info:`, not as a problem; any other stderr text still fails the check.

```bash
npm run pi:load-check
node scripts/pi-load-check.mjs --project /path/to/project   # check an existing project, skip the install
```

Other options: `--label <text>` (printed in the report; default `local`), `--settle-ms <n>` (wait for MCP notices after the response; default 5000), `--timeout-ms <n>` (default 60000), `--keep` (keep the temp dir and print its path). Tests: `node --test scripts/pi-load-check.test.mjs` (the integration tests run only when `pi` is on PATH).

- **Isolated, no credentials:** Pi runs with a temp `HOME` and only `PATH`, `HOME`, `TERM` and `NODE_NO_WARNINGS` in its environment, so no provider API key reaches it and no model is called. The check also compares your real `~/.pi/agent` before and after the run (`sessions/` and `install/` excluded) and fails if anything there changed.
- **Stub `docker` for the installer:** the installer needs `docker` for the MCP image step. The check puts a stub `docker` first on the installer's PATH that reports the image as already built, so no image is built and no real Docker is needed. `.pi/mcp.json` is written as usual.
- **Always-failing `docker` for Pi:** Pi gets a different stub `docker` that always exits 1, so no MCP container ever starts and the MCP server fails to connect the same way in CI and on a machine with Docker.
- **Other Pi sessions:** the home check can also report changes made by another Pi session that runs on the same machine at the same time. Close it, or re-run.

GitLab CI runs the check on the pinned Pi version for framework changes and on the latest Pi release weekly. Jobs, schedule setup and the pin-bump rule: [`scripts/README.md`](../../scripts/README.md) ("Pi load check in CI").

## Requirements

- Node.js 22+ (stdlib only; no npm install). The `node:test` suites (`node --test 'adapters/pi/*.test.mjs'`) import the `.ts` extension and need Node ≥ 22.18 (dev-only).
- Pi coding agent (`npm i -g @earendil-works/pi-coding-agent`) to use the generated tree. **Minimum Pi 1.5.0.** CI checks the pinned version (`PI_VERSION_PINNED`) and the latest release weekly (see "Load check").
- Run from the **repository root** (directory that contains `.ai/` and `adapters/`).
