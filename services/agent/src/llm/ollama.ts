import { randomUUID } from "node:crypto";
import { parseChatCompletion, type GlmCompletionResult } from "./glm-client.js";
import type { ChatMessage } from "./prompts.js";
import type { ModelVisibleToolDefinition } from "../mcp/registry.js";

const origin = "http://127.0.0.1:11434";

export async function completeWithOllama(
  model: string, messages: ChatMessage[], tools: ModelVisibleToolDefinition[],
): Promise<GlmCompletionResult> {
  if (/(?:-cloud|:cloud)$/i.test(model)) throw new Error("Choose a downloaded Ollama model.");
  async function post(route: string, body: object, timeout: number): Promise<Response> {
    try {
      return await fetch(origin + route, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(timeout),
      });
    } catch {
      throw new Error("Ollama did not respond. Check that it is running on 127.0.0.1:11434 and try again.");
    }
  }

  const response = await post("/api/show", { model }, 5000);
  if (response.status === 404) throw new Error("Ollama model " + model + " is missing. Download it or choose an installed model in Settings.");
  if (!response.ok) throw new Error("Could not verify the selected Ollama model.");
  const info = await response.json() as { remote_host?: string; remote_model?: string; capabilities?: string[] };
  if (info.remote_host || info.remote_model || !info.capabilities?.includes("completion")) {
    throw new Error("Choose a downloaded Ollama chat model.");
  }

  const enabledTools = info.capabilities.includes("tools") ? tools : [];
  const chat = await post("/v1/chat/completions", {
    model,
    messages: enabledTools.length ? messages : messages.map((message, index) => index === 0 && message.role === "system"
      ? { ...message, content: message.content + "\nThis chat has no tools. Respond with text only and explain the limitation if asked to perform an action." }
      : message),
    stream: false,
    ...(enabledTools.length ? { tools: enabledTools } : {}),
  }, 120_000);
  if (!chat.ok) throw new Error("Ollama could not complete this request (HTTP " + chat.status + ").");
  const result = parseChatCompletion(await chat.json(), enabledTools.length > 0);
  if (result.toolCalls.length || !enabledTools.length) return result;

  // Some Qwen templates emit the tool envelope as assistant text.
  const text = result.content.trim();
  const envelope = text.match(/^<tool_call>\s*([\s\S]*?)\s*<\/tool_call>$/)?.[1] ?? text;
  try {
    const call = JSON.parse(envelope) as { name?: unknown; arguments?: unknown } | null;
    if (call && enabledTools.some(tool => tool.function.name === call.name) &&
        call.arguments && typeof call.arguments === "object" && !Array.isArray(call.arguments)) {
      return {
        content: "", finishReason: "tool_calls", usedFallbackJsonParser: true,
        toolCalls: [{ id: "ollama_" + randomUUID(), name: String(call.name), args: call.arguments as Record<string, unknown> }],
      };
    }
  } catch {
    // Ordinary text replies are not JSON.
  }
  return result;
}
