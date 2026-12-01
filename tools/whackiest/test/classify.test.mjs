import test from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../lib/classify.mjs';

const file = (path, over = {}) => ({ path, status: 'M', added: 20, removed: 5, binary: false, addedText: '', ...over });
const run = (files, options) => classify({ files }, options);

test('tests only -> checkpoint, clear', () => {
  const r = run([file('services/agent/test/policy.test.ts', { added: 40 }), file('mcp/local/test/local-server.test.ts', { added: 25 })]);
  assert.equal(r.status, 'clear');
  assert.equal(r.category, 'checkpoint');
  assert.match(r.message, /^checkpoint: /);
});

test('fixtures count as testing even when they are markdown', () => {
  assert.equal(run([file('fixtures/emails/hostile-email.md', { status: 'A', added: 30, removed: 0 })]).category, 'checkpoint');
});

test('docs only -> scribble, clear', () => {
  const r = run([file('docs/DEMO_SCRIPT.md'), file('README.md')]);
  assert.equal(r.status, 'clear');
  assert.equal(r.category, 'scribble');
});

test('stylesheet and modified UI component -> polish', () => {
  const r = run([file('apps/desktop/src/app.css', { added: 30 }), file('apps/desktop/src/components/ApprovalModal.tsx')]);
  assert.equal(r.status, 'clear');
  assert.equal(r.category, 'polish');
});

test('new source files -> whack with a message built from the file name', () => {
  const r = run([file('src/auth/google-login.ts', { status: 'A', added: 60, removed: 0 })]);
  assert.equal(r.status, 'clear');
  assert.equal(r.message, 'whack: add google login');
});

test('"fix" language in a modified file -> unbreak', () => {
  const r = run([file('services/agent/src/runtime/loop.ts', { addedText: '// fix: guard against a null response from the model' })]);
  assert.equal(r.category, 'unbreak');
  assert.equal(r.status, 'clear');
});

test('performance language in a modified file -> tune', () => {
  const r = run([file('apps/desktop/src/state/store.ts', { addedText: 'const visible = useMemo(() => filter(items), [items]);' })]);
  assert.equal(r.category, 'tune');
});

test('ML library usage in a new file -> brainwave', () => {
  const r = run([file('pipeline/predict.py', { status: 'A', added: 80, removed: 0, addedText: 'import torch\nmodel = torch.load(path)' })]);
  assert.equal(r.category, 'brainwave');
  assert.match(r.message, /^brainwave: implement /);
});

test('model artifacts and ml directories -> brainwave', () => {
  assert.equal(run([file('weights/classifier.onnx', { status: 'A', binary: true, added: 0, removed: 0 })]).category, 'brainwave');
  assert.equal(run([file('services/agent/src/llm/prompts.ts')]).category, 'brainwave');
});

test('experiment and notebook paths -> experiment', () => {
  assert.equal(run([file('experiments/voice-latency.mjs', { status: 'A', added: 50, removed: 0 })]).category, 'experiment');
  assert.equal(run([file('analysis.ipynb')]).category, 'experiment');
});

test('pure rename -> blueprint', () => {
  const r = run([file('src/new-name.ts', { status: 'R', oldPath: 'src/old-name.ts', added: 0, removed: 0 })]);
  assert.equal(r.category, 'blueprint');
  assert.equal(r.message, 'blueprint: move new name');
});

test('config and CI files -> blueprint', () => {
  const r = run([file('package.json', { added: 4, removed: 1 }), file('.github/workflows/ci.yml', { status: 'A', added: 30, removed: 0 })]);
  assert.equal(r.category, 'blueprint');
});

test('lockfiles and generated files are ignored; ignoring everything yields "empty"', () => {
  const r = run([file('pnpm-lock.yaml', { added: 900 }), file('apps/desktop/src-tauri/gen/schemas/x.json')]);
  assert.equal(r.status, 'empty');
  assert.equal(r.message, null);
  assert.equal(r.stats.ignored.length, 2);
});

test('a lockfile does not drown out real changes', () => {
  const r = run([file('pnpm-lock.yaml', { added: 5000, removed: 4000 }), file('docs/STRUCTURE.md')]);
  assert.equal(r.category, 'scribble');
  assert.equal(r.stats.files, 1);
});

