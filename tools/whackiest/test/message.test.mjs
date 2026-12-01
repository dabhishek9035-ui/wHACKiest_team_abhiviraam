import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SUBJECT_LENGTH } from '../lib/convention.mjs';
import { buildMessage, commonDirectoryName, humanize, subjectForFile } from '../lib/message.mjs';

const file = (path, status = 'M', added = 10, removed = 0) => ({ path, status, added, removed });

test('humanize splits camelCase, acronyms, snake and kebab case', () => {
  assert.equal(humanize('PetWindow'), 'pet window');
  assert.equal(humanize('MCPClient'), 'mcp client');
  assert.equal(humanize('DEMO_SCRIPT'), 'demo script');
  assert.equal(humanize('glm-client'), 'glm client');
});

test('subjectForFile drops extensions and test suffixes', () => {
  assert.equal(subjectForFile('apps/desktop/src/windows/PetWindow.tsx'), 'pet window');
  assert.equal(subjectForFile('services/agent/test/policy.test.ts'), 'policy');
  assert.equal(subjectForFile('tests/test_models.py'), 'models');
  assert.equal(subjectForFile('package.json'), 'package.json');
});

test('subjectForFile uses the directory for generic file names', () => {
  assert.equal(subjectForFile('packages/store/src/index.ts'), 'store');
  assert.equal(subjectForFile('src/auth/index.ts'), 'auth');
});

test('commonDirectoryName skips generic trailing directories', () => {
  assert.equal(commonDirectoryName(['mcp/gmail/src/a.ts', 'mcp/gmail/src/b.ts']), 'gmail');
  assert.equal(commonDirectoryName(['services/agent/src/policy/a.ts', 'services/agent/src/policy/b.ts']), 'policy');
  assert.equal(commonDirectoryName(['a.ts', 'b.ts']), null);
});

test('verbs follow category and file status', () => {
  assert.equal(buildMessage('whack', [file('src/auth/google-login.ts', 'A')]), 'whack: add google login');
  assert.equal(buildMessage('whack', [file('src/dashboard.ts')]), 'whack: extend dashboard');
  assert.equal(buildMessage('unbreak', [file('src/api-client.ts')]), 'unbreak: fix api client');
  assert.equal(buildMessage('checkpoint', [file('test/policy.test.ts', 'A')]), 'checkpoint: add tests for policy');
  assert.equal(buildMessage('checkpoint', [file('test/policy.test.ts')]), 'checkpoint: update tests for policy');
  assert.equal(buildMessage('scribble', [file('docs/installation-guide.md')]), 'scribble: update installation guide');
  assert.equal(buildMessage('tune', [file('src/query.ts')]), 'tune: improve performance of query');
  assert.equal(buildMessage('blueprint', [file('src/new.ts', 'R', 0, 0)]), 'blueprint: move new');
  assert.equal(buildMessage('blueprint', [file('src/old.ts', 'D', 0, 40)]), 'blueprint: remove old');
  assert.equal(buildMessage('polish', [file('src/assets/logo.png', 'M', 0, 0)]), 'polish: update logo');
});

test('lists up to three subjects, then summarises', () => {
  const two = buildMessage('whack', [file('a/alpha.ts', 'A', 30), file('a/beta.ts', 'A', 20)]);
  assert.equal(two, 'whack: add alpha and beta');

  const sameDir = ['one', 'two', 'three', 'four'].map((n) => file(`services/agent/src/policy/${n}.ts`, 'A'));
  assert.equal(buildMessage('whack', sameDir), 'whack: add policy');

  const scattered = ['x/one', 'y/two', 'z/three', 'w/four', 'v/five'].map((p, i) => file(`${p}.ts`, 'A', 40 - i));
  assert.equal(buildMessage('whack', scattered), 'whack: add one, two, three and 2 more');
});

test('never exceeds the subject length limit', () => {
  const long = file(`src/${'extraordinarily-long-component-name-'.repeat(4)}x.ts`, 'A');
  for (const category of ['whack', 'checkpoint', 'tune']) {
    const message = buildMessage(category, [long]);
    assert.ok(message.length <= MAX_SUBJECT_LENGTH, `${category}: ${message.length}`);
  }
});

test('returns null when there are no files', () => {
  assert.equal(buildMessage('whack', []), null);
});
