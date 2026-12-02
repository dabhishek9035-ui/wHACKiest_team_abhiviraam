/**
 * owner: M1 (Ronit Kapar)
 * purpose: Frozen WebSocket JSON protocol types for UI <-> Agent (Section 7.1).
 */

import type { ApprovalDecision, ApprovalPreview } from "./approval.js";
import type { TaskState } from "./store-api.js";
import type { PeerClientMessage, PeerServerEvent } from "./peer.js";

export type MessageSource = "text" | "voice";

export type StepKind = "read" | "routine" | "consequential";

export type StepStatus =
  | "planned"
  | "running"
  | "awaiting_approval"
  | "done"
  | "failed"
  | "skipped";

export type TaskTerminalStatus =
  | "completed"
  | "partial"
  | "failed"
  | "cancelled"
  | "paused";

export type PetState =
  | "idle"
  | "listening"
  | "thinking"
  | "executing"
  | "awaiting_approval"
  | "completed"
  | "failed";

export interface TaskStepSummary {
  stepId: string;
  summary: string;
  tool?: string;
  server?: string;
  status: StepStatus;
}

/**
 * Minimum persisted task payload returned in task.list (Section 7.1).
 * Must never include secrets or unnecessary private message contents.
 */
export interface TaskSummaryItem {
  summary?: string;
  unresolved?: string[];
  taskId: string;
  request: string;
  status: TaskState;
  steps: TaskStepSummary[];
  pauseReason?: string;
  updatedAt?: string;
  outputRefs?: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Client -> Server Messages
// ---------------------------------------------------------------------------

export interface UserMessageClientEvent {
  type: "user.message";
  taskId?: string;
  text: string;
  source: MessageSource;
}

export interface ApprovalDecisionClientEvent {
  type: "approval.decision";
  approvalId: string;
  decision: ApprovalDecision;
}

export interface TaskListRequestClientEvent {
  type: "task.list.request";
  filter?: "pending" | "all";
}

export interface TaskResumeClientEvent {
  type: "task.resume";
  taskId: string;
}

export interface TaskCancelClientEvent {
  type: "task.cancel";
  taskId: string;
}

export interface VoiceAudioClientEvent {
  type: "voice.audio";
  mime: string;
  base64: string;
  languageHint?: string;
}

export interface TtsRequestClientEvent {
  requestId?: string;
  type: "tts.request";
  text: string;
  language: string;
}

export interface GmailAuthStatusRequestClientEvent {
  type: "gmail.auth.status.request";
}

export interface GmailAuthStartClientEvent {
  type: "gmail.auth.start";
}

export type GoogleService = "gmail" | "calendar";

export interface GoogleAuthClientEvent {
  type: "google.auth.status.request" | "google.auth.start" | "google.auth.disconnect";
  service: GoogleService;
}

export interface DesktopSettings {
  readFolders?: string[];
  modelProvider: "sarvam" | "ollama";
  ollamaModel: string;
  permissionMode: "manual" | "smart" | "full";
  language: string;
  privacy: boolean;
  browserProfile: string;
}

export interface MetricRequestEntry {
  id: number;
  timestamp: string;
  action: string;
  latencyMs: number;
  ok: boolean;
  detail?: string;
}

export interface MetricsSnapshot {
  startedAt: string;
  uptimeSec: number;
  requestsPerMinute: number;
  totalRequests: number;
  totalErrors: number;
  errorsLastMinute: number;
  errorRate: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  activeUsers: number;
  inFlightRequests: number;
  recentRequests: MetricRequestEntry[];
}

export type ClientMessage =
  | { type: "metrics.request" }
  | { type: "settings.request" }
  | { type: "ollama.models.request" }
  | { type: "settings.update"; patch: Partial<DesktopSettings> }
  | UserMessageClientEvent
  | ApprovalDecisionClientEvent
  | TaskListRequestClientEvent
  | TaskResumeClientEvent
  | TaskCancelClientEvent
  | VoiceAudioClientEvent
  | TtsRequestClientEvent
  | GmailAuthStatusRequestClientEvent
  | GmailAuthStartClientEvent
  | GoogleAuthClientEvent
  | PeerClientMessage;

// ---------------------------------------------------------------------------
// Server -> Client Events
// ---------------------------------------------------------------------------

export interface TaskCreatedServerEvent {
  type: "task.created";
  taskId: string;
  request: string;
}

export interface TaskStepServerEvent {
  type: "task.step";
  taskId: string;
  stepId: string;
  tool: string;
  server: string;
  kind: StepKind;
  status: StepStatus;
  summary: string;
}

export interface ApprovalRequestedServerEvent {
  type: "approval.requested";
  approvalId: string;
  taskId: string;
  preview: ApprovalPreview;
  reason: string;
  expiresAt: string;
}

export interface ApprovalInvalidatedServerEvent {
  type: "approval.invalidated";
  approvalId: string;
  reason: string;
}

export interface TaskFinishedServerEvent {
  type: "task.finished";
  taskId: string;
  status: TaskTerminalStatus;
  summary: string;
  unresolved: string[];
}

export interface TaskListServerEvent {
  type: "task.list";
  tasks: TaskSummaryItem[];
}

export interface PetStateServerEvent {
  type: "pet.state";
  state: PetState;
}

export interface VoiceTranscriptServerEvent {
  type: "voice.transcript";
  text: string;
  language: string;
}

export interface TtsAudioServerEvent {
  requestId?: string;
  type: "tts.audio";
  mime: string;
  base64: string;
}

export interface TtsUnsupportedServerEvent {
  requestId?: string;
  type: "tts.unsupported";
  reason: string;
}

export interface GmailAuthStatusServerEvent {
  type: "gmail.auth.status";
  status: "connected" | "not_connected" | "starting" | "failed";
  message: string;
}

export interface GoogleAuthStatusServerEvent {
  type: "google.auth.status";
  service: GoogleService;
  status: "connected" | "not_connected" | "starting" | "failed" | "unavailable";
  message: string;
}

export interface ErrorServerEvent {
  requestId?: string;
  type: "error";
  code: string;
  message: string;
}

export type ServerEvent =
  | { type: "metrics.state"; snapshot: MetricsSnapshot }
  | { type: "settings.state"; capsule?: string; settings: DesktopSettings; profiles: string[]; languages: Record<string, string> }
  | { type: "ollama.models"; models: { name: string; tools: boolean }[]; error?: string }
  | TaskCreatedServerEvent
  | TaskStepServerEvent
  | ApprovalRequestedServerEvent
  | ApprovalInvalidatedServerEvent
  | TaskFinishedServerEvent
  | TaskListServerEvent
  | PetStateServerEvent
  | VoiceTranscriptServerEvent
  | TtsAudioServerEvent
  | TtsUnsupportedServerEvent
  | GmailAuthStatusServerEvent
  | GoogleAuthStatusServerEvent
  | ErrorServerEvent
  | PeerServerEvent;
