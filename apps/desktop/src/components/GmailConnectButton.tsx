import { useEffect, useRef, useState } from "react";
import type { ServerEvent } from "../state/wsClient";

export function GoogleConnection({ service, events, send, manage = false }: {
  service: "gmail" | "calendar" | "drive";
  events: ServerEvent[];
  send: (event: { type: string; [key: string]: unknown }) => void;
  manage?: boolean;
}) {
  const label = { gmail: "Gmail", calendar: "Calendar", drive: "Google Drive" }[service];
  const status = events.findLast(event => event.type === "google.auth.status" && event.service === service);
  const connected = status?.status === "connected";
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const checkBeforeConnect = useRef(false);
  const previous = useRef(status);
  const busy = pending || (!status && service !== "drive") || status?.status === "starting";
  const unavailable = status?.status === "unavailable";

  useEffect(() => {
    if (service !== "drive") send({ type: "google.auth.status.request", service });
  }, [send, service]);

  useEffect(() => {
    if (!pending) return;
    if (status && status !== previous.current) {
      previous.current = status;
      const start = checkBeforeConnect.current && ["not_connected", "failed"].includes(String(status.status));
      checkBeforeConnect.current = false;
      if (start) send({ type: "google.auth.start", service });
      else { setPending(false); return; }
    }
    const timer = window.setTimeout(() => {
      checkBeforeConnect.current = false;
      setPending(false);
      setNotice("Pengu did not respond. Restart the updated agent and try again.");
    }, 10000);
    return () => window.clearTimeout(timer);
  }, [pending, status, send, service]);

  return (
    <div className="gmail-connect-control">
      <button type="button" disabled={busy || unavailable || (connected && !manage)}
        onClick={() => {
          if (service === "drive") {
            previous.current = status;
            checkBeforeConnect.current = !status;
            setPending(true);
            setNotice("");
            if (!status) { send({ type: "google.auth.status.request", service }); return; }
          }
          send({ type: connected ? "google.auth.disconnect" : "google.auth.start", service });
        }}>
        {connected ? manage ? "Disconnect " + label : label + " connected" : "Connect " + label}
      </button>
      <span role="status">{notice || (pending ? "Contacting Pengu…" : String(status?.message ?? (service === "drive" ? "" : "Checking " + label + " connection…")))}</span>
    </div>
  );
}

export function GmailConnectButton(props: Pick<Parameters<typeof GoogleConnection>[0], "events" | "send">) {
  return <GoogleConnection {...props} service="gmail" />;
}
