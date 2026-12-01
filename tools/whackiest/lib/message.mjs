// Turns "category + changed files" into "<prefix>: <description>".
// The subject comes from what changed (file and directory names), the verb
// from the category and from whether files were added, edited, moved or removed.

import { MAX_SUBJECT_LENGTH } from './convention.mjs';
import { normalizePath } from './rules.mjs';

/** Directories that say nothing about what the code is for. */
const GENERIC_DIRECTORIES = new Set([
  'src', 'lib', 'app', 'source', 'internal', 'pkg', 'dist',
  'test', 'tests', '__tests__', 'e2e',
  'packages', 'services', 'apps', 'mcp',
]);

/** File stems that are only meaningful together with their directory. */
const GENERIC_STEMS = new Set(['index', 'main', 'mod', 'lib', 'init', '__init__']);

const ASSET_EXTENSIONS = /\.(png|jpe?g|gif|svg|webp|ico|icns|woff2?|ttf|otf)$/i;

export function humanize(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[-_.]+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/** Human-readable subject for one file, e.g. "src/windows/PetWindow.tsx" -> "pet window". */
export function subjectForFile(path) {
  const segments = normalizePath(path).split('/');
  const base = segments.pop();
  if (base === 'package.json') return 'package.json';

  let stem = base
    .replace(/^\./, '')
    .replace(/\.[^.]+$/, '')
    .replace(/\.(test|spec)$/i, '')
    .replace(/^test_/i, '')
    .replace(/_test$/i, '');

  if (GENERIC_STEMS.has(stem.toLowerCase())) {
    const parent = [...segments].reverse().find((s) => !GENERIC_DIRECTORIES.has(s.toLowerCase()));
    if (parent) stem = parent;
  }
  return humanize(stem);
}

/** Name of the deepest meaningful directory shared by all paths, or null. */
export function commonDirectoryName(paths) {
  const dirs = paths.map((p) => normalizePath(p).split('/').slice(0, -1));
  let shared = dirs[0] ?? [];
  for (const dir of dirs.slice(1)) {
    let i = 0;
    while (i < shared.length && i < dir.length && shared[i] === dir[i]) i++;
    shared = shared.slice(0, i);
  }
  while (shared.length > 0 && GENERIC_DIRECTORIES.has(shared.at(-1).toLowerCase())) shared.pop();
  return shared.length > 0 ? humanize(shared.at(-1)) : null;
}

function joinSubjects(items, hiddenCount = 0) {
  if (hiddenCount > 0) return `${items.join(', ')} and ${hiddenCount} more`;
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

function verbFor(category, files) {
  const any = (status) => files.some((f) => f.status === status);
  const all = (status) => files.every((f) => f.status === status);

  switch (category) {
    case 'whack':
      return any('A') ? 'add' : 'extend';
    case 'unbreak':
      return 'fix';
    case 'polish':
      return files.every((f) => ASSET_EXTENSIONS.test(f.path)) ? 'update' : 'improve';
    case 'brainwave':
      return any('A') ? 'implement' : 'improve';
    case 'experiment':
      return any('A') ? 'prototype' : 'iterate on';
    case 'blueprint':
      if (all('D')) return 'remove';
      if (all('R')) return 'move';
      return files.every((f) => /(^|\/)(package\.json|tsconfig|\.github|\.githooks|Dockerfile)/.test(f.path) || /\.config\./.test(f.path))
        ? 'update'
        : 'refactor';
    case 'scribble':
      return all('A') ? 'add' : 'update';
    case 'tune':
      return 'improve performance of';
    case 'checkpoint':
      return all('A') ? 'add tests for' : 'update tests for';
    default:
      return 'update';
  }
}

/** Unique subjects, most-changed files first. */
function subjectsFor(files) {
  const ranked = [...files].sort((a, b) => b.added + b.removed - (a.added + a.removed));
  return [...new Set(ranked.map((f) => subjectForFile(f.path)).filter(Boolean))];
}

function truncateWords(text, maxLength) {
  if (text.length <= maxLength) return text;
  const words = text.split(' ');
  while (words.length > 1 && words.join(' ').length > maxLength) words.pop();
  return words.join(' ').slice(0, maxLength);
}

/**
 * @param {string} category
 * @param {Array<{path: string, status: string, added: number, removed: number}>} files
 * @returns {string|null} description without the prefix
 */
export function describeChange(category, files, maxLength = MAX_SUBJECT_LENGTH - category.length - 2) {
  if (files.length === 0) return null;

  const verb = verbFor(category, files);
  const subjects = subjectsFor(files);
  const directory = subjects.length > 3 ? commonDirectoryName(files.map((f) => f.path)) : null;

  const options = directory
    ? [directory]
    : [3, 2, 1]
        .filter((n) => n <= subjects.length)
        .map((n) => joinSubjects(subjects.slice(0, n), subjects.length > n ? subjects.length - n : 0));
  if (options.length === 0) options.push('changes');

  const fitting = options.find((subject) => `${verb} ${subject}`.length <= maxLength);
  if (fitting) return `${verb} ${fitting}`;

  const smallest = options.at(-1);
  const room = maxLength - verb.length - 1;
  return `${verb} ${truncateWords(smallest, Math.max(room, 1))}`;
}

export function buildMessage(category, files) {
  const description = describeChange(category, files);
  return description ? `${category}: ${description}` : null;
}
