# wHACKiest Brownie Challenge 1: delivery plan

This bundle contains the completed Part 1 foundation and Parts 2–6. In the supplied repository it overlays `tools/whackiest/` and `.github/workflows/`; the tool folder is outside pnpm workspace globs and adds no dependency to the Pengu runtime.

| Part | Feature | Status |
|---|---|---|
| 1 | Commit classification engine and CLI | Complete |
| 2 | Git hooks, review/edit/approve, split guidance | Complete |
| 3 | Repository analyzer | Complete |
| 4 | Personalized README generator | Complete |
| 5 | Reusable GitHub Action and example workflow | Complete |
| 6 | Optional LLM wording enhancement | Complete, opt-in |

## Part 1: Commit classification engine and CLI

- Defines all nine challenge prefixes and validates `<prefix>: <description>`.
- Reads staged diff data only; handles renames, binaries, deletions, unborn branches, paths with spaces/unicode/glob syntax, and invocation from subdirectories.
- Uses weighted path and added-line evidence; generated files and lockfiles do not sway classification.
- Reports `clear`, `mixed`, `ambiguous`, or `empty`; a branch name is only a tie-breaker when there is already category evidence.
- Suggests category-specific messages with a 72-character subject limit.

## Part 2: Git hooks and message review

- `pre-commit` displays the classification and records a short-lived staged-index fingerprint. `prepare-commit-msg` only acts when that pre-commit hook ran, so Git's `--no-verify` behavior does not accidentally prompt.
- Interactive terminals can accept, edit, select a category, split, or abort. Non-interactive shells only prefill the message and never wait for input.
- Mixed changes show category/file groups and safe split commands, then abort without changing the index or worktree.
- `commit-msg` validates custom messages. Git-generated merge/revert/fixup/squash messages pass. Amends are not re-prompted; unchanged prior messages are accepted.
- `install-hooks` and `install-hooks --uninstall` are repeat-safe. Pre-existing hooks are backed up, run before wHACKiest, and restored on uninstall.
- `git -c whack.skipHooks=true commit ...` or `WHACK_SKIP_HOOKS=1` bypasses all wHACKiest hooks. Git's `--no-verify` also works without invoking the prepare prompt because no pre-commit fingerprint is present.

## Part 3: Repository analyzer

Inspects bounded source paths and manifests for project shape, type, languages, frameworks, monorepo structure, commands, entry points, environment-variable names, and a problem statement file named with `problem`, `challenge`, `brief`, or `statement`. It does not read `.env` files or copy environment values. Build/dependency directories are excluded.

Verified shapes include Pengu's Tauri/React desktop pnpm monorepo, a web application, and an AI/ML repository fixture.

## Part 4: Personalized README generator

- Adds or updates only the managed section marked `<!-- whackiest:begin -->` / `<!-- whackiest:end -->`.
- Preserves all text outside that section and produces stable output on repeated runs.
- Uses available project evidence to choose desktop, AI/ML, fintech, web, library, or developer-tool sections. It omits unsupported categories and does not invent models, datasets, metrics, transaction features, or integrations.
- `readme --check` is read-only and exits nonzero when an update is needed.

## Part 5: GitHub Action

`action/` is a composite Node 20 Action that analyzes the checked-out repository, updates the managed README block, and can commit/push only `README.md`. The integration ZIP installs the sample at `.github/workflows/whackiest-personalized-readme.yml`; it watches source/manifests/problem statement paths and ignores README-only commits to prevent loops. `commit`, `push`, and `use_llm` can be configured independently.

## Part 6: Optional LLM enhancement

- Off by default; no key is required for hooks, analysis, deterministic README generation, or the Action.
- Explicit `--llm` or Action `use_llm: 'true'` is required.
- Uses configurable OpenAI-compatible Chat Completions endpoint/model settings. Sends derived file/category/manifest/problem summaries and generated README text only, never source files or raw diffs.
- Enforces the category prefix and subject length for commit wording and managed markers for README output. Missing configuration, network errors, or invalid responses fall back to deterministic output.

## Verification

`npm test` runs the full dependency-free suite: classification/convention/message/Git tests from Part 1 plus analyzer, hooks, README, Action, CLI, and LLM tests. The Action test generates and commits the README locally and verifies idempotence. A real remote push requires GitHub's workflow token and repository `contents: write` permission; the included workflow supplies those settings.

The tests and hook handlers have been run on Windows. Git for Windows' external `sh.exe` cannot start under this restricted Codex process because Windows returns `NtCreateDirectoryObject` access denied. For that reason the repository's Git hook wrapper was verified for install/uninstall and the Node hook handlers were exercised directly, but invoking those shell wrappers through an actual `git commit` and a remote `git push` could not be completed in this environment. The same workflow runs on GitHub's Ubuntu runner.

## Known limitations

- Commit category detection is deterministic heuristics. Ambiguous and mixed results are surfaced for review rather than hidden.
- The analyzer is bounded and manifest/path driven; an unusual framework or problem-statement filename may need a descriptive `package.json` or matching brief filename.
- The LLM adapter expects an OpenAI-compatible chat-completions response format; it is optional and failures fall back locally.
