/**
 * owner: M1 (Ronit Kapar)
 * purpose: Sidecar bootstrap wiring config, MCP registry, PolicyApprovalGate, Sarvam GLM client, AgentRuntimeLoop, optional M3 VoiceService, and authenticated WS server.
 */

import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { parseEnv } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import type {
  ApprovalRecord,
  CheckpointState,
  ReceiptRecord,
  SideEffectIntent,
  SideEffectRecord,
  SideEffectResult,
  StepRecord,
  StoreApi,
  TaskRecord,
  TaskState,
  TaskSummaryItem,
  VoiceService,
} from "@pengu/contracts";
import { completeWithOllama } from "./llm/ollama.js";
import { createGlmClient } from "./llm/glm-client.js";
import { McpToolRegistry } from "./mcp/registry.js";
import { PolicyApprovalGate } from "./policy/approval-gate.js";
import type { ScopeConfig } from "./policy/scope.js";
import { stagedInspection } from "./runtime/staged-inspection.js";
import { AgentRuntimeLoop } from "./runtime/loop.js";
import { PeerHub } from "./peer/hub.js";
import { GoogleAuthorization } from "./google-authorization.js";
import { resolveWsAuthToken } from "./server/auth.js";
import { AgentWsServer } from "./server/ws.js";
import { createVoiceService } from "./voice/routes.js";
import { defaultDatabasePath, openAgentStore } from "./store.js";
import { AgentSettings } from "./settings.js";

/**
 * Ephemeral StoreApi for callers that explicitly request it, including runtime tests.
 */
export function createFallbackMemoryStore(): StoreApi {
  const tasks = new Map<string, TaskRecord>();
  const steps = new Map<string, StepRecord>();
  const checkpoints = new Map<string, CheckpointState>();
  const approvals = new Map<string, ApprovalRecord>();
  const receipts: ReceiptRecord[] = [];
  const sideEffects = new Map<string, SideEffectRecord>();

  const toSummary = (task: TaskRecord): TaskSummaryItem => {
    const taskSteps = Array.from(steps.values())
      .filter((s) => s.taskId === task.taskId)
      .map((s) => ({
        stepId: s.stepId,
        summary: s.summary,
        tool: s.tool,
        server: s.server,
        status: s.status,
      }));
    const cp = checkpoints.get(task.taskId);
    return {
      taskId: task.taskId,
      request: task.request,
      status: task.status,
      steps: taskSteps,
      summary: task.summary,
      unresolved: task.unresolved,
      pauseReason: task.pauseReason ?? cp?.pauseReason,
      updatedAt: task.updatedAt,
      outputRefs: cp?.outputRefs,
    };
  };

  return {
    async createTask(input) {
      const now = new Date().toISOString();
      const rec: TaskRecord = {
        taskId: input.taskId,
        request: input.request,
        source: input.source,
        status: "received",
        createdAt: now,
        updatedAt: now,
      };
      tasks.set(input.taskId, rec);
      return rec;
    },
    async getTask(taskId) {
      return tasks.get(taskId) ?? null;
    },
    async listTasks(filter) {
      return Array.from(tasks.values())
        .filter((t) => (!filter?.status ? true : t.status === filter.status))
        .map(toSummary);
    },
    async listPending() {
      const pendingStates = new Set<TaskState>([
        "received",
        "planned",
        "running",
        "awaiting_approval",
        "paused",
      ]);
      return Array.from(tasks.values())
        .filter((t) => pendingStates.has(t.status))
        .map(toSummary);
    },
    async appendStep(step) {
      const now = new Date().toISOString();
      const rec: StepRecord = { ...step, createdAt: now, updatedAt: now };
      steps.set(step.stepId, rec);
      return rec;
    },
    async updateStep(stepId, patch) {
      const rec = steps.get(stepId);
      if (!rec) return null;
      Object.assign(rec, patch, { updatedAt: new Date().toISOString() });
      return rec;
    },
    async saveCheckpoint(taskId, state) {
      checkpoints.set(taskId, state);
    },
    async loadCheckpoint(taskId) {
      return checkpoints.get(taskId) ?? null;
    },
    async recordApproval(record) {
      approvals.set(record.approvalId, record);
    },
    async recordReceipt(record) {
      receipts.push(record);
    },
    async beginSideEffect(key: string, intent: SideEffectIntent) {
      const rec: SideEffectRecord = {
        key,
        intent,
        status: "begun",
        begunAt: new Date().toISOString(),
      };
      sideEffects.set(key, rec);
      return rec;
    },
    async completeSideEffect(key: string, result: SideEffectResult) {
      const rec = sideEffects.get(key);
      if (!rec) return null;
      rec.status = result.status;
      rec.result = result;
      rec.completedAt = result.verifiedAt;
      return rec;
    },
    async getSideEffect(key) {
      return sideEffects.get(key) ?? null;
    },
    async setTaskStatus(taskId, status, options) {
      const rec = tasks.get(taskId);
      if (!rec) return;
      rec.status = status;
      if (options?.pauseReason !== undefined) rec.pauseReason = options.pauseReason;
      if (options?.summary !== undefined) rec.summary = options.summary;
      if (options?.unresolved !== undefined) rec.unresolved = options.unresolved;
      rec.updatedAt = new Date().toISOString();
    },
  };
}

