// Reads the staged changes of a repository. Pure plumbing: no classification here.

import { execFileSync } from 'node:child_process';
import { isIgnored } from './rules.mjs';

/** Files whose diffs are not read at all: too large to be worth inspecting. */
const MAX_LINES_FOR_PATCH = 20000;
/** At most this many files get their diff text read (largest first). */
const MAX_PATCH_FILES = 60;
/** Cap on the added text kept per file. */
const MAX_ADDED_CHARS = 50000;

export class GitError extends Error {}

function git(args, cwd) {
  try {
    return execFileSync('git', ['-c', 'core.quotepath=off', ...args], {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    if (error.code === 'ENOENT') throw new GitError('git was not found on PATH.');
    const detail = String(error.stderr ?? error.message).trim();
    throw new GitError(`git ${args.join(' ')} failed: ${detail}`);
  }
}

export function repositoryRoot(cwd = process.cwd()) {
  return git(['rev-parse', '--show-toplevel'], cwd).trim();
}

/** Current branch name, or null when HEAD is detached. Works before the first commit. */
export function currentBranch(root) {
  try {
    return git(['symbolic-ref', '--short', '-q', 'HEAD'], root).trim() || null;
  } catch {
    return null;
  }
}

/** `git diff --cached --name-status -z -M` -> [{status, path, oldPath?}] */
function parseNameStatus(output) {
  const tokens = output.split('\0');
  const entries = [];
  for (let i = 0; i < tokens.length && tokens[i] !== ''; ) {
    const status = tokens[i][0];
    if (status === 'R' || status === 'C') {
      entries.push({ status, oldPath: tokens[i + 1], path: tokens[i + 2] });
      i += 3;
    } else {
      entries.push({ status: status === 'T' ? 'M' : status, path: tokens[i + 1] });
      i += 2;
    }
  }
  return entries;
}

/** `git diff --cached --numstat -z -M` -> Map<path, {added, removed, binary}> */
function parseNumstat(output) {
  const tokens = output.split('\0');
  const counts = new Map();
  for (let i = 0; i < tokens.length && tokens[i] !== ''; ) {
    const match = /^(\d+|-)\t(\d+|-)\t(.*)$/.exec(tokens[i]);
    if (!match) {
      i++;
      continue;
    }
    const [, added, removed, inlinePath] = match;
    const binary = added === '-';
    const entry = { added: binary ? 0 : Number(added), removed: binary ? 0 : Number(removed), binary };
    if (inlinePath === '') {
      counts.set(tokens[i + 2], entry); // rename or copy: old path, then new path
      i += 3;
    } else {
      counts.set(inlinePath, entry);
      i++;
    }
  }
  return counts;
}

/** Added lines of a -U0 diff. Only lines after the first hunk header are content. */
function extractAddedText(patch) {
  const lines = patch.split('\n');
  const start = lines.findIndex((line) => line.startsWith('@@'));
  if (start === -1) return '';
  const added = [];
  for (const line of lines.slice(start)) {
    if (line.startsWith('+')) added.push(line.slice(1));
  }
  return added.join('\n').slice(0, MAX_ADDED_CHARS);
}

function readAddedText(root, file) {
  const paths = file.oldPath ? [file.oldPath, file.path] : [file.path];
  const patch = git(
    ['--literal-pathspecs', 'diff', '--cached', '-M', '-U0', '--no-color', '--no-ext-diff', '--no-textconv', '--', ...paths],
    root,
  );
  return extractAddedText(patch);
}

/**
 * @param {{cwd?: string}} [options]
 * @returns {{root: string, branch: string|null, files: import('./rules.mjs').StagedFile[]}}
 */
export function readStagedChanges({ cwd = process.cwd() } = {}) {
  const root = repositoryRoot(cwd);
  const diffArgs = ['diff', '--cached', '-M', '--no-ext-diff', '--no-textconv', '-z'];

  const statuses = parseNameStatus(git([...diffArgs, '--name-status'], root));
  const counts = parseNumstat(git([...diffArgs, '--numstat'], root));

  const files = statuses.map((entry) => ({
    ...entry,
    added: 0,
    removed: 0,
    binary: false,
    ...counts.get(entry.path),
  }));

  const inspectable = files
    .filter((f) => f.status !== 'D' && !f.binary && !isIgnored(f.path) && f.added + f.removed <= MAX_LINES_FOR_PATCH)
    .sort((a, b) => b.added + b.removed - (a.added + a.removed))
    .slice(0, MAX_PATCH_FILES);
  for (const file of inspectable) file.addedText = readAddedText(root, file);

  return { root, branch: currentBranch(root), files };
}
