import { useEffect, useState } from "react";
import { GoogleConnection } from "./GmailConnectButton";
import type { ServerEvent } from "../state/wsClient";

interface Props {
  events: ServerEvent[];
  send: (event: { type: string; [key: string]: unknown }) => void;
  status: string;
}

export function SettingsPanel({ events, send, status }: Props) {
  const snapshot = [...events].reverse().find(event => event.type === "settings.state");
  const feedback = [...events].reverse().find(event => event.type === "settings.state" || event.code === "SETTINGS_ERROR");
  if (status !== "connected") return <p role="status">Connect to Pengu to manage settings.</p>;
  if (!snapshot) return <p role="status">{String(feedback?.message ?? "Waiting for settings from the agent…")}</p>;
  const settings = snapshot.settings as { readFolders?: string[]; permissionMode: string; privacy: boolean; language: string; browserProfile: string; modelProvider?: string; ollamaModel?: string };
  const languages = snapshot.languages as Record<string, string>;
  const profiles = snapshot.profiles as string[];
  const change = (patch: Record<string, string | boolean>) => send({ type: "settings.update", patch });
  return <div className="desktop-settings">
    {Boolean(snapshot.capsule) && <p>Context capsule · {String(snapshot.capsule)}</p>}
    <GoogleConnection service="gmail" events={events} send={send} manage />
    <GoogleConnection service="calendar" events={events} send={send} manage />
    <label>Chat provider<select value={settings.modelProvider ?? "sarvam"} onChange={e => change({ modelProvider: e.target.value })}>
      <option value="sarvam">Sarvam AI · GLM 5.3</option>
      <option value="ollama">Ollama · Local</option>
    </select></label>
    {settings.modelProvider === "ollama" && <OllamaModelPicker events={events} send={send} selected={settings.ollamaModel} />}
    {!snapshot.capsule && <fieldset className="folder-access"><legend>Folder access</legend>
      <p>Choose local folders Pengu can read with PowerShell, including their subfolders.</p>
      {(settings.readFolders ?? []).map(folder => <div className="folder-entry" key={folder}><span>{folder}</span> <button type="button" onClick={() =>
        send({ type: "settings.update", patch: { readFolders: settings.readFolders?.filter(path => path !== folder) } })}>Remove</button></div>)}
      <form onSubmit={event => {
        event.preventDefault();
        const folder = String(new FormData(event.currentTarget).get("folder") ?? "").trim();
        if (folder) send({ type: "settings.update", patch: { readFolders: [...(settings.readFolders ?? []), folder] } });
      }}><label>Local folder path<input name="folder" required placeholder="C:\Projects" /></label><button>Add folder</button></form>
      {settings.readFolders === undefined && <button onClick={() => send({ type: "settings.update", patch: { readFolders: [] } })}>Disable default folder access</button>}
    </fieldset>}
    <label>Permission mode<select value={settings.permissionMode} onChange={e => change({ permissionMode: e.target.value })}>
      <option value="manual">Manual Approval</option><option value="smart">Smart Access</option><option value="full">Full Access</option>
    </select></label>
    <p>{settings.permissionMode === "manual" ? "Review each state-changing action. Scoped reads can proceed." :
      settings.permissionMode === "smart" ? "Scoped folder creation and email drafts can proceed. Opening apps, searching the web, and changing tabs or pages require approval." :
      "Apps, browser actions, and pre-approved diagnostics run directly. Sending email and running commands without a Full Access grant require approval."}</p>
    <label>Interaction language<select value={settings.language} onChange={e => change({ language: e.target.value })}>
      {Object.entries(languages).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
    </select></label>
    {!snapshot.capsule && <label>Chrome profile<select value={settings.browserProfile} onChange={e => change({ browserProfile: e.target.value })}>
      {!profiles.includes(settings.browserProfile) && <option disabled>{settings.browserProfile}</option>}
      {profiles.map(profile => <option key={profile}>{profile}</option>)}
    </select></label>}
    <label><input type="checkbox" checked={settings.privacy} onChange={e => change({ privacy: e.target.checked })}/> Privacy Mode</label>
    <p>Privacy Mode allows typed Ollama chat and approved file tools. Browser, Google services, app launch, shell commands, and voice are unavailable.</p>
    {feedback?.code === "SETTINGS_ERROR" && <p role="alert">{String(feedback.message)}</p>}
  </div>;
}

function OllamaModelPicker({ events, send, selected }: Pick<Props, "events" | "send"> & { selected?: string }) {
  const result = events.findLast(event => event.type === "ollama.models");
  const [previousResult, setPreviousResult] = useState(result);
  const loading = !result || result === previousResult;
  const models = loading ? [] : result.models as { name: string; tools: boolean }[];
  const activeModel = models.find(model => model.name === selected);
  const error = loading ? undefined : result.error as string | undefined;

  useEffect(() => { send({ type: "ollama.models.request" }); }, [send]);

  return <div className="model-picker">
    <label>Installed Ollama model<select value={activeModel?.name ?? ""} disabled={!models.length}
      onChange={event => send({ type: "settings.update", patch: { ollamaModel: event.target.value } })}>
      {!activeModel && <option value="" disabled>Choose a model</option>}
      {models.map(model => <option key={model.name} value={model.name}>
        {model.name} · {model.tools ? "Chat and tools" : "Chat only"}
      </option>)}
    </select></label>
    <button type="button" disabled={loading} onClick={() => {
      setPreviousResult(result);
      send({ type: "ollama.models.request" });
    }}>Refresh models</button>
    <p role="status">{loading ? "Checking installed Ollama models…" : error ||
      (!models.length ? "No downloaded Ollama chat models found." : !activeModel && selected ? `${selected} is unavailable. Choose an installed model.` : null)}</p>
  </div>;
}