export interface StartAgentOptions {
  store?: StoreApi;
  voice?: VoiceService;
  scopeConfig?: ScopeConfig;
  port?: number;
  sarvamEnvFile?: string;
}

export async function startAgent(options: StartAgentOptions = {}) {
  const approvalSecret = process.env.PENGU_APPROVAL_SECRET ?? "";
  const wsAuthToken = resolveWsAuthToken(process.env.PENGU_WS_TOKEN);

  const name = process.env.PENGU_CAPSULE || "";
  if (name && (!/^[a-z][a-z0-9-]{0,39}$/.test(name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(name))) {
    throw new Error("Choose a capsule name of 1–40 lowercase ASCII letters, digits or hyphens, starting with a letter.");
  }
  let capsule: { name: string; directory: string } | undefined;
  if (name) {
    const base = path.join(path.dirname(defaultDatabasePath()), "capsules");
    mkdirSync(base, { recursive: true });
    const directory = path.join(realpathSync.native(base), name);
    mkdirSync(directory, { recursive: true });
    if (realpathSync.native(directory) !== directory) throw new Error("Capsule directory is redirected.");
    capsule = { name, directory };
  }

  // 32, not 16: mcp/gmail and mcp/peer refuse shorter secrets, so a 16-char
  // secret would start fine and then deny every send.
  if (!approvalSecret || approvalSecret.length < 32) {
    throw new Error(
      "PENGU_APPROVAL_SECRET must be set (>=32 chars) in environment before starting @pengu/agent."
    );
  }

  const registry = new McpToolRegistry();
  let closeOwnedStore = () => {};
  async function openOwnedStore() {
    const owned = await openAgentStore(capsule && path.join(capsule.directory, "pengu.db"));
    closeOwnedStore = owned.close;
    return owned;
  }
  const store = options.store ?? await openOwnedStore();
  try {
    return await startServices(options, store, registry, approvalSecret, wsAuthToken, closeOwnedStore, capsule);
  } catch (error) {
    try {
      await registry.closeAll();
    } finally {
      closeOwnedStore();
    }
    throw error;
  }
}

async function startServices(
  options: StartAgentOptions, store: StoreApi, registry: McpToolRegistry,
  approvalSecret: string, wsAuthToken: string, closeOwnedStore: () => void,
  capsule?: { name: string; directory: string },
) {

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const projectRoot = path.resolve(currentDir, "../../../");
  const googleDist = path.join(projectRoot, "mcp", "gmail", "dist");
  const credentialDir = capsule && path.join(capsule.directory, "google");
  const gmailAuthEntry = path.join(projectRoot, "mcp", "gmail", "dist", "auth.js");
  let isGmailConnected: () => Promise<boolean> = async () => false;
  if (existsSync(gmailAuthEntry)) {
    try {
      const gmailAuth = await import(pathToFileURL(gmailAuthEntry).href) as {
        isGmailConnected: () => Promise<boolean>;
      };
      isGmailConnected = gmailAuth.isGmailConnected;
    } catch (err) {
      console.warn(
        "[pengu-agent] Gmail credential status is unavailable:",
        err instanceof Error ? err.message : String(err)
      );
    }
  }
  // The config lives under src/mcp in development; tsc does not copy JSON files
  // into dist, so compiled startup needs the source-tree fallback.
  const settings = new AgentSettings(capsule && path.join(capsule.directory, "settings.json"), undefined, capsule?.name);
  const configCandidates = [
    path.join(currentDir, "mcp", "servers.config.json"),
    path.resolve(currentDir, "..", "src", "mcp", "servers.config.json"),
  ];
  const serversConfigPath =
    configCandidates.find((candidate) => existsSync(candidate)) ??
    path.join(currentDir, "mcp", "servers.config.json");
  try {
    await registry.loadFromConfigFile(serversConfigPath, capsule && path.join(capsule.directory, "files"), credentialDir, capsule ? undefined : settings.filename);
  } catch (err) {
    if (capsule) throw err;
    console.warn(
      "[pengu-agent] Could not load MCP servers from servers.config.json (expected until M3/M4 servers are built):",
      err instanceof Error ? err.message : String(err)
    );
  }

  function localToolIds(tool: string, field: string): string[] {
    const registered = registry.getTool(tool);
    if (registered?.server !== "local") return [];
    const properties = registered.inputSchema.properties as Record<string, { enum?: unknown; examples?: unknown; const?: unknown }> | undefined;
    const schema = properties?.[field];
    if (typeof schema?.const === "string") return [schema.const];
    const values = schema?.enum ?? schema?.examples;
    return Array.isArray(values) ? values.filter((id): id is string => typeof id === "string") : [];
  }

  const scopeConfig: ScopeConfig = options.scopeConfig ?? {
    grantedScopes: [
      "gmail:read",
      "calendar:read",
      "calendar:create",
      "drive:read",
      "gmail:compose",
      "gmail:send",
      "fs:approved_roots",
      "browser:http_https",
      "app:allowlist",
      "shell:allowlist",
      "peer:read",
      "peer:send",
      "peer:pair",
    ],
    approvedRoots: capsule ? [path.join(capsule.directory, "files")] : (process.env.PENGU_APPROVED_ROOTS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    get selectedReadFolders() { return settings.current.readFolders; },
    fileReadRoots: localToolIds("fs_read_file", "root"),
    allowlistedApps: localToolIds("app_launch", "appId"),
    allowlistedShellCommands: localToolIds("shell_run_restricted", "commandId"),
  };

  let wsServer: AgentWsServer;
  const googleAuthorization = new GoogleAuthorization(googleDist, credentialDir, registry,
    event => wsServer?.broadcast(event));
  let gmailAuthProcess: ChildProcess | null = null;

  const gate = new PolicyApprovalGate({
    permissionMode: () => settings.current.permissionMode,
    approvalSecret,
    scopeConfig,
    store,
    invokePreview: async (_server, previewTool, args) => {
      const res = await registry.invokeTool(previewTool, args);
      if (!res.ok || !res.data || typeof res.data !== "object") {
        throw new Error(res.error?.message ?? "Preview tool returned no data.");
      }
      return res.data as Record<string, unknown>;
    },
    onInvalidated: (approvalId, reason) => {
      wsServer?.broadcast({
        type: "approval.invalidated",
        approvalId,
        reason,
      });
    },
  });

  const offlineTools = new Set(["fs_read_file", "fs_list_dir", "fs_create_folder"]);
  const toolAvailable = (name: string) => !settings.current.privacy ||
    (settings.current.modelProvider === "ollama" && registry.getTool(name)?.server === "local" &&
      offlineTools.has(name));
  const runtime = new AgentRuntimeLoop({
    glm: { complete(messages, tools) {
      const inspection = stagedInspection(messages, tools);
      if (inspection) return Promise.resolve(inspection);
      const current = settings.current;
      const now = new Date();
      const timeContext = " Current date and time: " + now.toISOString() + ". System time zone: " +
        Intl.DateTimeFormat().resolvedOptions().timeZone + ".";
      const localized = messages.map(m => m.role === "system"
        ? { ...m, content: m.content + "\nRespond in the interaction language " + current.language +
            ". Current permission mode: " + current.permissionMode +
            ". For clear user requests, propose the tool directly. The local gate shows any required approval dialog. Ask for missing information when necessary." + timeContext +
            (current.readFolders ? "\nUse fs_list_dir and fs_read_file for PowerShell reads. Selected read-only folders: " + JSON.stringify(current.readFolders) : "") }
        : m);
      if (current.modelProvider === "ollama") {
        return completeWithOllama(current.ollamaModel, localized, tools, current.privacy);
      }
      settings.requireCloud();
      let apiKey = process.env.SARVAM_API_KEY ?? "";
      if (options.sarvamEnvFile && existsSync(options.sarvamEnvFile)) {
        apiKey = parseEnv(readFileSync(options.sarvamEnvFile, "utf8")).SARVAM_API_KEY ?? apiKey;
      }
      const glm = createGlmClient({ apiKey });
      return glm.complete(localized, tools);
    } },
    toolAvailable,
    modelRoute: () => JSON.stringify([settings.current.modelProvider,
      settings.current.modelProvider === "ollama" ? settings.current.ollamaModel : null, settings.current.privacy]),
    browserProfile: () => settings.current.browserProfile,
    capsuleFolder: capsule && path.join(capsule.directory, "files"),
    registry,
    gate,
    store,
    emit: (event) => wsServer?.broadcast(event),
  });

  // Pengu Meets Pengu: polls mcp/peer directly every 2 s. Never calls the model.
  const peers = new PeerHub({
    registry,
    runtime,
    emit: (event) => wsServer?.broadcast(event),
    privacy: () => settings.current.privacy,
  });

  wsServer = new AgentWsServer({
    host: "127.0.0.1",
    port: options.port ?? Number(process.env.PENGU_WS_PORT ?? 7777),
    authToken: capsule ? wsAuthToken + ":" + capsule.name : wsAuthToken,
    runtime,
    store,
    voice: options.voice ?? createVoiceService(),
    settings,
    googleAuth: event => googleAuthorization.handle(event),
    peers,
    isGmailConnected,
    startGmailAuth: () => {
      if (gmailAuthProcess && gmailAuthProcess.exitCode === null) return false;
      const authEntry = path.join(projectRoot, "mcp", "gmail", "dist", "auth-cli.js");
      if (!existsSync(authEntry)) return false;
      const child = spawn(process.execPath, [authEntry], {
        cwd: projectRoot,
        env: { ...process.env },
        stdio: ["ignore", "ignore", "pipe"],
        windowsHide: true,
      });
      let authError = "";
      child.stderr?.on("data", (chunk) => {
        authError = `${authError}${String(chunk)}`.slice(-4000);
      });
      gmailAuthProcess = child;
      child.once("error", () => {
        if (gmailAuthProcess === child) gmailAuthProcess = null;
        wsServer?.broadcast({
          type: "gmail.auth.status",
          status: "failed",
          message: "Could not start Google sign-in. Check the agent setup and try again.",
        });
      });
      child.once("close", async (code) => {
        if (gmailAuthProcess === child) gmailAuthProcess = null;
        const connected = code === 0 && await isGmailConnected();
        wsServer?.broadcast({
          type: "gmail.auth.status",
          status: connected ? "connected" : "failed",
          message: connected
            ? "Gmail is connected."
            : authError.includes("access_denied")
              ? "Google denied sign-in. If this OAuth app is in Testing, add this Google account under Google Cloud Console → Google Auth Platform → Audience → Test users. A Workspace administrator can also block access."
              : "Google sign-in did not complete. Select Connect Gmail to try again.",
        });
      });
      return true;
    },
  });

  const bound = await wsServer.start();
  await peers.start().catch((err) => {
    console.warn("[pengu-agent] Pengu friends unavailable:", err instanceof Error ? err.message : String(err));
  });
  console.log(
    `[pengu-agent] Listening on ws://${bound.host}:${bound.port} (auth token active, never logged)`
  );

  const shutdown = async () => {
    peers.stop();
    googleAuthorization.close();
    if (gmailAuthProcess && !gmailAuthProcess.killed) {
      gmailAuthProcess.kill();
      gmailAuthProcess = null;
    }
    try {
      await wsServer.stop();
      await registry.closeAll();
    } finally {
      closeOwnedStore();
    }
  };

  process.once("SIGINT", () => void shutdown().finally(() => process.exit(0)));
  process.once("SIGTERM", () => void shutdown().finally(() => process.exit(0)));

  return { bound, wsServer, runtime, registry, gate, store, peers, shutdown };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
) {
  void startAgent({ sarvamEnvFile: fileURLToPath(new URL("../../../.env", import.meta.url)) }).catch((err) => {
    console.error("[pengu-agent] Fatal startup error:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
