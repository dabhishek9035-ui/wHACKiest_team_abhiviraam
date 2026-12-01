// owner: M2
// purpose: shared event stream and task state for every desktop panel.
import { useCallback, useEffect, useState } from "react";
import { applyServerMessage } from "./store";
import { createAgentTransport, type ClientEvent, type ConnectionState, type ServerEvent } from "./wsClient";

export function useAgent() {
  const [events, setEvents] = useState<ServerEvent[]>([]);
  const [status, setStatus] = useState<ConnectionState>("connecting");
  const [send, setSend] = useState<((event: ClientEvent) => void) | null>(null);
  useEffect(() => {
    let active = true;
    let transport: Awaited<ReturnType<typeof createAgentTransport>> | null = null;
    void createAgentTransport((event) => {
      if (!active) return;
      applyServerMessage(event);
      setEvents(old => {
        const next = { ...event, receivedAt: Date.now() };
        const history = event.type === "settings.state" ? old.filter(e => e.type !== "settings.state") : old;
        const recent = history.slice(-198);
        const settings = history.find(e => e.type === "settings.state");
        if (settings && !recent.includes(settings)) recent.unshift(settings);
        return [...recent, next];
      });
    }, setStatus).then((value) => {
      if (!active) return value.close();
      transport = value;
      setSend(() => (event: ClientEvent) => value.send(event));
      value.send({ type: "task.list.request", filter: "pending" });
    });
    return () => { active = false; transport?.close(); };
  }, []);
  const sendEvent = useCallback((event: ClientEvent) => send?.(event), [send]);
  return { events, status, send: sendEvent };
}
