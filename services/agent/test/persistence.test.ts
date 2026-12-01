import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { openAgentStore } from "../src/store.js";

test("SQLite reopens pending tasks with their checkpoint and side-effect journal", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "pengu-store-"));
  const filename = path.join(dir, "nested", "agent.db");
  const taskId = "task";
  const step = { taskId, stepId: "step", tool: "fs_create_folder", server: "local",
    kind: "routine", status: "planned", summary: "Create folder", args: { path: "reports" } } as const;
  const intent = { taskId, stepId: step.stepId, tool: step.tool, server: step.server,
    argsHash: "hash", summary: step.summary };
  const checkpoint = { request: step.summary, plan: [step.summary], steps: [step],
    outputRefs: { folder: "reports" }, lastVerifiedState: "planned", updatedAt: new Date().toISOString() };
  let store = await openAgentStore(filename);
  try {
    await store.createTask({ taskId, request: step.summary, source: "voice" });
    await store.appendStep(step);
    await store.updateStep(step.stepId, { sideEffectKey: "key" });
    await store.saveCheckpoint(taskId, checkpoint);
    await store.setTaskStatus(taskId, "paused", { pauseReason: "Verify folder", unresolved: ["folder"] });
    const begun = await store.beginSideEffect("key", intent);
    store.close();
    store = await openAgentStore(filename);
    assert.equal((await store.getTask(taskId))?.source, "voice");
    assert.deepEqual((await store.getTask(taskId))?.unresolved, ["folder"]);
    const [pending] = await store.listPending();
    assert.equal(pending?.pauseReason, "Verify folder");
    assert.deepEqual(pending?.outputRefs, checkpoint.outputRefs);
    assert.equal(pending?.steps[0]?.stepId, step.stepId);
    assert.deepEqual(await store.loadCheckpoint(taskId), checkpoint);
    assert.deepEqual(await store.getSideEffect("key"), begun);
    const updated = await store.updateStep(step.stepId, { status: "done" });
    assert.deepEqual(updated?.args, step.args);
    assert.equal(updated?.sideEffectKey, "key");
    const result = { status: "completed", summary: "Verified folder", verifiedAt: new Date().toISOString() } as const;
    const completed = await store.completeSideEffect("key", result);
    await store.setTaskStatus(taskId, "completed");
    store.close();
    store = await openAgentStore(filename);
    assert.deepEqual(await store.beginSideEffect("key", intent), completed);
    assert.deepEqual(await store.listPending(), []);
    assert.equal((await store.listTasks({ status: "completed" }))[0]?.taskId, taskId);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
