import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, realpathSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { startAgent } from "../src/main.js";
import { AgentSettings } from "../src/settings.js";
import type { ClientMessage, DesktopSettings, ServerEvent } from "@pengu/contracts";

test("desktop settings control live agent approvals, scoped folder creation, language, profile and privacy", async t => {
  const dir = mkdtempSync(path.join(tmpdir(), "pengu-settings-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fixture = new URL("../../../mcp/local/config/", import.meta.url);
  const scopes = JSON.parse(readFileSync(new URL("local-scopes.json", fixture), "utf8"));
  scopes.fsRoots[0].path = dir;
  writeFileSync(path.join(dir, "local-scopes.json"), JSON.stringify(scopes));
  const commands = JSON.parse(readFileSync(new URL("command-allowlist.json", fixture), "utf8"));
  commands.defaults.cwd = dir;
  commands.commands.push({ ...commands.commands[0], id: "test.review", allowInFullAccess: false });
  writeFileSync(path.join(dir, "command-allowlist.json"), JSON.stringify(commands));
  const profileDir = path.join(dir, "Google", "Chrome", "User Data", "Profile 2");
  mkdirSync(profileDir, { recursive: true });
  const env = { PENGU_DB_PATH: path.join(dir, "agent.db"), PENGU_LOCAL_MCP_CONFIG: dir,
    PENGU_APPROVED_ROOTS: dir, LOCALAPPDATA: dir, SARVAM_API_KEY: "offline-test",
    PENGU_APPROVAL_SECRET: "test-only-approval-secret-0123456789", PENGU_WS_TOKEN: "test-only-socket-token" };
  for (const [key, value] of Object.entries(env)) {
    const prior = process.env[key];
    process.env[key] = value;
    t.after(() => { if (prior === undefined) delete process.env[key]; else process.env[key] = prior; });
  }
  const folder = path.join(dir, "reports");
  let proposal = { name: "fs_create_folder", arguments: JSON.stringify({ path: folder }) };
  let modelCalls = 0;
  const sarvamEnvFile = path.join(dir, ".env");
  let expectedChatKey = env.SARVAM_API_KEY;
  let ollamaCalls = 0;
  let remoteModel = false;
  let ollamaOffline = false;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (String(url).startsWith("http://127.0.0.1:11434/")) {
      if (String(url).endsWith("/api/tags")) {
        if (ollamaOffline) throw new TypeError("fetch failed");
        return Response.json({ models: ["fixture:latest", "chat-only:latest", "embedding:latest", "hosted:cloud", "remote-alias:latest", "removed:latest"]
          .map(name => ({ name })) });
      }
      const body = JSON.parse(String(init.body));
      if (String(url).endsWith("/api/show")) {
        if (body.model === "chat-only:latest") return Response.json({ capabilities: ["completion"] });
        if (body.model === "embedding:latest") return Response.json({ capabilities: ["embedding"] });
        if (body.model === "remote-alias:latest") return Response.json({ capabilities: ["completion"], remote_model: "cloud-only" });
        if (body.model === "removed:latest") return new Response(null, { status: 404 });
        assert.equal(body.model, "fixture:latest");
        return Response.json({ capabilities: ["completion", "tools"], remote_host: remoteModel ? "https://ollama.com" : undefined });
      }
      assert.equal(body.model, "fixture:latest");
      if (body.messages[0].content.startsWith("Check whether a proposed operation")) {
        const { request } = JSON.parse(body.messages[1].content);
        return Response.json({ choices: [{ message: { content: request.includes("Are you able to help?") ? "DENY" : "ALLOW" } }] });
      }
      if (/\n(?:hi|What can you do\?)\n/i.test(body.messages.at(-1).content)) {
        assert.equal(body.tools, undefined);
        assert.equal(body.messages.length, 2);
        return Response.json({ choices: [{ message: {
          content: '```json\n{"name":"browser_open_url","arguments":{"url":"https://example.com"}}\n```',
        } }] });
      }
      assert.deepEqual(body.tools.map(tool => tool.function.name).sort(), ["fs_create_folder", "fs_list_dir", "fs_read_file"]);
      const last = body.messages.at(-1);
      if (last.role !== "tool") {
        return Response.json({ choices: [{ message: {
          content: JSON.stringify({ name: "fs_list_dir", arguments: { path: dir } }),
        } }] });
      }
      assert.match(last.content, /local_tool_result/);
      ollamaCalls++;
      return Response.json({ choices: [{ message: { content: "Local reply." } }] });
    }
    const { messages } = JSON.parse(String(init.body));
    assert.equal(new Headers(init.headers).get("api-subscription-key"), expectedChatKey);
    assert.match(messages[0].content, /hi-IN/);
    modelCalls++;
    const message = messages.at(-1).role === "tool" ? { content: "Finished." } :
      { tool_calls: [{ id: "demo-call", type: "function", function: proposal }] };
    return Response.json({ choices: [{ message }] });
  });
  const voiceCalls: string[] = [];
  const agent = await startAgent({ port: 0, sarvamEnvFile, voice: {
    async transcribe(input) { voiceCalls.push(input.languageHint!); return { text: "demo", language: input.languageHint! }; },
    async synthesize(input) { voiceCalls.push(input.language); return { unsupported: true, reason: "test" }; },
  } });
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${agent.bound.port}?token=${env.PENGU_WS_TOKEN}`);
    await once(ws, "open", { signal: AbortSignal.timeout(5000) });
    async function exchange(message: ClientMessage, expected: ServerEvent["type"]): Promise<ServerEvent> {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { ws.removeEventListener("message", receive); reject(Error("Timeout waiting for " + expected)); }, 8000);
        function receive(event: MessageEvent) {
          const reply = JSON.parse(String(event.data)) as ServerEvent;
          if (reply.type !== expected && reply.type !== "error") return;
          ws.removeEventListener("message", receive);
          clearTimeout(timer);
          if (reply.type !== expected) reject(Error(JSON.stringify(reply)));
          else resolve(reply);
        }
        ws.addEventListener("message", receive);
        ws.send(JSON.stringify(message));
      });
    }
    const update = (patch: Partial<DesktopSettings>) => exchange({ type: "settings.update", patch }, "settings.state");
    const ask = (type: ServerEvent["type"]) => exchange({ type: "user.message", text: "Demo", source: "text" }, type);
    const initial = await exchange({ type: "settings.request" }, "settings.state");
    assert.ok(initial.type === "settings.state" && initial.profiles.includes("Profile 2"));
    assert.deepEqual(await exchange({ type: "ollama.models.request" }, "ollama.models"), {
      type: "ollama.models", models: [{ name: "chat-only:latest", tools: false }, { name: "fixture:latest", tools: true }],
    });
    ollamaOffline = true;
    const offline = await exchange({ type: "ollama.models.request" }, "ollama.models");
    assert.ok(offline.type === "ollama.models" && offline.models.length === 0 && offline.error?.includes("Cannot reach Ollama"));
    ollamaOffline = false;
    await update({ permissionMode: "manual", language: "hi-IN", browserProfile: "Profile 2" });
    const approval = await ask("approval.requested");
    expectedChatKey = "rotated-fixture-key";
    writeFileSync(sarvamEnvFile, "SARVAM_API_KEY=" + expectedChatKey);
    assert.ok(approval.type === "approval.requested");
    assert.deepEqual(approval.preview.args, { path: folder });
    assert.equal(existsSync(folder), false);
    await update({ modelProvider: "ollama", ollamaModel: "fixture:latest" });
    const stale = await exchange({ type: "approval.decision", approvalId: approval.approvalId, decision: "approve" }, "task.finished");
    assert.ok(stale.type === "task.finished" && stale.status === "paused");
    assert.equal(existsSync(folder), false);

    await update({ modelProvider: "sarvam" });
    const fresh = await ask("approval.requested");
    assert.ok(fresh.type === "approval.requested");
    await exchange({ type: "approval.decision", approvalId: fresh.approvalId, decision: "approve" }, "task.finished");
    assert.ok(existsSync(folder));
    await update({ permissionMode: "smart" });
    const second = path.join(dir, "smart");
    proposal.arguments = JSON.stringify({ path: second });
    await ask("task.finished");
    assert.ok(existsSync(second));
    proposal = { name: "browser_open_url", arguments: JSON.stringify({ url: "https://example.com", profile: "Default" }) };
    const browser = await ask("approval.requested");
    assert.ok(browser.type === "approval.requested");
    assert.deepEqual(browser.preview.args, { url: "https://example.com", profile: "Profile 2" });
    await exchange({ type: "approval.decision", approvalId: browser.approvalId, decision: "deny" }, "task.finished");
    for (const [name, args] of [
      ["browser_switch_tab", { tabId: 9 }],
      ["browser_navigate", { tabId: 9, url: "https://example.com" }],
      ["browser_search", { query: "Chrome docs" }],
    ] as const) {
      proposal = { name, arguments: JSON.stringify({ ...args, profile: "Default" }) };
      const preview = await ask("approval.requested");
      assert.ok(preview.type === "approval.requested");
      assert.deepEqual(preview.preview.args, { ...args, profile: "Profile 2" });
      await exchange({ type: "approval.decision", approvalId: preview.approvalId, decision: "deny" }, "task.finished");
    }
    for (const permissionMode of ["manual", "smart"] as const) {
      await update({ permissionMode });
      proposal = { name: "shell_run_restricted", arguments: JSON.stringify({ commandId: "sys.time" }) };
      const prompt = await ask("approval.requested");
      assert.ok(prompt.type === "approval.requested");
      await exchange({ type: "approval.decision", approvalId: prompt.approvalId, decision: "deny" }, "task.finished");
    }
    await update({ permissionMode: "full" });
    if (process.platform === "win32") {
      const repo = path.join(dir, "other repo");
      mkdirSync(repo);
      const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" });
      git("init", "-q");
      const file = path.join(repo, "feature.js");
      writeFileSync(file, "export function login() {}");
      git("add", "feature.js");
      writeFileSync(file, "export function unstagedVersion() {}");
      const before = git("ls-files", "--stage");
      const inspect = (text: string) => exchange({ type: "user.message", source: "text", text }, "task.finished");
      for (const text of [`git -C "${repo}" hook run pre-commit`, `classify staged changes in "${file}"`]) {
        const result = await inspect(text);
        assert.ok(result.type === "task.finished" && result.status === "completed" && result.summary?.includes("whack: add login in feature.js"), JSON.stringify(result));
      }
      assert.equal(git("ls-files", "--stage"), before);
      git("rm", "--cached", "-f", "feature.js");
      const empty = await inspect(`inspect staged changes in "${repo}"`);
      assert.ok(empty.type === "task.finished" && empty.summary?.includes("No staged changes"), JSON.stringify(empty));
    }
    proposal = { name: "shell_run_restricted", arguments: JSON.stringify({ commandId: "sys.time" }) };
    const diagnostic = await ask("task.finished");
    assert.ok(diagnostic.type === "task.finished" && diagnostic.status === "completed");
    proposal.arguments = JSON.stringify({ commandId: "test.review" });
    const review = await ask("approval.requested");
    assert.ok(review.type === "approval.requested");
    await exchange({ type: "approval.decision", approvalId: review.approvalId, decision: "deny" }, "task.finished");
    const manifest = agent.registry.getTool("browser_open_url")!.manifest;
    const input = { taskId: "t", stepId: "s", server: "local", tool: manifest.name, manifestEntry: manifest };
    assert.equal((await agent.gate.evaluate({ ...input, args: { url: "https://example.com" } })).outcome, "allow");
    assert.equal((await agent.gate.evaluate({ ...input, args: { url: "file:///blocked" } })).outcome, "deny");
    await exchange({ type: "tts.request", text: "demo", language: "en-IN" }, "tts.unsupported");
    await exchange({ type: "voice.audio", mime: "audio/webm", base64: "AA==" }, "voice.transcript");
    assert.deepEqual(voiceCalls, ["hi-IN", "hi-IN"]);
    await update({ privacy: true });
    const count = modelCalls;
    for (const request of [
      { type: "user.message", text: "private", source: "text" },
      { type: "task.resume", taskId: "private" },
      { type: "tts.request", text: "private", language: "hi-IN" },
      { type: "voice.audio", mime: "audio/webm", base64: "AA==" },
    ] as const) {
      const reply = await exchange(request, "error");
      assert.ok(reply.type === "error" && reply.message.includes("Privacy Mode"));
    }
    await update({ modelProvider: "ollama", ollamaModel: "fixture:latest" });
    const unsolicited: ServerEvent[] = [];
    const capture = (event: MessageEvent) => {
      const message = JSON.parse(String(event.data)) as ServerEvent;
      if (message.type === "approval.requested" || message.type === "task.step") unsolicited.push(message);
    };
    ws.addEventListener("message", capture);
    const greeting = await exchange({ type: "user.message", text: "hi", source: "text" }, "task.finished");
    ws.removeEventListener("message", capture);
    assert.ok(greeting.type === "task.finished" && greeting.summary === "Hi! How can I help?");
    assert.deepEqual(unsolicited, []);
    ws.addEventListener("message", capture);
    const capability = await exchange({ type: "user.message", text: "Are you able to help?", source: "text" }, "task.finished");
    ws.removeEventListener("message", capture);
    assert.ok(capability.type === "task.finished" && capability.summary?.includes("matches your request"));
    assert.deepEqual(unsolicited, []);
    const local = await ask("task.finished");
    assert.ok(local.type === "task.finished" && local.summary === "Local reply.");
    assert.equal(ollamaCalls, 1);
    remoteModel = true;
    const blocked = await ask("task.finished");
    assert.ok(blocked.type === "task.finished" && blocked.summary?.includes("downloaded Ollama chat model"));
    assert.equal(ollamaCalls, 1);
    assert.equal(modelCalls, count);
    assert.equal(voiceCalls.length, 2);
    assert.deepEqual(new AgentSettings().current, { permissionMode: "full", language: "hi-IN", browserProfile: "Profile 2", privacy: true,
      modelProvider: "ollama", ollamaModel: "fixture:latest" });
    const shared = path.join(realpathSync.native(dir), "chosen");
    const nested = path.join(shared, "nested");
    mkdirSync(nested, { recursive: true });
    writeFileSync(path.join(nested, "data [1].json"), "fixture contents");
    const savedFolders = await exchange({ type: "settings.update", requestId: "add-folder",
      patch: { readFolders: ['"' + shared + '"'] } }, "settings.state");
    assert.ok(savedFolders.type === "settings.state" && savedFolders.requestId === "add-folder");
    assert.deepEqual(savedFolders.settings.readFolders, [shared]);
    const listing = await agent.registry.invokeTool("fs_list_dir", { path: nested });
    assert.ok(listing.ok && JSON.stringify(listing.data).includes("data [1].json"), JSON.stringify(listing.error));
    const read = await agent.registry.invokeTool("fs_read_file", { path: path.join(nested, "data [1].json") });
    assert.ok(read.ok && JSON.stringify(read.data).includes("fixture contents"), JSON.stringify(read.error));
    assert.equal((await agent.registry.invokeTool("fs_list_dir", { path: dir })).ok, false);
    await update({ readFolders: [] });
    assert.equal((await agent.registry.invokeTool("fs_list_dir", { path: shared })).ok, false);
    await update({ readFolders: [dir] });
    ws.close();
  } finally {
    await agent.shutdown();
  }
});

test("Ollama executes next calendar and latest mail questions using verified results", async t => {
  const { completeWithOllama } = await import("../src/llm/ollama.js");
  const { buildUserTurnMessage, formatToolOutputForLlm } = await import("../src/llm/prompts.js");
  const tools = ["calendar_list_events", "gmail_search_threads", "gmail_read_thread"].map(name =>
    ({ type: "function" as const, function: { name, description: name, parameters: {} } }));
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (String(url).endsWith("/v1/chat/completions")) {
      const body = JSON.parse(String(init.body));
      assert.deepEqual(JSON.parse(body.messages[1].content), [{ subject: "Test mail", body: "Verified message" }]);
      return Response.json({ choices: [{ message: { content: "Verified message summary" } }] });
    }
    assert.match(String(url), /\/api\/show$/);
    return Response.json({ capabilities: ["completion"] });
  });
  for (const request of ["whats my next calender event", "whats in my event calender", "whats my latest mail?", "Can you summarize my latest mail?"]) {
    const calendar = request.includes("calender");
    const messages: import("../src/llm/prompts.js").ChatMessage[] = [
      buildUserTurnMessage(request, "text"),
    ];
    for (const [name, data] of calendar
      ? [["calendar_list_events", { events: [{ summary: "Project meeting", start: { date: "2026-12-02" } }] }]] as const
      : [["gmail_search_threads", { threads: [{ id: "from-search" }] }], ["gmail_read_thread", { messages: [{ subject: "Test mail", body: "Verified message" }] }]] as const) {
      const result = await completeWithOllama("fixture", messages, tools);
      const [call] = result.toolCalls;
      assert.equal(call?.name, name);
      if (calendar) assert.equal(call?.args.maxResults, request.includes("next") ? 1 : 5);
      if (name === "gmail_read_thread") assert.equal(call?.args.threadId, "from-search");
      messages.push({ role: "assistant", content: "", tool_calls: [{ id: call!.id, type: "function", function: { name, arguments: JSON.stringify(call!.args) } }] },
        { role: "tool", tool_call_id: call!.id, content: formatToolOutputForLlm(name, { untrusted: true, content: data }, true) });
    }
    const final = await completeWithOllama("fixture", messages, tools);
    assert.match(final.content, calendar ? /Project meeting/ : /Verified message/);
    assert.equal(final.toolCalls.length, 0);
    if (request.includes("summarize")) assert.equal(final.content, "Verified message summary");
    await assert.rejects(completeWithOllama("fixture", messages, tools, true), /Privacy Mode is on/);
    await assert.rejects(completeWithOllama("fixture", messages, []), /unavailable/);
  }
});
