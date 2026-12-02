import { useEffect, useState } from "react";
import { ActivityTimeline } from "../components/ActivityTimeline";
import { ApprovalModal } from "../components/ApprovalModal";
import { AvatarPicker } from "../components/AvatarPicker";
import { ChatPanel } from "../components/ChatPanel";
import { GmailConnectButton } from "../components/GmailConnectButton";
import { HistoryList } from "../components/HistoryList";
import { MetricsPanel } from "../components/MetricsPanel";
import { PendingTasks } from "../components/PendingTasks";
import { PeerPairing } from "../components/PeerPairing";
import type { AvatarPersistence } from "../state/avatar";
import { openCards, type PeerView } from "../state/peers";
import type { ServerEvent } from "../state/wsClient";

import { SettingsPanel } from "../components/SettingsPanel";

const TABS = ["Chat", "Friends", "Activity", "History", "Pending", "Metrics", "Settings"] as const;
export type Tab = (typeof TABS)[number];
interface WorkspaceProps { approval?: ServerEvent; onClose: () => void; defaultAvatarSrc: string; appliedAvatarSrc: string; persistence: AvatarPersistence; onAvatarApplied: (src: string) => void; events: ServerEvent[]; send: (event: { type: string; [key: string]: unknown }) => void; status: string; peers: PeerView; initialTab?: Tab; }
export function Workspace({ approval, onClose, defaultAvatarSrc, appliedAvatarSrc, persistence, onAvatarApplied, events, send, status, peers, initialTab = "Chat" }: WorkspaceProps) {
  const [tab, setTab] = useState<Tab>(initialTab);
  useEffect(() => setTab(initialTab), [initialTab]);
  const waiting = openCards(peers).length;
  useEffect(() => {
    if (status === "connected" && tab === "Settings") send({ type: "settings.request" });
  }, [send, status, tab]);
  const active = events.find(event => event.type === "settings.state")?.settings as
    { language: string; privacy: boolean } | undefined;
  return <section className="workspace" aria-label="Workspace"><div className="panel-head"><strong>Pengu workspace</strong><button type="button" onClick={onClose}>Close</button></div>
    {active && status === "connected" && <small>{active.language} · {active.privacy ? "Privacy Mode" : "Cloud-assisted"}</small>}
    <GmailConnectButton events={events} send={send}/>
    <AvatarPicker defaultSrc={defaultAvatarSrc} appliedSrc={appliedAvatarSrc} persistence={persistence} onApplied={onAvatarApplied}/>
    <div className="tabs" role="tablist" aria-label="Workspace sections">{TABS.map((name) => <button key={name} type="button" role="tab" aria-selected={tab === name} onClick={() => { setTab(name); if (name === "History") send({ type: "task.list.request", filter: "all" }); if (name === "Pending") send({ type: "task.list.request", filter: "pending" }); if (name === "Friends") send({ type: "peer.list.request" }); }}>{name}{name === "Friends" && waiting ? <span className="tab-badge" aria-label={`${waiting} waiting`}>{waiting}</span> : null}</button>)}</div>
    <div className="tab-panel" role="tabpanel">{tab === "Chat" ? <ChatPanel events={events} send={send} status={status} peers={peers}/> : tab === "Activity" ? <ActivityTimeline events={events}/> : tab === "History" ? <HistoryList events={events}/> : tab === "Settings" ? <SettingsPanel events={events} send={send} status={status}/> : tab === "Metrics" ? <MetricsPanel events={events} send={send} status={status}/> : tab === "Friends" ? (status === "connected" ? <PeerPairing peers={peers} events={events} send={send}/> : <p role="status">Waiting for the local Pengu agent to reconnect.</p>) : <PendingTasks events={events} send={send}/>}</div>
    {approval ? <ApprovalModal event={approval} send={send}/> : null}
  </section>;
}
