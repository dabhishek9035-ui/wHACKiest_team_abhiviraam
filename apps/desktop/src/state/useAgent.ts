// owner: M2
// purpose: shared event stream and task state for every desktop panel.
import { useCallback, useEffect, useState } from "react";
import { pendingApproval } from "./pendingApproval";
import { EMPTY_PEERS, reducePeers, type PeerView } from "./peers";
import { applyServerMessage } from "./store";
import { createAgentTransport, type ClientEvent, type ConnectionState, type ServerEvent } from "./wsClient";

export function useAgent() {
  const [events, setEvents] = useState<ServerEvent[]>([]);
  const [status, setStatus] = useState<ConnectionState>("connecting");
  const [send, setSend] = useState<((event: ClientEvent) => void) | null>(null);
  // Kept apart from the 200-event window so a card never scrolls away.
  const [peers, setPeers] = useState<PeerView>(EMPTY_PEERS);
  useEffect(() => {
    let active = true;
    let transport: Awaited<ReturnType<typeof createAgentTransport>> | null = null;
    void createAgentTransport((event) => {
      if (!active) return;
      applyServerMessage(event);
      if (event.type.startsWith("peer.")) setPeers(old => reducePeers(old, event));
      setEvents(old => {
        const next = { ...event, receivedAt: Date.now() };
        const isSnapshot = (value: ServerEvent) => value.type === "settings.state" || value.type === "google.auth.status" || value.type === "ollama.models" || value.type === "metrics.state";
        const history = old.filter(previous => !isSnapshot(event) ||
          previous.type !== event.type || previous.service !== event.service);
        const recent = new Set(history.filter(previous => !isSnapshot(previous)).slice(-198));
        return [...history.filter(previous => isSnapshot(previous) || recent.has(previous)), next];
      });
    }, setStatus).then((value) => {
      if (!active) return value.close();
      transport = value;
      setSend(() => (event: ClientEvent) => value.send(event));
      value.send({ type: "task.list.request", filter: "pending" });
      value.send({ type: "peer.list.request" });
    });
    return () => { active = false; transport?.close(); };
  }, []);
  const sendEvent = useCallback((event: ClientEvent) => {
    if (!send) return;
    send(event);
    if (event.type === "approval.decision") {
      setEvents(old => [...old, { type: event.type, approvalId: event.approvalId }]);
    }
  }, [send]);
  const [, refresh] = useState(0);
  const approval = pendingApproval(events, Date.now());
  useEffect(() => {
    if (!approval) return;
    const delay = Math.max(0, Date.parse(String(approval.expiresAt)) - Date.now());
    const timer = window.setTimeout(() => refresh(value => value + 1), delay);
    return () => window.clearTimeout(timer);
  }, [approval]);
  return { events, approval, status, send: sendEvent, peers };
}
