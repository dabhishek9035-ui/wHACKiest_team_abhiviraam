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
  const settings = snapshot.settings as { permissionMode: string; privacy: boolean; language: string; browserProfile: string; modelProvider?: string; ollamaModel?: string };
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
    {settings.modelProvider === "ollama" && <form className="request-actions" key={settings.ollamaModel} onSubmit={event => {
      event.preventDefault();
      const name = new FormData(event.currentTarget).get("model");
      if (typeof name === "string") change({ ollamaModel: name.trim() });
    }}>
      <label>Installed Ollama model <input name="model" required maxLength={120} defaultValue={settings.ollamaModel} /></label>
      <button type="submit">Save model</button>
    </form>}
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
