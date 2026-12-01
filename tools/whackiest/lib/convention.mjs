// The wHACKiest commit convention: "<prefix>: <description>".

export const PREFIXES = Object.freeze({
  whack: 'New features',
  unbreak: 'Bug fixes',
  polish: 'UI/UX improvements',
  brainwave: 'AI/ML implementations',
  experiment: 'Experiments and prototypes',
  blueprint: 'Architecture and refactoring',
  scribble: 'Documentation',
  tune: 'Performance improvements',
  checkpoint: 'Testing and validation',
});

export const PREFIX_NAMES = Object.freeze(Object.keys(PREFIXES));

/** Recommended maximum length of the subject line (prefix included). */
export const MAX_SUBJECT_LENGTH = 72;

/** Familiar Conventional Commits types, used only to give a helpful hint. */
const LEGACY_ALIASES = Object.freeze({
  feat: 'whack', feature: 'whack',
  fix: 'unbreak', bugfix: 'unbreak', hotfix: 'unbreak',
  style: 'polish', ui: 'polish', ux: 'polish',
  ai: 'brainwave', ml: 'brainwave',
  exp: 'experiment', wip: 'experiment', proto: 'experiment',
  refactor: 'blueprint', arch: 'blueprint', chore: 'blueprint', build: 'blueprint', ci: 'blueprint',
  docs: 'scribble', doc: 'scribble',
  perf: 'tune',
  test: 'checkpoint', tests: 'checkpoint',
});

/** Messages Git writes itself; these are never checked against the convention. */
const GIT_GENERATED = /^(Merge |Revert\b|Squashed commit of\b|fixup! |squash! |amend! )/i;

/**
 * First meaningful line of a commit message, ignoring blank lines and the
 * "# ..." comment lines Git adds to the editor template.
 */
export function subjectLine(message) {
  for (const line of String(message).split(/\r?\n/)) {
    if (line.startsWith('#') || line.trim() === '') continue;
    return line;
  }
  return '';
}

export function isGitGenerated(message) {
  return GIT_GENERATED.test(subjectLine(message));
}

/**
 * @returns {{valid: boolean, prefix: string|null, description: string,
 *            errors: string[], warnings: string[]}}
 */
export function validateMessage(message) {
  const subject = subjectLine(message);
  const errors = [];
  const warnings = [];

  if (!subject) {
    return { valid: false, prefix: null, description: '', errors: ['Commit message is empty.'], warnings };
  }

  const match = /^([^\s:]+):(\s*)(.*)$/.exec(subject);
  if (!match) {
    errors.push('Expected "<prefix>: <description>", for example "whack: add google login".');
    return { valid: false, prefix: null, description: '', errors, warnings };
  }

  const [, prefix, spacing, rawDescription] = match;
  const description = rawDescription.trim();

  if (!Object.hasOwn(PREFIXES, prefix)) {
    errors.push(`Unknown prefix "${prefix}". Valid prefixes: ${PREFIX_NAMES.join(', ')}.`);
    const lower = prefix.toLowerCase();
    const hint = LEGACY_ALIASES[lower] ?? (Object.hasOwn(PREFIXES, lower) ? lower : null);
    if (hint) errors.push(`Did you mean "${hint}" (${PREFIXES[hint]})?`);
  }
  if (spacing !== ' ') errors.push('Use exactly one space after the colon.');
  if (!description) errors.push('Description is empty.');

  if (subject.length > MAX_SUBJECT_LENGTH) {
    warnings.push(`Subject line is ${subject.length} characters; keep it under ${MAX_SUBJECT_LENGTH}.`);
  }
  if (description.endsWith('.')) warnings.push('Description should not end with a period.');

  return { valid: errors.length === 0, prefix, description, errors, warnings };
}
