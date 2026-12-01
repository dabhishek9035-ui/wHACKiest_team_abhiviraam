import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type {
  CheckpointState, SideEffectRecord, StepRecord, StoreApi, TaskRecord, TaskSummaryItem,
} from "@pengu/contracts";
import { loadSchemaSql, openSqliteDatabase, SqliteStore, type Task } from "@pengu/store";
import { computeArgsHash } from "./policy/token.js";

export function defaultDatabasePath(): string {
  const base = process.platform === "win32"
    ? process.env.LOCALAPPDATA || path.join(homedir(), "AppData", "Local")
    : process.env.XDG_DATA_HOME || path.join(homedir(), ".local", "share");
  return path.join(base, "Pengu", "pengu.db");
}

export async function openAgentStore(
  filename = process.env.PENGU_DB_PATH || defaultDatabasePath(),
): Promise<StoreApi & { close(): void }> {
  await mkdir(path.dirname(filename), { recursive: true, mode: 0o700 });
  const db = await openSqliteDatabase(filename);
  try {
    db.transaction(() => {
      db.exec(loadSchemaSql());
      // The agent contract carries fields beyond the store's original domain model.
      db.exec(`
        CREATE TABLE IF NOT EXISTS agent_task_details (
          id TEXT PRIMARY KEY REFERENCES tasks(id), data TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS agent_step_details (
          id TEXT PRIMARY KEY REFERENCES steps(id), args TEXT, effect_key TEXT
        );
        CREATE TABLE IF NOT EXISTS agent_approval_details (
          id TEXT PRIMARY KEY REFERENCES approvals(id), step_id TEXT NOT NULL, reason TEXT NOT NULL
        );
      `);
    });
  } catch (error) {
    db.close();
    throw error;
  }
  const domain = new SqliteStore(db);
  function taskRecord(task: Task): TaskRecord {
    const row = db.get("SELECT data FROM agent_task_details WHERE id=?", [task.id]) as
      { data: string } | undefined;
    return {
      taskId: task.id, request: task.request, status: task.status,
      source: task.accountContext?.source === "voice" ? "voice" : "text",
      createdAt: task.createdAt, updatedAt: task.updatedAt, ...JSON.parse(row?.data ?? "{}"),
    };
  }
  function checkpoint(id: string): CheckpointState | null {
    const row = db.get("SELECT state FROM checkpoints WHERE task_id=?", [id]) as
      { state: string } | undefined;
    if (!row) return null;
    const state = JSON.parse(row.state);
    // Older store-only snapshots lack the executable plan used by the agent.
    return Array.isArray(state.plan) && typeof state.lastVerifiedState === "string" ? state : null;
  }
  function summary(task: Task): TaskSummaryItem {
    const saved = checkpoint(task.id);
    const details = taskRecord(task);
    return {
      taskId: task.id, request: task.request, status: task.status, updatedAt: task.updatedAt,
      summary: details.summary, unresolved: details.unresolved,
      pauseReason: details.pauseReason ?? saved?.pauseReason, outputRefs: saved?.outputRefs,
      steps: domain.listSteps(task.id).map(({ id, summary, tool, server, status }) =>
        ({ stepId: id, summary, tool, server, status })),
    };
  }
  function effect(key: string): SideEffectRecord | null {
    const row = db.get("SELECT intent, result, state, created_at FROM side_effects WHERE key=?", [key]) as
      { intent: string; result: string | null; state: SideEffectRecord["status"]; created_at: string } | undefined;
    if (!row) return null;
    const result = row.result ? JSON.parse(row.result) : undefined;
    return { key, intent: JSON.parse(row.intent), status: row.state,
      result, begunAt: row.created_at, completedAt: result?.verifiedAt };
  }
  let closed = false;
  return {
    close() {
      if (!closed) domain.close();
      closed = true;
    },
    async createTask({ taskId, request, source }) {
      return taskRecord(domain.createTask({ id: taskId, request, accountContext: { source } }));
    },
    async getTask(id) {
      const task = domain.getTask(id);
      return task && taskRecord(task);
    },
    async listTasks(filter) { return domain.listTasks(filter).map(summary); },
    async listRecentTasks(limit) {
      const rows = db.all("SELECT id FROM tasks ORDER BY created_at DESC, rowid DESC LIMIT ?", [limit]) as { id: string }[];
      return rows.reverse().map(({ id }) => summary(domain.getTask(id)!));
    },
    async listPending() { return domain.listPending().map(summary); },
    async setTaskStatus(id, status, options) {
      db.transaction(() => {
        const task = domain.getTask(id);
        if (!task) return;
        domain.setTaskStatus(id, status);
        if (options) {
          const { summary, unresolved, pauseReason } = taskRecord(task);
          db.run("INSERT INTO agent_task_details VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
            [id, JSON.stringify({ summary, unresolved, pauseReason, ...options })]);
        }
      });
    },
    async appendStep(step) {
      return db.transaction(() => {
        const saved = domain.appendStep(step.taskId, { ...step, id: step.stepId });
        db.run("INSERT INTO agent_step_details VALUES (?, ?, ?)",
          [step.stepId, JSON.stringify(step.args) ?? null, step.sideEffectKey ?? null]);
        return { ...step, createdAt: saved.createdAt, updatedAt: saved.updatedAt };
      });
    },
    async updateStep(stepId, patch) {
      return db.transaction(() => {
        const row = db.get(`SELECT s.task_id, d.args, d.effect_key FROM steps s
          LEFT JOIN agent_step_details d ON s.id=d.id WHERE s.id=?`, [stepId]) as
          { task_id: string; args: string | null; effect_key: string | null } | undefined;
        if (!row) return null;
        const saved = domain.updateStep(row.task_id, stepId, patch);
        if (patch.sideEffectKey !== undefined) {
          db.run(`INSERT INTO agent_step_details (id,effect_key) VALUES (?,?)
            ON CONFLICT(id) DO UPDATE SET effect_key=excluded.effect_key`, [stepId, patch.sideEffectKey]);
        }
        return { stepId, taskId: saved.taskId, tool: saved.tool ?? "", server: saved.server ?? "",
          kind: saved.kind ?? "read", status: saved.status, summary: saved.summary,
          args: row.args ? JSON.parse(row.args) : undefined, sideEffectKey: patch.sideEffectKey ?? row.effect_key ?? undefined,
          createdAt: saved.createdAt, updatedAt: saved.updatedAt } satisfies StepRecord;
      });
    },
    async saveCheckpoint(id, state) {
      db.run(`INSERT INTO checkpoints (task_id,state,saved_at) VALUES (?,?,?)
        ON CONFLICT(task_id) DO UPDATE SET state=excluded.state,saved_at=excluded.saved_at`,
        [id, JSON.stringify(state), state.updatedAt]);
    },
    async loadCheckpoint(id) { return checkpoint(id); },
    async recordApproval(record) {
      db.transaction(() => {
        const decision = record.decision === "approve" ? "approved"
          : record.decision === "deny" ? "denied" : record.decision;
        domain.recordApproval({ ...record, preview: { ...record.preview }, decision, issuedAt: record.createdAt });
        db.run(`INSERT INTO agent_approval_details VALUES (?,?,?)
          ON CONFLICT(id) DO UPDATE SET step_id=excluded.step_id,reason=excluded.reason`,
          [record.approvalId, record.stepId, record.reason]);
      });
    },
    async recordReceipt(record) {
      const row = db.get("SELECT args FROM agent_step_details WHERE id=?", [record.stepId]) as
        { args: string | null } | undefined;
      domain.recordReceipt({ id: record.receiptId, taskId: record.taskId, tool: record.tool,
        argsHash: computeArgsHash(JSON.parse(row?.args ?? "{}")), outcome: record.ok ? "ok" : "failed",
        detail: { ...record } });
    },
    async beginSideEffect(key, intent) {
      return db.transaction(() => {
        const now = new Date().toISOString();
        db.run(`INSERT INTO side_effects (key,task_id,tool,intent,state,created_at,updated_at)
          VALUES (?,?,?,?,'begun',?,?) ON CONFLICT(key) DO NOTHING`,
          [key, intent.taskId, intent.tool, JSON.stringify(intent), now, now]);
        return effect(key)!;
      });
    },
    async completeSideEffect(key, result) {
      return db.transaction(() => {
        db.run("UPDATE side_effects SET state=?,result=?,updated_at=? WHERE key=? AND state!='completed'",
          [result.status, JSON.stringify(result), result.verifiedAt, key]);
        return effect(key);
      });
    },
    async getSideEffect(key) { return effect(key); },
  };
}
