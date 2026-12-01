import test from 'node:test';
import assert from 'node:assert/strict';
import { PREFIX_NAMES, isGitGenerated, subjectLine, validateMessage } from '../lib/convention.mjs';

test('defines exactly the nine wHACKiest prefixes', () => {
  assert.deepEqual([...PREFIX_NAMES].sort(), [
    'blueprint', 'brainwave', 'checkpoint', 'experiment', 'polish', 'scribble', 'tune', 'unbreak', 'whack',
  ]);
});

test('accepts every example from the challenge brief', () => {
  for (const message of [
    'whack: add google login',
    'unbreak: resolve API timeout issue',
    'brainwave: implement prediction pipeline',
    'polish: improve dashboard layout',
    'scribble: update installation guide',
  ]) {
    assert.equal(validateMessage(message).valid, true, message);
  }
});

test('rejects malformed messages with a specific reason', () => {
  const cases = [
    ['', /empty/i],
    ['add google login', /Expected "<prefix>: <description>"/],
    ['whack:add google login', /exactly one space/],
    ['whack:  add google login', /exactly one space/],
    ['whack: ', /Description is empty/],
    ['feature: add login', /Unknown prefix "feature"/],
  ];
  for (const [message, pattern] of cases) {
    const result = validateMessage(message);
    assert.equal(result.valid, false, message);
    assert.match(result.errors.join('\n'), pattern, message);
  }
});

test('suggests the wHACKiest prefix for familiar conventional-commit types', () => {
  assert.match(validateMessage('feat: add login').errors.join('\n'), /Did you mean "whack"/);
  assert.match(validateMessage('fix: null crash').errors.join('\n'), /Did you mean "unbreak"/);
  assert.match(validateMessage('Whack: add login').errors.join('\n'), /Did you mean "whack"/);
});

test('warns, but does not fail, on long subjects and trailing periods', () => {
  const result = validateMessage(`whack: ${'a'.repeat(80)}.`);
  assert.equal(result.valid, true);
  assert.equal(result.warnings.length, 2);
});

test('ignores git comment lines and leading blank lines', () => {
  assert.equal(subjectLine('\n# Please enter a message\nwhack: add x\n\nbody'), 'whack: add x');
  assert.equal(validateMessage('# only comments\n').valid, false);
});

test('recognises messages that git generates itself', () => {
  for (const message of ['Merge branch main', 'Revert "whack: x"', 'Squashed commit of the following:', 'fixup! whack: x', 'squash! whack: x']) {
    assert.equal(isGitGenerated(message), true, message);
  }
  assert.equal(isGitGenerated('whack: merge helper'), false);
});
