// owner: M2
// purpose: the Friends panel. Pair with a friend's Pengu, see their requests,
// ask them something, follow what you sent. No network here: every action is a
// message to the local agent, and sends go through the normal approval dialog.
import { useState } from "react";
import { openCards, type PeerView } from "../state/peers";
import type { ServerEvent } from "../state/wsClient";
import { PeerCard } from "./PeerCard";

interface Props {
  peers: PeerView;
  events: ServerEvent[];
  send: (event: { type: string; [key: string]: unknown }) => void;
}

const RELAY_KEY = "pengu.peer.relayUrl";
const STATUS_TEXT: Record<string, string> = {
  queued: "Waiting for them to come online",
  sent: "On its way",
  received: "Delivered. Waiting for the answer",
  failed: "Not sent",
};

export function PeerPairing({ peers, events, send }: Props) {
  const [relayUrl, setRelayUrl] = useState(() => localStorage.getItem(RELAY_KEY) ?? "ws://127.0.0.1:8787");
  const [inviteName, setInviteName] = useState("");
  const [pasted, setPasted] = useState("");
  const [joinName, setJoinName] = useState("");
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [to, setTo] = useState("");
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["Yes", "No", "", ""]);
  const [kind, setKind] = useState<"ask" | "meet" | "nudge">("ask");
  const [slots, setSlots] = useState(["", "", ""]);

  const error = [...events].reverse().find((e) => e.type === "error" && e.code === "PEER_ERROR");
  const cards = openCards(peers);
  const target = to || peers.friends[0]?.peerId || "";
  const filled = options.map((o) => o.trim()).filter(Boolean);
  const filledSlots = slots.map((o) => o.trim()).filter(Boolean);
  const ready = !!target && !!question.trim() && (kind === "nudge" || (kind === "meet" ? filledSlots.length >= 1 : filled.length >= 2));
  const payload = kind === "meet" ? { title: question.trim(), slots: filledSlots } : kind === "nudge" ? { text: question.trim() } : { question: question.trim(), options: filled };

  if (!peers.enabled) {
    return <div className="peer-panel"><p role="status">{peers.reason ?? "Pengu friends are unavailable."}</p></div>;
  }

  return (
    <div className="peer-panel">
      {error ? <p role="alert">{String(error.message)}</p> : null}

      {cards.length ? (
        <section aria-label="Requests from friends">
          <h4>Requests for you</h4>
          {cards.map((card) => <PeerCard key={card.requestId} card={card} send={send} />)}
        </section>
      ) : null}

      {peers.outgoing.length ? (
        <section aria-label="What you sent">
          <h4>You sent</h4>
          <ul className="peer-outgoing">
            {[...peers.outgoing].reverse().slice(0, 5).map((o) => (
              <li key={o.id}>
                <span>To {o.to}: {o.question}</span>
                <small>{o.status === "answered" ? o.result ?? `${o.to} answered: ${o.answer ?? "(answer)"}` : STATUS_TEXT[o.status] ?? o.status}</small>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-label="Friends">
        <h4>Friends</h4>
        {peers.friends.length === 0 ? <p>No friends yet. Pair below.</p> : (
          <ul className="peer-friends">
            {peers.friends.map((f) => (
              <li key={f.peerId}>
                <span className={`peer-dot ${f.online ? "on" : ""}`} aria-hidden="true" />
                <span>{f.label}</span>
                <small>{f.online ? "online" : f.relayConnected ? "offline" : "relay unreachable"}</small>
                {removing === f.peerId ? (
                  <>
                    <button type="button" onClick={() => { send({ type: "peer.remove", peerId: f.peerId }); setRemoving(null); }}>Forget {f.label}</button>
                    <button type="button" className="peer-quiet" onClick={() => setRemoving(null)}>Keep</button>
                  </>
                ) : <button type="button" className="peer-quiet" onClick={() => setRemoving(f.peerId)}>Remove</button>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {peers.friends.length ? (
        <form className="peer-form" aria-label="Ask a friend" onSubmit={(e) => {
          e.preventDefault();
          send({ type: "peer.send", peerId: target, kind, payload });
          setQuestion("");
        }}>
          <h4>Ask a friend</h4>
          <div className="peer-kinds" role="radiogroup" aria-label="What to send">
            {(["ask", "meet", "nudge"] as const).map((k) => (
              <label key={k}><input type="radio" name="peer-kind" checked={kind === k} onChange={() => setKind(k)} />
                {k === "ask" ? "Question" : k === "meet" ? "Find a time" : "Nudge"}</label>
            ))}
          </div>
          <label>Friend<select value={target} onChange={(e) => setTo(e.target.value)}>
            {peers.friends.map((f) => <option key={f.peerId} value={f.peerId}>{f.label}</option>)}
          </select></label>
          <label>{kind === "meet" ? "What for" : kind === "nudge" ? "Reminder" : "Question"}
            <input value={question} maxLength={kind === "meet" ? 100 : kind === "nudge" ? 140 : 200} onChange={(e) => setQuestion(e.target.value)}
              placeholder={kind === "meet" ? "Project sync" : kind === "nudge" ? "Please review the slides" : "Free Thursday at 4?"} /></label>
          {kind === "ask" ? (
            <div className="peer-option-inputs">
              {options.map((o, i) => (
                <input key={i} aria-label={`Answer ${i + 1}`} value={o} maxLength={60} placeholder={i < 2 ? "Required" : "Optional"}
                  onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))} />
              ))}
            </div>
          ) : kind === "meet" ? (
            <div className="peer-option-inputs">
              {slots.map((o, i) => (
                <input key={i} aria-label={`Time ${i + 1}`} value={o} maxLength={60} placeholder={i === 0 ? "Thursday 4 PM" : "Optional"}
                  onChange={(e) => setSlots(slots.map((x, j) => (j === i ? e.target.value : x)))} />
              ))}
            </div>
          ) : null}
          <button type="submit" disabled={!ready}>Review and send</button>
          <small>You will see the exact message before anything is sent.</small>
        </form>
      ) : null}

      <details className="peer-pair" open={peers.friends.length === 0}>
        <summary>Pair with a friend</summary>
        <form onSubmit={(e) => {
          e.preventDefault();
          localStorage.setItem(RELAY_KEY, relayUrl.trim());
          setCopied(false);
          send({ type: "peer.invite.create", relayUrl: relayUrl.trim(), label: inviteName.trim() });
        }}>
          <h5>Invite a friend</h5>
          <label>Relay<input value={relayUrl} onChange={(e) => setRelayUrl(e.target.value)} /></label>
          <label>Friend's name<input value={inviteName} maxLength={40} onChange={(e) => setInviteName(e.target.value)} placeholder="Riya" /></label>
          <button type="submit" disabled={!relayUrl.trim() || !inviteName.trim()}>Create invite</button>
        </form>
        {peers.invite?.invite ? (
          <div className="peer-invite">
            <p>Send this to {peers.invite.label} directly (chat, in person). Anyone with it can pair as them.</p>
            <textarea readOnly rows={3} value={peers.invite.invite} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" onClick={() => void navigator.clipboard?.writeText(peers.invite?.invite ?? "").then(() => setCopied(true), () => setCopied(false))}>
              {copied ? "Copied" : "Copy invite"}
            </button>
          </div>
        ) : null}
        <form onSubmit={(e) => {
          e.preventDefault();
          send({ type: "peer.invite.accept", invite: pasted.trim(), label: joinName.trim() });
          setPasted("");
        }}>
          <h5>Join with an invite</h5>
          <label>Invite<textarea rows={2} value={pasted} onChange={(e) => setPasted(e.target.value)} /></label>
          <label>Friend's name<input value={joinName} maxLength={40} onChange={(e) => setJoinName(e.target.value)} placeholder="Dev" /></label>
          <button type="submit" disabled={!pasted.trim() || !joinName.trim()}>Pair</button>
        </form>
      </details>
    </div>
  );
}
