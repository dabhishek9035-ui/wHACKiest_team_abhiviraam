import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { startAgent } from "../src/main.js";

test("named capsules isolate files, task memory and desktop connections across restarts", async t => {
  const base = await mkdtemp(path.join(tmpdir(), "pengu-capsules-"));
  const token = "capsule-integration-test-token";
  const env = { LOCALAPPDATA: base, XDG_DATA_HOME: base, PENGU_CAPSULE: "college",
    PENGU_DB_PATH: path.join(base, "shared.db"), PENGU_WS_TOKEN: token,
    PENGU_APPROVAL_SECRET: "capsule-integration-secret" };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  t.after(() => rm(base, { recursive: true, force: true }));
  const file = path.join(base, "Pengu", "capsules", "college", "files", "notes.md");
  const college = await startAgent({ port: 0 });
  try {
    await writeFile(file, "College-only notes");
    await college.store.createTask({ taskId: "college-task", request: "College-only task", source: "text" });
    assert.equal((await college.registry.invokeTool("fs_read_file", { path: "notes.md" })).ok, true);
  } finally { await college.shutdown(); }

  process.env.PENGU_CAPSULE = "work";
  const work = await startAgent({ port: 0 });
  try {
    assert.deepEqual(work.registry.listRegisteredTools().map(tool => tool.name).sort(), ["fs_create_folder", "fs_list_dir", "fs_read_file"]);
    assert.equal((await work.registry.invokeTool("fs_read_file", { path: file })).ok, false);
    assert.equal(await work.store.getTask("college-task"), null);
    assert.deepEqual(await work.store.listRecentTasks(10), []);
    const url = "ws://127.0.0.1:" + work.bound.port + "?token=" + token;
    const mismatch = new WebSocket(url + ":college");
    await once(mismatch, "error", { signal: AbortSignal.timeout(4000) });
    const ws = new WebSocket(url + ":work");
    await once(ws, "open", { signal: AbortSignal.timeout(4000) });
    try {
      const response = once(ws, "message");
      ws.send(JSON.stringify({ type: "task.resume", taskId: "college-task" }));
      const [event] = await response;
      assert.equal(JSON.parse(event.data).code, "RESUME_BLOCKED");
    } finally { ws.close(); }
  } finally { await work.shutdown(); }
  process.env.PENGU_CAPSULE = "college";
  const reopened = await startAgent({ port: 0 });
  try { assert.equal((await reopened.store.getTask("college-task"))?.request, "College-only task"); }
  finally { await reopened.shutdown(); }
});
