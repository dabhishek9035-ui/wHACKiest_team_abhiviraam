// owner: M2
// purpose: a request from a friend's Pengu, shown as a card. The text is plain data:
// rendered as React text (never HTML), never sent to the model. Answering opens the
// normal approval dialog with the exact reply.
import type { IncomingCard } from "../state/peers";

interface Props {
  card: IncomingCard;
  send: (event: { type: string; [key: string]: unknown }) => void;
}

const VERB: Record<string, string> = { ask: "asks", meet: "suggests a time", nudge: "nudges you" };

export function PeerCard({ card, send }: Props) {
  const reply = (extra: Record<string, unknown>) =>
    send({ type: "peer.reply", peerId: card.peerId, requestId: card.requestId, kind: card.kind, ...extra });
  const expires = new Date(card.expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return (
    <article className="peer-card" aria-label={`Request from ${card.from}`}>
      <header>
        <strong>{card.from}'s Pengu {VERB[card.kind] ?? "asks"}</strong>
        <small>until {expires}</small>
      </header>
      <p className="peer-question">{card.question}</p>
      <div className="peer-options" role="group" aria-label={card.kind === "meet" ? "Pick a time" : "Pick an answer"}>
        {card.kind === "nudge" ? (
          <button type="button" onClick={() => reply({ choice: 0 })}>On it</button>
        ) : (
          card.options.map((option, index) => (
            <button key={index} type="button" onClick={() => reply({ choice: index })}>
              {card.kind === "meet" ? `Agree: ${option}` : option}
            </button>
          ))
        )}
        {card.kind === "meet" || card.kind === "nudge" ? (
          <button type="button" className="peer-decline" onClick={() => reply({ decline: true })}>
            {card.kind === "meet" ? "None of these work" : "Decline"}
          </button>
        ) : null}
      </div>
      <footer>
        <small>From another person. Pengu shows it and will not act on it. You approve your answer before it is sent.</small>
        <button type="button" className="peer-quiet" onClick={() => send({ type: "peer.dismiss", requestId: card.requestId })}>
          Not now
        </button>
      </footer>
    </article>
  );
}
