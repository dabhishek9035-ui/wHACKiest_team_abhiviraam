import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { createInterface } from "node:readline";

// Inspection keeps the process in Pengu's directory and passes the target to Git as data.
const inspect = process.argv[2] === "--inspect-staged";
const options = [];
const paths = [];
if (inspect) {
  const target = resolve(process.argv[3] || ".");
  const folder = existsSync(target) && statSync(target).isDirectory();
  const directory = folder ? target : dirname(target);
  if (!existsSync(directory)) throw new Error("Repository folder does not exist.");
  options.push("-C", directory, "--literal-pathspecs", "-c", "core.fsmonitor=false", "-c", "diff.submodule=short");
  const gitText = (...args) => execFileSync("git", [...options, ...args], { encoding: "utf8" }).trimEnd();
  const root = gitText("rev-parse", "--show-toplevel");
  const hook = gitText("rev-parse", "--path-format=absolute", "--git-path", "hooks/pre-commit");
  console.log("Repository:", root);
  console.log("Configured pre-commit hook:", existsSync(hook) ? hook : "none found");
  if (!folder) paths.push(basename(target));
}
options.push("diff", "--cached", "--no-ext-diff", "--no-textconv", "--find-renames", "--ignore-submodules=dirty");
const fields = execFileSync("git", [...options, "--name-status", "-z", "--", ...paths], { encoding: "utf8" }).split("\0");
const changes = [];
for (let i = 0; i < fields.length && fields[i];) {
  const status = fields[i++];
  const previous = fields[i++];
  const file = status.startsWith("R") ? fields[i++] : previous;
  changes.push({ status, file, previous, signals: new Set(), symbols: new Set() });
}
if (!changes.length) {
  if (inspect) console.log("No staged changes for this target.");
  process.exit(0);
}

const rules = [
  ["tune", /\b(?:memoize|memoization|useMemo|lru_cache|cache\.(?:get|set)|batch_size|performance\.now)\b/i],
  ["brainwave", /\b(?:inference|embeddings?|tokenizer|predict|torch|tensorflow|ollama|train_test_split)\b/i],
  ["experiment", /\b(?:prototype|experimental|proof.of.concept|ab_test)\b/i],
  ["unbreak", /\b(?:bugfix|regression|workaround|fixme|retry|fallback|isNaN)\b|\bif\s*\([^)]*(?:== null|=== undefined)/i],
  ["blueprint", /\b(?:refactor|abstract class|interface|dependency injection)\b/i],
  ["polish", /\b(?:aria-label|className|border-radius|font-size|align-items)\b/i],
  ["checkpoint", /\b(?:describe|it|test|expect|assert)\s*[.(]/],
];

const patch = spawn("git", [...options, "--patch", "--no-color", "--unified=0", "--", ...paths], { stdio: ["ignore", "pipe", "inherit"] });
const finished = once(patch, "close");
let index = -1;
let inHunk = false;
for await (const line of createInterface({ input: patch.stdout, crlfDelay: Infinity })) {
  if (line.startsWith("diff --git ")) { index++; inHunk = false; continue; }
  if (line.startsWith("@@")) { inHunk = true; continue; }
  if (!inHunk || !line.startsWith("+")) continue;
  const change = changes[index];
  for (const [type, pattern] of rules) if (pattern.test(line)) change.signals.add(type);
  const symbol = line.match(/\b(?:function|class|def|fn|interface|func)\s+([\w$]+)/)?.[1];
  if (symbol && change.symbols.size < 2) change.symbols.add(symbol);
}
if ((await finished)[0] !== 0 || index + 1 !== changes.length) throw new Error("Could not read the staged diff.");

function classify(change) {
  const { file, status, signals } = change;
  if (/(^|\/)(tests?|__tests__|specs?|fixtures)\/|[._-](test|spec)\.|(^|\/)test_/i.test(file)) return ["checkpoint"];
  if (/\.(md|rst|adoc)$/i.test(file) || /(^|\/)docs\//i.test(file)) return ["scribble"];
  if (/(^|\/)(experiments?|prototypes?|sandbox)\/|\.ipynb$/i.test(file)) return ["experiment"];
  if (/\.(css|scss|sass|less)$/i.test(file)) return ["polish"];
  if (status.startsWith("R") && !signals.size) return ["blueprint"];
  if (signals.size) return [...signals];
  return [status === "D" ? "blueprint" : "whack"];
}

const votes = new Map();
for (const change of changes) {
  const types = classify(change);
  // Give supporting repository metadata less influence than implementation files.
  const weight = /(?:^|\/)(?:\.gitattributes|\.gitignore|[^/]+-lock\.(?:yaml|json)|yarn\.lock)$/.test(change.file) ? 0.1 : 1;
  for (const type of types) votes.set(type, (votes.get(type) ?? 0) + weight / types.length);
}
const ranked = [...votes].sort((a, b) => b[1] - a[1]);
const prefix = ranked[0][0];
const primary = changes.find(change => classify(change).includes(prefix));
const file = basename(primary.file).replace(/[\x00-\x1f\x7f]/g, " ");
const symbol = [...primary.symbols][0];
const verb = { A: "add", D: "remove", R: "rename", M: "update", T: "change" }[primary.status[0]] ?? "update";
let description = primary.status.startsWith("R") ? `rename ${basename(primary.previous)} to ${file}` :
  symbol ? `${verb} ${symbol} in ${file}` : `${verb} ${file}`;
if (changes.length > 1) description += ` and ${changes.length - 1} other file${changes.length === 2 ? "" : "s"}`;
const subject = `${prefix}: ${description.replace(/[\x00-\x1f\x7f]/g, " ")}`;
const messageFile = inspect ? undefined : process.argv[2];
if (messageFile) {
  writeFileSync(messageFile, subject + "\n\n" + readFileSync(messageFile, "utf8"));
} else {
  const report = inspect ? console.log : console.error;
  report("Suggested commit:", subject);
  if (ranked.length > 1) report("Mixed changes. Other matching prefixes:", ranked.slice(1).map(([type]) => type).join(", "));
}
