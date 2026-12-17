# scripts/

Consumer install / upgrade entry for **Agent Collections**.

| Path | Role |
|------|------|
| `setup-agent-collections.sh` | Main installer CLI (local / submodule / copy) |
| `setup-agent-collections.test.sh` | Non-interactive smoke test |
| `lib/setup-agent-collections/` | Shared bash/node helpers |
| `release-to-master.sh` | Publish `develop` to `master` by copying core commits (`--snapshot`: one filtered snapshot; maintainers) |
| `release-master.mjs` | Guided wrapper around `release-to-master.sh` (`npm run release:master`; also creates and pushes the `vX.Y.Z` tags; see below) |
| `release-master.test.mjs` | Tests for the guided release and its tag step (`node --test scripts/release-master.test.mjs`; runs locally, not in CI) |
| `release-version.mjs` | Version step on `develop`: moves `[Unreleased]` to a dated version, bumps `package.json`, commits `chore(release): X.Y.Z` (`npm run release:version`; see below) |
| `release-version.test.mjs` | Tests for the version step (`node --test scripts/release-version.test.mjs`; runs locally, not in CI) |
| `release-to-master.test.sh` | Tests for the release script and `.githooks/pre-commit` |
| `lib/release-paths.sh` | Reads `.release-exclude` (work-only paths) for the release script and hook |
| `lib/git-bash.mjs` | Finds Git Bash on Windows for `release-master.mjs` and `pi-load-check.mjs` (see "Git Bash on Windows" below) |
| `check-release-tree.sh` | Fails when a commit carries `.release-exclude` paths (CI guard for `master`) |
| `pi-load-check.mjs` | Pi load check: installs the framework for Pi into a temp project and fails when Pi does not load a generated prompt, skill or extension, or reports a `.pi/mcp.json` config error (`npm run pi:load-check`; details in [`adapters/pi/README.md`](../adapters/pi/README.md) "Load check") |
| `pi-load-check.test.mjs` | Tests for the Pi load check (`node --test scripts/pi-load-check.test.mjs`; integration tests need `pi` on PATH) |
| `sync-changelog.mjs` | Writes `website/src/pages/changelog.md` from `CHANGELOG.md` (`npm run website:changelog:sync`; `--check` = `npm run website:changelog:check`) |
| `check-docs-diagrams.mjs` | Fails when a `.md`/`.mdx` file under `website/docs`, `website/blog` or `website/src` has a ```` ```mermaid ```` code fence (every docs site diagram uses Pele); prints `path:line` and how to use `PeleDiagram` (`npm run website:diagrams:check`; also run by the site build; `--root <dir>` scans another tree) |
| `check-docs-diagrams.test.mjs` | Tests for the docs diagrams check (`node --test scripts/check-docs-diagrams.test.mjs`) |
| `validate-spec-artifacts.mjs` | Checks that a `*.research.md` or `*.plan.md` follows the framework template (`node scripts/validate-spec-artifacts.mjs <file>...`; also run by the Claude Code spec artifact hook) |
| `validate-spec-artifacts.test.mjs` | Tests for the spec artifact validator |

## Branches and releases (framework repository)

- **`develop`** is the working branch. It also tracks work-only material: `docs/specs/`, `docs/context/<project>/`, `docs/reports/`, `docs/plans/`, `docs/decisions/` entries (full list: [`.release-exclude`](../.release-exclude)).
- **`master`** is production and carries only the framework core (consumers vendor it). It is **never merged** from `develop`.
- **Version:** before a release that should carry a version, run on `develop`

  ```bash
  npm run release:version -- --dry-run   # show the version, the tag and the CHANGELOG change; write nothing
  npm run release:version                # or: npm run release:version -- X.Y.Z
  git push origin develop
  ```

  (or `node scripts/release-version.mjs [X.Y.Z] [--dry-run] [--yes]`). It moves the `## [Unreleased]` entries of `CHANGELOG.md` under `## [X.Y.Z] — YYYY-MM-DD` (local date) with a new empty `## [Unreleased]` above them, sets the root `package.json` `version`, regenerates `website/src/pages/changelog.md`, shows the result, asks, and commits `chore(release): X.Y.Z` with exactly those three files. `--dry-run` stops after showing the change; `--yes` skips the one question before the commit (every refusal still applies). Without a terminal and without `--yes` it refuses before writing anything. On every stop after the writes and before the commit (answer "no", Ctrl-C, a failed site changelog sync, a failed commit) the three files get their previous content back and the script prints `release-version: stopped — CHANGELOG.md, package.json and website/src/pages/changelog.md restored.`
  - **Last version:** the highest of the top `## [X.Y.Z]` heading in `CHANGELOG.md`, the root `package.json` version and the plain `vX.Y.Z` tags, local and on `origin` (`0.0.0` when there is none). With no `origin` remote only local tags are checked (a note says so); when `origin` exists but `git ls-remote` fails, the script stops.
  - **Proposal:** without a version argument it proposes one. When `[Unreleased]` has a `### Migration` or `### Removed` heading or the word "breaking" ("non-breaking" and "nonbreaking" do not count): minor while the last version is `0.x`, major from `1.x` on. Otherwise: patch. A given version is never replaced by the proposal.
  - **Refusals (exit 1, nothing written):** on `master` or a detached HEAD (any other branch than `develop` only gets a note); uncommitted changes in `CHANGELOG.md`, `package.json` or `website/src/pages/changelog.md` (named); no `## [Unreleased]` heading; an `[Unreleased]` with nothing besides `###` headings and blank lines; a given version that is not plain `X.Y.Z` (no `v`, no pre-release); tag `vX.Y.Z` that already exists (says locally or on `origin`); a version not greater than the last one (names the last version and where it came from).

  The version commit is an ordinary core commit, so the release below copies it to `master` like any other.
