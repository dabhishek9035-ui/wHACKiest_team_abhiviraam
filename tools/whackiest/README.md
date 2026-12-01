# wHACKiest Brownie Challenge 1 toolkit

This standalone Node.js tool implements all six planned parts of the Brownie Challenge against the supplied Pengu monorepo. It adds no Pengu runtime dependencies and stays outside the pnpm workspace globs. Deterministic mode runs offline; the optional LLM path is off unless explicitly requested.

Requires Node.js 18.18+ and Git. No install or build step is required.

## What is included

1. **Commit classification engine and CLI** — reads only staged changes, handles renames/binaries/deletions, ignores generated artifacts, classifies into all nine wHACKiest prefixes, and reports `clear`, `mixed`, `ambiguous`, or `empty` confidence.
2. **Git review hooks** — pre-commit summary, editable prepare-commit message, and final commit-message validation. Existing hooks are backed up and chained; install/uninstall can be repeated safely.
3. **Repository analyzer** — detects project type, languages, frameworks, monorepo shape, entry points, scripts, environment variable *names*, and a named problem statement. It never reads `.env` secret values.
4. **Personalized README generator** — creates category-specific sections and only updates the text between `<!-- whackiest:begin -->` and `<!-- whackiest:end -->`. Hand-written content outside those markers is retained; reruns are stable.
5. **Reusable GitHub Action** — maintains the README block after relevant changes and can commit/push it using the workflow token.
6. **Optional LLM enhancement** — uses a configured OpenAI-compatible chat endpoint only after an explicit `--llm` or Action input opt-in. It sends concise derived facts, never source files or raw diffs; invalid output or network failure falls back to deterministic content.

## CLI

The integration ZIP overlays `tools/whackiest/` and `.github/workflows/` directly onto the root of `wHACKiest_team_abhiviraam-main`. Run these commands from that repository root:

```sh
node tools/whackiest/bin/whack.mjs suggest --explain
node tools/whackiest/bin/whack.mjs suggest --json
node tools/whackiest/bin/whack.mjs validate "unbreak: resolve API timeout issue"
node tools/whackiest/bin/whack.mjs install-hooks
node tools/whackiest/bin/whack.mjs analyze --json
node tools/whackiest/bin/whack.mjs readme
node tools/whackiest/bin/whack.mjs readme --check
```

From the toolkit directory, `npm test` runs the dependency-free test suite. To remove only wHACKiest hooks and restore any hooks that were present before installation, run:

```sh
node bin/whack.mjs install-hooks --uninstall
```

### Hook behavior

- `pre-commit` shows the staged-change classification and records a short-lived, index-specific marker.
- `prepare-commit-msg` consumes that marker. In a terminal, it asks you to accept the suggestion, edit it, select a category, split a mixed change, or abort. It then opens the normal Git editor with the reviewed message. In non-interactive use it only prefills; it never prompts or waits.
- `commit-msg` enforces `<prefix>: <description>`. Git-generated merge, revert, fixup, and squash subjects pass. `-m` messages are still validated. Amends retain their existing message and do not re-prompt.
- When selecting **split**, the tool prints a per-category file plan and safe staging commands, then cancels the current commit. `git reset` in that plan only unstages; working files are left in place.
- `git commit --no-verify` skips Git's `pre-commit` and `commit-msg` hooks; Git itself still runs `prepare-commit-msg`. To skip the complete wHACKiest sequence, use `git -c whack.skipHooks=true commit ...`. Set `WHACK_SKIP_HOOKS=1` for a one-process bypass.
- Hooks can be installed twice without duplication. `--uninstall` removes wHACKiest wrappers and restores original hooks. The wrappers are POSIX shell scripts used by Git Bash on Windows; their Node.js payload works in PowerShell, Command Prompt, and Git Bash.

### Personalized README

Put the challenge brief in a root or nested Markdown/text file named with `problem`, `challenge`, `brief`, or `statement` (for example `PROBLEM_STATEMENT.md`). The analyzer uses the brief, README summary, manifests, source paths, entry points, scripts, and documented environment variable names. It skips `.env`, dependency folders, and build output.

The README keeps existing text and appends one managed block. Future runs replace only that block. Category-specific sections appear only when repository evidence supports them; absent models, datasets, metrics, transaction flows, or integrations are not fabricated.

### GitHub Action

The composite Action lives at `tools/whackiest/action/`. The integration ZIP places the sample workflow at `.github/workflows/whackiest-personalized-readme.yml`, so matching source, manifest, and problem statement pushes trigger it:

```yaml
permissions:
  contents: write
steps:
  - uses: actions/checkout@v4
  - uses: actions/setup-node@v4
    with:
      node-version: 20
  - uses: ./tools/whackiest/action
    with:
      commit: 'true'
      push: 'true'
      use_llm: 'false'
```

`commit` and `push` default to true. Set either false for review-only generation or a local commit. The workflow watches source/manifests/problem statement paths, not README-only updates, so its own commit does not start a loop. GitHub Actions must allow the workflow token to write repository contents; branch protection can require a PR instead of direct pushes.

To call the composite action from another repository, publish/tag this repository and change `uses` to `<owner>/<repo>/tools/whackiest/action@<tag>`.

### Opt-in LLM

The deterministic path is always the default. To request optional wording refinement, configure an OpenAI-compatible Chat Completions endpoint and explicitly pass `--llm`:

```powershell
$env:WHACK_LLM_ENDPOINT = 'https://your-provider.example/v1/chat/completions'
$env:WHACK_LLM_API_KEY = 'your-local-secret'
$env:WHACK_LLM_MODEL = 'your-model'
node tools/whackiest/bin/whack.mjs suggest --llm
node tools/whackiest/bin/whack.mjs readme --llm
```

For the Action, set `use_llm: 'true'` and provide the three variables as step environment values backed by repository secrets. Never write API keys to workflow files. If configuration is incomplete, a request fails, or output violates the required prefix/README markers, the deterministic result is used.

## Tests

```sh
npm test
```

The tests cover Part 1 classification and real Git staging behavior, hook install/uninstall and message validation, project-type analysis, README preservation/idempotence, Action generation/commit behavior, and LLM opt-in/fallback validation. A real GitHub push requires the workflow token and repository `contents: write` permission.
