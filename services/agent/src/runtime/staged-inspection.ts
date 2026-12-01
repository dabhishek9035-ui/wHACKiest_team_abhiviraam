import { randomUUID } from "node:crypto";
import type { GlmCompletionResult } from "../llm/glm-client.js";
import type { ChatMessage } from "../llm/prompts.js";
import type { ModelVisibleToolDefinition } from "../mcp/registry.js";

// Resolve only explicit inspection requests from the current user turn.
export function stagedInspection(messages: ChatMessage[], tools: ModelVisibleToolDefinition[]): GlmCompletionResult | undefined {
  const request = messages.findLast(message => message.role === "user")?.content
    .replace(/^\[TRUSTED_USER_REQUEST[^\n]*\]\n/, "").replace(/\n\[\/TRUSTED_USER_REQUEST\]$/, "").trim() ?? "";
  const command = request.match(/^(?:please\s+)?(?:run\s+)?(?:git hook run pre-commit|(?:check|inspect|classify|analyze) (?:the )?staged changes)(?:\s+(?:in|for|at)\s+(.+))?$/i);
  const gitC = request.match(/^git -C (.+) hook run pre-commit$/i);
  if (!command && !gitC) return;
  const target = (gitC?.[1] ?? command?.[1] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2");
  if (target && !/^[A-Za-z]:[\\/]/.test(target)) throw new Error("Provide the full Windows path to the repository or staged file.");
  const last = messages.at(-1);
  if (last?.role === "tool") {
    // Successful shell output is fenced as untrusted data. Render it without another model turn.
    const fenced = last.content.match(/\n(\{[^\n]*\})\n\[\/UNTRUSTED_EXTERNAL_DATA\]$/);
    const result = fenced ? JSON.parse(fenced[1]!) : JSON.parse(last.content).result;
    if (!result?.ok || result.commandId !== "git.staged") throw new Error(result?.reason ?? result?.error ?? "Staged inspection failed.");
    // Git forwards hook stdout to stderr.
    const output = [result.stdoutHead, result.stderrHead].filter(Boolean).join("\n").trim();
    return { content: output, toolCalls: [], finishReason: "stop", usedFallbackJsonParser: false };
  }
  if (!tools.some(tool => tool.function.name === "shell_run_restricted")) {
    throw new Error("PowerShell inspection is unavailable here. Check Privacy Mode and the local service.");
  }
  return { content: "", finishReason: "tool_calls", usedFallbackJsonParser: false,
    toolCalls: [{ id: randomUUID(), name: "shell_run_restricted", args: { commandId: "git.staged", args: target ? { target } : {} } }] };
}
