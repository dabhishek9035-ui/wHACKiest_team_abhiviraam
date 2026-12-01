// Classifies a set of staged changes into wHACKiest categories.
//
// Every non-ignored file produces evidence (see rules.mjs). Evidence is scaled
// by how large the change is (logarithmically, so one huge file cannot drown
// everything else) and summed per category. The resulting shares decide whether
// the commit is clear, mixed (several real categories) or ambiguous.

import { PREFIXES } from './convention.mjs';
import { buildMessage } from './message.mjs';
import { gatherEvidence, isIgnored } from './rules.mjs';

/** Tie-break order: the more specific, signal-rich categories win ties. */
const PRIORITY = ['checkpoint', 'scribble', 'experiment', 'brainwave', 'tune', 'unbreak', 'polish', 'blueprint', 'whack'];

const CLEAR_SHARE = 0.6;
const CLEAR_GAP = 0.25;
/** A category with at least this share is a real part of the commit, not noise. */
export const SIGNIFICANT_SHARE = 0.25;
const MIN_LISTED_SHARE = 0.05;
const MAX_CANDIDATES = 4;
const BRANCH_BONUS = 0.2; // fraction of total score; a tie-breaker, never a trump card

/**
 * Tests and docs usually accompany production code and are far wordier than
 * the code they cover, so beside real code their lines count for less.
 */
const ACCOMPANIMENTS = new Set(['checkpoint', 'scribble']);
const ACCOMPANIMENT_FACTOR = 0.5;

const BRANCH_HINTS = [
  [/^(feat|feature)[/_-]/i, 'whack'],
  [/^(fix|bugfix|hotfix|bug)[/_-]/i, 'unbreak'],
  [/^(ui|ux|style|design|polish)[/_-]/i, 'polish'],
  [/^(ai|ml|model|llm)[/_-]/i, 'brainwave'],
  [/^(exp|experiment|spike|poc|proto(type)?)[/_-]/i, 'experiment'],
  [/^(refactor|arch|chore|infra)[/_-]/i, 'blueprint'],
  [/^(docs?|readme)[/_-]/i, 'scribble'],
  [/^(perf|optimi[sz]e)[/_-]/i, 'tune'],
  [/^(test|tests|qa)[/_-]/i, 'checkpoint'],
];

/**
 * Bigger changes weigh more, but sub-linearly: a 100-line file counts about
 * 7x a 1-line file, not 100x. A binary file counts as 5 lines.
 */
function sizeFactor(file) {
  const changed = file.binary ? 5 : file.added + file.removed;
  return Math.sqrt(1 + changed);
}

function branchHint(branch) {
  if (!branch) return null;
  const candidates = [branch, branch.split('/').slice(1).join('/')];
  for (const name of candidates) {
    for (const [pattern, category] of BRANCH_HINTS) {
      if (pattern.test(name)) return category;
    }
  }
  return null;
}

function byPriority(a, b) {
  return b.score - a.score || PRIORITY.indexOf(a.category) - PRIORITY.indexOf(b.category);
}

/**
 * @param {{files: import('./rules.mjs').StagedFile[]}} changes
 * @param {{branch?: string|null}} [options]
 */
