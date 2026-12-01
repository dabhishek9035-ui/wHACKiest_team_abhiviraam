import { useEffect, useState } from "react";
import { ActivityTimeline } from "../components/ActivityTimeline";
import { ApprovalModal } from "../components/ApprovalModal";
import { AvatarPicker } from "../components/AvatarPicker";
import { ChatPanel } from "../components/ChatPanel";
import { GmailConnectButton } from "../components/GmailConnectButton";
import { HistoryList } from "../components/HistoryList";
import { PendingTasks } from "../components/PendingTasks";
import type { AvatarPersistence } from "../state/avatar";
import type { ServerEvent } from "../state/wsClient";

import { SettingsPanel } from "../components/SettingsPanel";

const TABS = ["Chat", "Activity", "History", "Pending", "Settings"] as const;
type Tab = (typeof TABS)[number];
interface WorkspaceProps { onClose: () => void; defaultAvatarSrc: string; appliedAvatarSrc: string; persistence: AvatarPersistence; onAvatarApplied: (src: string) => void; events: ServerEvent[]; send: (event: { type: string; [key: string]: unknown }) => void; status: string; }
export function Workspace({ onClose, defaultAvatarSrc, appliedAvatarSrc, persistence, onAvatarApplied, events, send, status }: WorkspaceProps) {
  const [tab, setTab] = useState<Tab>("Chat");
  const [decidedApprovals, setDecidedApprovals] = useState<string[]>([]);
  useEffect(() => {
    if (status === "connected" && tab === "Settings") send({ type: "settings.request" });
  }, [send, status, tab]);
  const approval = [...events].reverse().find((event) => event.type === "approval.requested" && !decidedApprovals.includes(String(event.approvalId)));
  const invalidation = approval ? [...events].reverse().find((event) => event.type === "approval.invalidated" && event.approvalId === approval.approvalId) : undefined;
  const active = events.find(event => event.type === "settings.state")?.settings as
    { language: string; privacy: boolean } | undefined;
  return <section className="workspace" aria-label="Workspace"><div className="panel-head"><strong>Pengu workspace</strong><button type="button" onClick={onClose}>Close</button></div>
    {active && status === "connected" && <small>{active.language} · {active.privacy ? "Privacy Mode" : "Cloud-assisted"}</small>}
    <GmailConnectButton events={events} send={send}/>
    <AvatarPicker defaultSrc={defaultAvatarSrc} appliedSrc={appliedAvatarSrc} persistence={persistence} onApplied={onAvatarApplied}/>
    <div className="tabs" role="tablist" aria-label="Workspace sections">{TABS.map((name) => <button key={name} type="button" role="tab" aria-selected={tab === name} onClick={() => { setTab(name); if (name === "History") send({ type: "task.list.request", filter: "all" }); if (name === "Pending") send({ type: "task.list.request", filter: "pending" }); }}>{name}</button>)}</div>
    <div className="tab-panel" role="tabpanel">{tab === "Chat" ? <ChatPanel events={events} send={send} status={status}/> : tab === "Activity" ? <ActivityTimeline events={events}/> : tab === "History" ? <HistoryList events={events}/> : tab === "Settings" ? <SettingsPanel events={events} send={send} status={status}/> : <PendingTasks events={events} send={send}/>}</div>
    {approval ? <ApprovalModal event={approval} invalidated={invalidation ? String(invalidation.reason ?? "This approval is no longer valid.") : undefined} send={send} onDecision={() => setDecidedApprovals(previous => [...previous, String(approval.approvalId)])}/> : null}
  </section>;
}