- **Release:** from any branch except `master`, run

  ```bash
  bash scripts/release-to-master.sh --dry-run   # preview: one "copy" or "skip" line per commit
  bash scripts/release-to-master.sh             # copy the new core commits to local master
  git push origin master
  ```

  Guided alternative (run from `develop`; refuses to run on `master`): `npm run release:master` (or `node scripts/release-master.mjs`, with `--dry-run`, `--yes`, `--verbose`, `--snapshot`, `--allow-diverged`). It fetches `origin`, stops when local `develop` or `master` differs from `origin`, shows the dry run, then asks before writing to `master` and before `git push origin master`. In copy mode the dry run is short: every `copy` line, plus one `skipped N commit(s): …` line with the count per reason (for example `68 work-only, 2 already on master`) in place of the `skip` lines; `npm run release:master -- --verbose` shows the full list. After the confirm the list is not repeated: only the status lines of `release-to-master.sh` (`… is now …`, `Review:`, `Publish:`) follow, then `git log --stat` of the commits written. Stops and errors are always shown in full. `--verbose` is not passed to `release-to-master.sh` and does not change the snapshot diff.

  **Version tags.** When the release carries `chore(release): X.Y.Z` commits, the guided release also makes the annotated tag `vX.Y.Z` (message `Agent Collections X.Y.Z`):
  - **Check before writing:** right after the dry run, and before the first question, each version in the release is checked locally and on `origin` (`git ls-remote`). In copy mode an existing `vX.Y.Z` stops the run with nothing written. In snapshot mode versions that already have a tag are left out; this is not a stop. When `origin` cannot be read, the run stops in both modes. `--dry-run` shows the same stop, or `release-master: would tag vX.Y.Z on the copy of <short>` (`on the new snapshot commit` with `--snapshot`).
  - **Tag and push:** only after `git push origin master` succeeded, for each version commit the script checks the tag again, asks `Create annotated tag vX.Y.Z on <short>?` (`git tag -a` on the copy whose `(cherry picked from commit …)` line names the `develop` commit), then asks `Push tag vX.Y.Z to origin?` (`git push origin refs/tags/vX.Y.Z`). `--yes` answers both. When the second check finds the tag, or `git ls-remote` fails at that check, the script stops, says `master` is already pushed and prints the commands below.
  - **Snapshot mode:** the new snapshot commit gets the tag of the highest version commit on `develop` since the previous snapshot whose tag does not exist yet; a note names any other untagged versions, which stay untagged. Versions that already have a tag are left out. The tag is offered only when that version is higher than every existing `vX.Y.Z` tag, local or on `origin`, so the newest `master` commit never carries a lower version than an existing tag. Otherwise no tag is offered: a note names the blocking tag and prints the manual tag commands (in `--dry-run` with a `<new snapshot commit>` placeholder; in a real run once before the confirm with a `<sha of the new 'master' commit>` placeholder, and again after the release commit is written with the snapshot sha), and no reminder is printed.
  - **Reminder:** when the release has no version commit but `[Unreleased]` in `develop`'s `CHANGELOG.md` has entries, the script prints `release-master: reminder: …` naming `npm run release:version`. It never stops the release.
  - **Declined steps:** when you answer "no" to the `master` push or to a tag question, the script prints the commands to finish by hand.

  **Git Bash on Windows.** On Windows, `release-master.mjs` and `pi-load-check.mjs` run their bash scripts in Git Bash found at fixed locations, in this order: `CLAUDE_CODE_GIT_BASH_PATH`, the usual Git for Windows folders, then next to `git.exe` on `PATH`. They never use `bash` from `PATH`, which is often the WSL relay and runs the default WSL distro instead of Git Bash. Without Git for Windows they stop with a message that Git for Windows (Git Bash) is required and that `CLAUDE_CODE_GIT_BASH_PATH` can point to `bash.exe`. On macOS / Linux both still run `bash`.

  **Cadence.** Every release to `master` whose copied commits add user-visible `[Unreleased]` entries gets a version: run `npm run release:version` first. Releases with internal changes only may go without one.

  **Manual tag (recovery).** When a version commit reached `master` without its tag, tag the copy on `master` and push it:

  ```bash
  git tag -a vX.Y.Z -m "Agent Collections X.Y.Z" <sha>
  git push origin refs/tags/vX.Y.Z
  ```

  **Copy mode (default).** The script copies each core commit of `develop` to `master` as its own commit, in `develop` order, like `git cherry-pick -x`: same author and author date, and the message ends with `(cherry picked from commit <full sha>)`. You are the committer. It needs git 2.40 or later.
  - **Base:** the latest `release: develop@<sha>` commit on `master`. Its body line `Snapshot of develop <full sha>` says which `develop` commit it covers. Only commits after that one are looked at.
  - **Already released:** commits on `master` after the base that carry the `(cherry picked from commit …)` line. They are not copied again, so a second run prints `nothing to release`.
  - **Skipped:** commits that change only `.release-exclude` paths (`skip (work-only)`), empty commits (`skip (empty)`), and commits whose change is already on `master` (`skip (already on master)`).
  - **Stops (nothing written, the commit is named):** a commit that mixes core and work-only paths, a merge commit, a commit that does not apply cleanly, a commit on `master` after the base without the cherry-pick line (a hotfix made only on `master`), no `release:` base on `master`, or a final tree that differs from `develop` without the work-only paths (post-check). Deletions and renames are copied like any other change.

  **Snapshot mode (`--snapshot`, repair).** Copies the whole `develop` tree, removes the `.release-exclude` paths, and commits it on top of `master` (single parent) as one `release: develop@<sha>` commit. Use it once to create the first base, and to recover from any stop above; the new commit becomes the next base. It stops when `master` has commits that are neither releases nor in `develop` (copied commits count as releases); bring them into `develop`, or pass `--snapshot --allow-diverged` to overwrite them. `--allow-diverged` without `--snapshot` is refused.