export function classify(changes, { branch = null } = {}) {
  const ignored = [];
  const considered = [];
  for (const file of changes.files) (isIgnored(file.path) ? ignored : considered).push(file);

  const stats = {
    files: considered.length,
    added: considered.reduce((n, f) => n + f.added, 0),
    removed: considered.reduce((n, f) => n + f.removed, 0),
    ignored: ignored.map((f) => f.path),
  };

  // 1. Evidence per file, summed per category.
  const totals = new Map(); // category -> { score, evidence[], files: Map<file, weight> }
  const primaryOf = new Map(); // file -> category

  const gathered = considered.map((file) => ({ file, evidence: gatherEvidence(file) }));
  const hasProductionCode = gathered.some(({ evidence }) => evidence.some((e) => !ACCOMPANIMENTS.has(e.category)));

  for (const { file, evidence } of gathered) {
    const factor = sizeFactor(file);
    const perFile = new Map();

    for (const item of evidence) {
      const accompaniment = hasProductionCode && ACCOMPANIMENTS.has(item.category) ? ACCOMPANIMENT_FACTOR : 1;
      const entry = totals.get(item.category) ?? { score: 0, evidence: [], files: new Map() };
      const contribution = item.weight * factor * accompaniment;
      entry.score += contribution;
      entry.evidence.push({ path: file.path, reason: item.reason, weight: item.weight, fallback: Boolean(item.fallback) });
      entry.files.set(file, (entry.files.get(file) ?? 0) + contribution);
      totals.set(item.category, entry);
      perFile.set(item.category, (perFile.get(item.category) ?? 0) + contribution);
    }

    const [primary] = [...perFile.entries()].sort(
      (a, b) => b[1] - a[1] || PRIORITY.indexOf(a[0]) - PRIORITY.indexOf(b[0]),
    );
    if (primary) primaryOf.set(file, primary[0]);
  }

  const rawTotal = [...totals.values()].reduce((n, e) => n + e.score, 0);
  if (rawTotal === 0) {
    return { status: 'empty', category: null, confidence: 0, message: null, candidates: [], groups: [], stats, branch };
  }

  // 2. Branch name: a nudge for a category that already has evidence.
  const hinted = branchHint(branch);
  if (hinted && totals.has(hinted)) {
    const entry = totals.get(hinted);
    entry.score += rawTotal * BRANCH_BONUS;
    entry.evidence.push({ path: `branch "${branch}"`, reason: `branch name suggests ${hinted}`, weight: 0, fallback: false });
  }
  const total = [...totals.values()].reduce((n, e) => n + e.score, 0);

  // 3. Candidates, best first.
  const ranked = [...totals.entries()]
    .map(([category, entry]) => ({ category, ...entry, share: entry.score / total }))
    .sort(byPriority);

  const candidates = ranked
    .filter((c, i) => i === 0 || c.share >= MIN_LISTED_SHARE)
    .slice(0, MAX_CANDIDATES)
    .map((c) => {
      const files = [...c.files.entries()].sort((a, b) => b[1] - a[1]).map(([file]) => file);
      return {
        category: c.category,
        label: PREFIXES[c.category],
        score: round(c.score),
        share: round(c.share),
        files: files.map((f) => f.path),
        message: buildMessage(c.category, files),
        evidence: [...c.evidence].sort((a, b) => b.weight - a.weight).slice(0, 5),
        fallbackOnly: c.evidence.every((e) => e.fallback),
      };
    });

  // 4. Files grouped by their own best category (basis for splitting a commit).
  const groups = PRIORITY.map((category) => ({
    category,
    files: considered.filter((f) => primaryOf.get(f) === category).flatMap((f) => f.oldPath ? [f.oldPath,f.path] : [f.path]),
  })).filter((g) => g.files.length > 0);

  // 5. Decide how sure we are.
  const [top, second] = candidates;
  const significant = candidates.filter((c) => c.share >= SIGNIFICANT_SHARE);
  let status;
  const dominant = top.share >= CLEAR_SHARE && (!second || top.share - second.share >= CLEAR_GAP);
  if (dominant && significant.length === 1) status = 'clear';
  else if (significant.length >= 2) status = 'mixed';
  else status = 'ambiguous';
  if (status === 'clear' && top.fallbackOnly) status = 'ambiguous';

  const splitSuggested = status === 'mixed' && groups.filter((g) => significant.some((c) => c.category === g.category)).length >= 2;

  return {
    status,
    category: top.category,
    confidence: top.share,
    message: top.message,
    splitSuggested,
    candidates,
    groups,
    stats,
    branch,
  };
}

function round(n) {
  return Math.round(n * 100) / 100;
}
