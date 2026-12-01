import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

test("staged classification, mixed categories and Git editor lifecycle", t => {
  const cwd = mkdtempSync(path.join(tmpdir(), "brownie-hooks-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const options = { cwd, encoding: "utf8", env: { ...process.env, GIT_EDITOR: ":" } };
  const git = (...args) => execFileSync("git", args, options).trim();
  git("init", "-q");
  git("config", "user.name", "Hook Test");
  git("config", "user.email", "hook@example.invalid");
  git("config", "commit.gpgsign", "false");
  cpSync(new URL("../../.githooks/", import.meta.url), path.join(cwd, ".githooks"), { recursive: true });
  git("config", "core.hooksPath", ".githooks");
  for (const [file, content, prefix] of [
    ["feature.js", "export function login() {}", "whack"],
    ["parser.js", "if (input == null) return;", "unbreak"],
    ["style.css", ".button { color: red }", "polish"],
    ["predict.py", "from torch import tensor", "brainwave"],
    ["prototypes/demo.js", "demo()", "experiment"],
    ["api.ts", "export interface Store {}", "blueprint"],
    ["guide.md", "# Getting started", "scribble"],
    ["lookup.js", "return cache.get(key)", "tune"],
    ["tests/parser.test.js", "expect(result)", "checkpoint"],
  ]) {
    mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    writeFileSync(path.join(cwd, file), content);
    git("add", "--", file);
    writeFileSync(path.join(cwd, file), "unstaged content with embeddings");
    git("commit", "-q");
    assert.ok(git("log", "-1", "--format=%s").startsWith(prefix + ": "), file);
  }
  git("add", "--", "guide.md", "style.css");
  const mixed = spawnSync("git", ["hook", "run", "pre-commit"], options);
  assert.equal(mixed.status, 0, mixed.stderr);
  assert.match(mixed.stderr, /Other matching prefixes/);
  writeFileSync(path.join(cwd, "editor.cjs"), 'require("node:fs").writeFileSync(process.argv[2], "polish: edited subject\\n")');
  execFileSync("git", ["commit", "-q"], { ...options, env: { ...options.env, GIT_EDITOR: "node editor.cjs" } });
  assert.equal(git("log", "-1", "--format=%s"), "polish: edited subject");
  git("add", "parser.js");
  writeFileSync(path.join(cwd, "editor.cjs"), 'require("node:fs").writeFileSync(process.argv[2], "")');
  const before = git("rev-parse", "HEAD");
  const cancelled = spawnSync("git", ["commit", "-q"], { ...options, env: { ...options.env, GIT_EDITOR: "node editor.cjs" } });
  assert.notEqual(cancelled.status, 0);
  assert.equal(git("rev-parse", "HEAD"), before);
  git("commit", "-qm", "unbreak: developer supplied");
  assert.equal(git("log", "-1", "--format=%s"), "unbreak: developer supplied");
  git("commit", "--amend", "--no-edit", "-q");
  assert.equal(git("log", "-1", "--format=%s"), "unbreak: developer supplied");
});
