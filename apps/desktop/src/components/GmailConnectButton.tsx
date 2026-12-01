import { useEffect } from "react";
import type { ServerEvent } from "../state/wsClient";

export function GoogleConnection({ service, events, send, manage = false }: {
  service: "gmail" | "calendar";
  events: ServerEvent[];
  send: (event: { type: string; [key: string]: unknown }) => void;
  manage?: boolean;
}) {
  const label = service === "gmail" ? "Gmail" : "Calendar";
  const status = events.findLast(event => event.type === "google.auth.status" && event.service === service);
  const connected = status?.status === "connected";
  const busy = !status || status.status === "starting";
  const unavailable = status?.status === "unavailable";

  useEffect(() => {
    send({ type: "google.auth.status.request", service });
  }, [send, service]);

  return (
    <div className="gmail-connect-control">
      <button type="button" disabled={busy || unavailable || (connected && !manage)}
        onClick={() => send({ type: connected ? "google.auth.disconnect" : "google.auth.start", service })}>
        {connected ? manage ? "Disconnect " + label : label + " connected" : "Connect " + label}
      </button>
      <span role="status">{String(status?.message ?? "Checking " + label + " connection…")}</span>
    </div>
  );
}

export function GmailConnectButton(props: Pick<Parameters<typeof GoogleConnection>[0], "events" | "send">) {
  return <GoogleConnection {...props} service="gmail" />;
}