- **Guard:** enable the hook once per clone with `git config core.hooksPath .githooks`. On `master`/`main` it rejects commits that stage `.release-exclude` paths (READMEs stay allowed). On every other branch it rejects a commit that mixes work-only and core paths: commit the core first, then `docs(ac-n)`, then `docs(context)`. For a deliberate exception use `ALLOW_MIXED_COMMIT=1 git commit …` (it does not lift the `master` block); `git commit --no-verify` bypasses all hooks. Renames count as a deletion of the old path plus an addition of the new one, so moving a file between core and work-only paths (either way) is a mixed commit. Known gaps: the hook checks only what is staged in each `git commit` call. It does not check `git commit --amend` fully (it sees only the newly staged changes, not the files already in the commit being amended), and it does not run for a clean `git rebase`, `git revert`, `git cherry-pick` or a plain `git merge`, because git runs no pre-commit hook for those. While a merge is in progress — one that stopped on conflicts, or one started with `git merge --no-commit` (even with no conflict) — finishing it with `git commit` or `git merge --continue` runs the hook, but the mixed check is skipped on purpose (a merge commit's diff against the first parent mixes both groups); the `master` block still applies. A `revert` or `cherry-pick` that stops on conflicts and is then finished with `git commit` or `--continue` does run the hook, including the mixed check. `git merge --squash` followed by `git commit` leaves no merge in progress, so the mixed check runs as for a normal commit: squashing a branch that has both core and work-only commits is rejected. For a deliberate squash use `ALLOW_MIXED_COMMIT=1 git commit …`.
- **CI guard:** `.gitlab-ci.yml` runs `scripts/check-release-tree.sh` on every `master` pipeline and fails it when work-only paths are present (e.g. a push made without the hook). It detects and alerts; it cannot reject the push. It prints a note when the commit is neither a `release:` snapshot nor a copied commit. To clean up, make sure the change is on `develop`, then release with `--snapshot --allow-diverged`.
- **Branch protection (GitLab):** protect only `master` — *Allowed to merge: No one*, *Allowed to push and merge: Maintainers*, *Allowed to force push: off*.

## Pi load check in CI

`.gitlab-ci.yml` has a `verify` stage with two jobs. Each runs in the `node:22` image. It first installs the Debian `ripgrep` package with apt (`apt-get update -qq`, then `apt-get install -y -qq --no-install-recommends ripgrep`), so the search filter tests that call the real `rg` run instead of skipping. Then it installs Pi (`npm install -g --ignore-scripts`). The job log shows the Node, `rg` and Pi versions. After that the job runs six steps in this order: `node --test scripts/pi-load-check.test.mjs`, `node scripts/pi-load-check.mjs`, the Pi adapter unit tests (`node --test 'adapters/pi/*.test.mjs'`, which need Node 22.18 or later), `node --test 'adapters/lib/*.test.mjs'`, `node --test adapters/pi/process-rules.integration.mjs` and `node --test adapters/pi/file-exclusions.integration.mjs`. The process rules integration test starts Pi with a local stub model, no keys and a temp `HOME`, and fails when the process rules section does not reach the request (Pi adds the process rules on demand, only after a command or with an active plan). The file exclusions integration test starts Pi with a local stub model and fails when an excluded file or a `.piignore` write gets through; with `rg` installed it also calls Pi's built-in `grep` tool. The job log starts the report with `Pi <version> (pinned)` or `Pi <version> (latest)`.

- **`pi-load-check:pinned`** runs Pi `PI_VERSION_PINNED` (now `1.7.0`) on merge requests and on `develop` pushes that change a watched path: `adapters/pi/**`, `adapters/lib/**`, `.ai/prompts/**`, `.ai/skills/**`, `.ai/rules/**`, `adapters/sync.mjs`, `scripts/setup-agent-collections.sh`, `scripts/lib/setup-agent-collections/**`, `templates/mcp.json`, `scripts/pi-load-check*.mjs`, `package.json`, `.gitlab-ci.yml`, `.cursorignore`, `.claudeignore`, `.opencodeignore`, `.piignore`.
- **`pi-load-check:latest`** runs the latest Pi release in scheduled pipelines and when someone with Developer access or higher starts a pipeline from the web UI (**Build → Pipelines → Run pipeline**). The job has no secrets or write tokens.

**Weekly schedule (one-time setup, Maintainer):** in GitLab, open **CI/CD → Schedules** (newer versions: **Build → Pipeline schedules**) and create a weekly schedule with target branch **`develop`**. Never target `master`: its pipeline runs the release guard. GitLab e-mails the schedule owner when the run fails.

**Bumping the pin:** after a passing `latest` run on a newer Pi, bump `PI_VERSION_PINNED` in `.gitlab-ci.yml` and the tested range in `adapters/pi/README.md` (Requirements) and `website/docs/getting-started/installation.mdx` (Pi section) in a separate MR. When the `latest` run fails, keep the pin and fix the framework (or report the Pi issue) first.

## Quick start

From a **consumer** git repo (not this framework tree):

```bash
export AGENT_COLLECTIONS_HOME=/path/to/agent-collections
bash "$AGENT_COLLECTIONS_HOME/scripts/setup-agent-collections.sh" \
  --build-mcp --non-interactive \
  --agents=cursor \
  --mcp-servers=eversis-collections \
  --profile=fullstack
```

Or without relying on env expansion:

```bash
bash /path/to/agent-collections/scripts/setup-agent-collections.sh \
  --collections-home /path/to/agent-collections \
  --non-interactive --agents=cursor --mcp-servers=eversis-collections \
  --profile=fullstack
```

TASK / team default vendor mode: **`--vendor submodule`**. After clone, teammates run `git submodule update --init --recursive`. `--upgrade --sync` does not generally move the pin. Only when the launched installer would pass something the pinned `adapters/sync.mjs` does not accept (the `--framework-prefix` flag, or the `pi` agent when selected), it moves a clean submodule to the installer's commit, or stops with recovery git commands when the submodule has local changes. To move the pin yourself, see section [Keeping a team submodule pin in sync](../website/docs/getting-started/installation.mdx#keeping-a-team-submodule-pin-in-sync) of the installation guide.

See root [README.md](../README.md) for modes, upgrade (`--upgrade`), selection schema (`.agent-collections/`), and **deselection / recovery** (MCP prune, Claude surface cleanup, slash-command orphans).

## Health check (`--doctor`)

From the consumer project (or with `--target DIR`):

```bash
bash "$AGENT_COLLECTIONS_HOME/scripts/setup-agent-collections.sh" --doctor
```

`--doctor` checks an existing install and changes nothing: it never clones, fetches, links, syncs or writes. It prints one line per check, and every check runs even when an earlier one fails (only an unreadable `--target` stops it):

- **Node** — the version first on `PATH` (Node 22 or newer passes, 18–21 gives a warning, older fails). With an unusable Node, the checks that need Node are skipped with a line saying so.
- **Framework home** — read from the recorded vendor mode in `.agent-collections/install-selection.json` (submodule/copy → `vendor/agent-collections`, local → `.agent-collections/framework-home.txt`); with no record, `vendor/agent-collections`, then `framework-home.txt`, then the installer's own checkout.
- **Agents** — from `--agents`, else the record, else the skills mirrors present on disk.
- **Claude / Cursor skills mirrors** — every `.ai/skills/eversis-*` package has a readable `SKILL.md` in `.claude/skills/` / `.cursor/skills/`.
- **Claude hook** (Claude selected) — the two framework entries in `.claude/settings.json` that run the launcher (a `PreToolUse` entry whose matcher matches `Bash`, and a `PostToolUse` entry whose matcher includes `Bash`, so spec artifacts changed by shell commands are checked too), the launcher `.claude/hooks/eversis-validate-spec.cjs`, and its `--self-test` (which proves the spec artifact validator can be found and runs). A failing entry line names what is missing: `missing PreToolUse entry`, `missing PostToolUse entry`, or `PostToolUse matcher without Bash` (an older install with the single `Write|Edit|MultiEdit` entry; `--upgrade --sync` adds the Bash check). With an unusable Node the entry check falls back to a text match on the launcher path.
- **Claude research gate guard** (Claude selected) — two lines. `Claude research gate guard entry` passes when a `PreToolUse` entry in `.claude/settings.json` whose matcher covers both `Write` and `Edit` (or is `*` or empty) runs `.claude/hooks/eversis-research-gate-guard.cjs`. A failing line names the problem: `missing PreToolUse entry` or `PreToolUse matcher without Write and Edit`. With an unusable Node it falls back to a text match on the launcher path. `Claude research gate guard self-test` runs the guard's `--self-test`, which loads the gate-state reader next to it and checks fixed cases (task folders and plans directly in `docs/specs/`) in its own temp folder; it reads and writes nothing in the project. It is needed because a missing guard, a missing reader or an exit code other than 2 does not block a plan write in Claude Code. Without the entry, plans are not protected. The guard trusts the research file's `## Human gates` section, which the agent can edit; see "Research gate guard" in [`adapters/claude/README.md`](../adapters/claude/README.md).

Exit 0 when every check passes, 1 otherwise. Each failing line names the problem and a fix (usually `--upgrade --sync`).
