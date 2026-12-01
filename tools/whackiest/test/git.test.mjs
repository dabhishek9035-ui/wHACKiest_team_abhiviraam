import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classify } from '../lib/classify.mjs';
import { readStagedChanges } from '../lib/git.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'whack.mjs');

function sh(cwd, ...args) {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function repo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'whack-'));
  sh(dir, 'init', '-q', '-b', 'main');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function write(dir, path, content) {
  const full = join(dir, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

const body = (n) => Array.from({ length: n }, (_, i) => `line ${i} of some stable content`).join('\n') + '\n';

test('reads a first commit on an unborn branch', (t) => {
  const dir = repo(t);
  write(dir, 'src/auth/google-login.ts', 'export function loginWithGoogle() {}\n');
  sh(dir, 'add', '-A');
  const staged = readStagedChanges({ cwd: dir });
  assert.equal(staged.branch, 'main');
  assert.equal(staged.files.length, 1);
  assert.deepEqual(
    { path: staged.files[0].path, status: staged.files[0].status, added: staged.files[0].added },
    { path: 'src/auth/google-login.ts', status: 'A', added: 1 },
  );
  assert.match(staged.files[0].addedText, /loginWithGoogle/);
});

test('returns no files when nothing is staged', (t) => {
  const dir = repo(t);
  write(dir, 'a.txt', 'x\n');
  assert.equal(readStagedChanges({ cwd: dir }).files.length, 0);
});

test('detects renames, keeps the old path and counts', (t) => {
  const dir = repo(t);
  write(dir, 'src/old-name.ts', body(40));
  sh(dir, 'add', '-A');
  sh(dir, 'commit', '-q', '-m', 'init');
  renameSync(join(dir, 'src/old-name.ts'), join(dir, 'src/new-name.ts'));
  sh(dir, 'add', '-A');

  const staged = readStagedChanges({ cwd: dir });
  assert.equal(staged.files.length, 1);
  const [f] = staged.files;
  assert.equal(f.status, 'R');
  assert.equal(f.oldPath, 'src/old-name.ts');
  assert.equal(f.path, 'src/new-name.ts');
  assert.equal(f.added + f.removed, 0);
  assert.equal(classify(staged).category, 'blueprint');
});

test('handles binary files, deletions and modified files together', (t) => {
  const dir = repo(t);
  write(dir, 'keep.ts', body(10));
  write(dir, 'gone.ts', body(30));
  sh(dir, 'add', '-A');
  sh(dir, 'commit', '-q', '-m', 'init');

  write(dir, 'keep.ts', `${body(10)}// fix: handle empty input\n`);
  rmSync(join(dir, 'gone.ts'));
  writeFileSync(join(dir, 'icon.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3, 0, 0xff]));
  sh(dir, 'add', '-A');

  const { files } = readStagedChanges({ cwd: dir });
  const by = Object.fromEntries(files.map((f) => [f.path, f]));
  assert.equal(by['keep.ts'].status, 'M');
  assert.equal(by['keep.ts'].added, 1);
  assert.match(by['keep.ts'].addedText, /fix: handle empty input/);
  assert.equal(by['gone.ts'].status, 'D');
  assert.equal(by['gone.ts'].removed, 30);
  assert.equal(by['icon.png'].binary, true);
  assert.equal(by['icon.png'].addedText, undefined);
});

test('handles spaces, unicode and glob syntax characters valid on this OS in paths', (t) => {
  const dir = repo(t);
  write(dir, 'docs/my guide [draft].md', '# hi\n');
  write(dir, 'src/caf\u00e9 [draft].ts', 'export const x = 1;\n');
  sh(dir, 'add', '-A');
  const { files } = readStagedChanges({ cwd: dir });
  const paths = files.map((f) => f.path).sort();
  assert.deepEqual(paths, ['docs/my guide [draft].md', 'src/caf\u00e9 [draft].ts']);
  for (const f of files) assert.equal(f.addedText.length > 0, true, f.path);
});

test('does not treat "+++"-looking content lines as diff headers', (t) => {
  const dir = repo(t);
  write(dir, 'a.txt', 'one\n');
  sh(dir, 'add', '-A');
  sh(dir, 'commit', '-q', '-m', 'init');
  write(dir, 'a.txt', 'one\n++ plus plus\n');
  sh(dir, 'add', '-A');
  const [f] = readStagedChanges({ cwd: dir }).files;
  assert.equal(f.added, 1);
  assert.equal(f.addedText, '++ plus plus');
});

test('works from a subdirectory of the repository', (t) => {
  const dir = repo(t);
  write(dir, 'pkg/sub/file.ts', 'export {};\n');
  sh(dir, 'add', '-A');
  const staged = readStagedChanges({ cwd: join(dir, 'pkg', 'sub') });
  assert.deepEqual(staged.files.map((f) => f.path), ['pkg/sub/file.ts']);
});

test('only staged content is read, not unstaged edits', (t) => {
  const dir = repo(t);
  write(dir, 'a.ts', 'export const a = 1;\n');
  sh(dir, 'add', '-A');
  sh(dir, 'commit', '-q', '-m', 'init');
  write(dir, 'a.ts', 'export const a = 2;\n');
  sh(dir, 'add', '-A');
  write(dir, 'a.ts', 'export const a = 3; // fix: unstaged\n');
  const [f] = readStagedChanges({ cwd: dir }).files;
  assert.equal(f.addedText, 'export const a = 2;');
});

test('fails clearly outside a git repository', () => {
  const dir = mkdtempSync(join(tmpdir(), 'whack-nogit-'));
  try {
    assert.throws(() => readStagedChanges({ cwd: dir }), /not a git repository|git rev-parse/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function cli(cwd, ...args) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });
}

test('CLI: suggest prints a message and exits 0; --json is parseable', (t) => {
  const dir = repo(t);
  write(dir, 'src/auth/google-login.ts', 'export function loginWithGoogle() {}\n');
  sh(dir, 'add', '-A');

  const text = cli(dir, 'suggest');
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /whack: add google login/);

  const json = cli(dir, 'suggest', '--json');
  assert.equal(JSON.parse(json.stdout).message, 'whack: add google login');
});

test('CLI: nothing staged exits 2', (t) => {
  const dir = repo(t);
  const r = cli(dir);
  assert.equal(r.status, 2);
});

test('CLI: --branch overrides the detected branch', (t) => {
  const dir = repo(t);
  write(dir, 'docs/N.md', 'x\n'.repeat(20));
  write(dir, 'src/t.ts', 'export {};\n'.repeat(20));
  sh(dir, 'add', '-A');
  const r = JSON.parse(cli(dir, 'suggest', '--json', '--branch', 'feat/t').stdout);
  assert.equal(r.branch, 'feat/t');
});

test('CLI: validate accepts and rejects messages with the right exit code', () => {
  const ok = cli(process.cwd(), 'validate', 'unbreak: resolve API timeout issue');
  assert.equal(ok.status, 0);
  const bad = cli(process.cwd(), 'validate', 'feat: add login');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Did you mean "whack"/);
  const merge = cli(process.cwd(), 'validate', 'Merge branch main');
  assert.equal(merge.status, 0);
});

test('CLI: unknown command and option fail with exit 1', () => {
  assert.equal(cli(process.cwd(), 'frobnicate').status, 1);
  assert.equal(cli(process.cwd(), 'suggest', '--nope').status, 1);
});

test('CLI: outside a repository prints a readable error', () => {
  const dir = mkdtempSync(join(tmpdir(), 'whack-nogit-'));
  try {
    const r = cli(dir, 'suggest');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /^whack: /);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
