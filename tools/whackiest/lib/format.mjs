// Plain-text rendering of a classification result for the terminal.

import { SIGNIFICANT_SHARE } from './classify.mjs';
import { PREFIXES } from './convention.mjs';

const pct = (share) => `${Math.round(share * 100)}%`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function formatSuggestion(result, { explain = false } = {}) {
  const { stats } = result;
  const lines = [];

  if (result.status === 'empty') {
    const note = stats.ignored.length > 0
      ? `Only generated or ignored files are staged (${plural(stats.ignored.length, 'file')}); nothing to classify.`
      : 'Nothing to classify.';
    return `${note}\n`;
  }

  lines.push(`wHACKiest | staged changes: ${plural(stats.files, 'file')} (+${stats.added} -${stats.removed})`);
  if (stats.ignored.length > 0) lines.push(`${plural(stats.ignored.length, 'generated file')} ignored`);
  lines.push('');

  lines.push('Suggested commit message');
  lines.push(`  ${result.message}`);
  lines.push('');

  const top = result.candidates[0];
  if (result.status === 'clear') {
    lines.push(`Confidence: clear (${pct(result.confidence)}), category ${top.category}: ${PREFIXES[top.category]}`);
  } else if (result.status === 'mixed') {
    lines.push('Mixed changes: this commit touches more than one category.');
    for (const c of result.candidates.filter((x) => x.share >= SIGNIFICANT_SHARE)) {
      lines.push(`  ${c.category.padEnd(11)} ${pct(c.share).padStart(4)}  ${plural(c.files.length, 'file').padEnd(8)}  ${c.message}`);
    }
    if (result.splitSuggested) lines.push('Consider splitting it into one commit per category.');
  } else {
    lines.push(`Low confidence: no strong signals. Best guess is ${top.category} (${pct(result.confidence)}). Review the message before committing.`);
  }

  if (explain) {
    lines.push('', 'Evidence');
    for (const c of result.candidates) {
      lines.push(`  ${c.category} (${pct(c.share)})`);
      for (const e of c.evidence) lines.push(`    - ${e.path}: ${e.reason}`);
    }
    if (stats.ignored.length > 0) lines.push('', `Ignored: ${stats.ignored.join(', ')}`);
  }
  return `${lines.join('\n')}\n`;
}