test('feature plus its tests -> mixed, split suggested, per-category messages', () => {
  const r = run([
    file('src/auth/google-login.ts', { status: 'A', added: 60, removed: 0 }),
    file('test/google-login.test.ts', { status: 'A', added: 45, removed: 0 }),
  ]);
  assert.equal(r.status, 'mixed');
  assert.equal(r.splitSuggested, true);
  const messages = Object.fromEntries(r.candidates.map((c) => [c.category, c.message]));
  assert.equal(messages.whack, 'whack: add google login');
  assert.equal(messages.checkpoint, 'checkpoint: add tests for google login');
  assert.deepEqual(r.groups.map((g) => g.category).sort(), ['checkpoint', 'whack']);
});

test('docs plus code -> mixed rather than guessing one', () => {
  const r = run([
    file('docs/ARCHITECTURE.md', { added: 40, removed: 5 }),
    file('services/agent/src/runtime/loop.ts', { status: 'A', added: 45, removed: 0 }),
  ]);
  assert.equal(r.status, 'mixed');
});

test('weak, shape-only guesses are reported as ambiguous', () => {
  const r = run([file('src/helper.ts', { added: 3, removed: 2 })]);
  assert.equal(r.status, 'ambiguous');
  assert.ok(r.message);
});

test('branch name breaks a near tie but cannot override strong evidence', () => {
  const tied = [
    file('src/thing.ts', { status: 'A', added: 20, removed: 0 }),
    file('src/theme.css', { added: 20, removed: 0 }),
  ];
  assert.equal(run(tied).category, 'polish'); // stylesheet evidence is slightly stronger
  assert.equal(run(tied, { branch: 'feat/thing' }).category, 'whack');
  assert.equal(run(tied, { branch: 'ui/theme' }).category, 'polish');

  const strong = [file('test/a.test.ts', { added: 200 })];
  assert.equal(run(strong, { branch: 'feat/x' }).category, 'checkpoint');
});

test('a small fix with much longer regression tests is mixed, not "clear checkpoint"', () => {
  const r = run([
    file('services/agent/src/policy/approval-gate.ts', { added: 1, removed: 0, addedText: '// fix: invalidate stale approvals' }),
    file('services/agent/test/policy.test.ts', { added: 30, removed: 0 }),
  ]);
  assert.equal(r.status, 'mixed');
  const categories = r.candidates.map((c) => c.category);
  assert.ok(categories.includes('unbreak') && categories.includes('checkpoint'));
});

test('a tiny README touch beside a real feature does not make the commit mixed', () => {
  const r = run([
    file('src/auth/google-login.ts', { status: 'A', added: 60, removed: 0 }),
    file('README.md', { added: 2, removed: 1 }),
  ]);
  assert.equal(r.status, 'clear');
  assert.equal(r.category, 'whack');
});

test('tests count at half weight beside production code, full weight on their own', () => {
  const tests = file('test/a.test.ts', { added: 40, removed: 0 });
  const alone = run([tests]);
  assert.equal(alone.status, 'clear');
  assert.equal(alone.category, 'checkpoint');

  const beside = run([tests, file('src/a.ts', { status: 'A', added: 40, removed: 0 })]);
  const scoreOf = (r) => r.candidates.find((c) => c.category === 'checkpoint').score;
  assert.ok(Math.abs(scoreOf(alone) - 2 * scoreOf(beside)) < 0.05, `${scoreOf(alone)} vs ${scoreOf(beside)}`);
});

test('a branch hint for a category with no evidence is ignored', () => {
  assert.equal(run([file('docs/A.md')], { branch: 'fix/typo' }).category, 'scribble');
});

test('realistic Pengu change: policy fix plus its regression test', () => {
  const r = run([
    file('services/agent/src/policy/approval-gate.ts', { added: 14, removed: 3, addedText: '// fix: invalidate stale approvals when the preview changes' }),
    file('services/agent/test/policy.test.ts', { added: 38, removed: 0 }),
  ]);
  assert.ok(['mixed', 'clear'].includes(r.status));
  const categories = r.candidates.map((c) => c.category);
  assert.ok(categories.includes('unbreak') && categories.includes('checkpoint'));
});

test('result is serialisable and candidates are sorted by share', () => {
  const r = run([file('docs/A.md'), file('src/b.ts', { status: 'A', added: 30, removed: 0 })]);
  assert.doesNotThrow(() => JSON.stringify(r));
  const shares = r.candidates.map((c) => c.share);
  assert.deepEqual(shares, [...shares].sort((a, b) => b - a));
});
