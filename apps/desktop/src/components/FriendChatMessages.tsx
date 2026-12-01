import type { PeerChatMessage } from "../state/peers";

export function FriendChatMessages({ messages }: { messages: PeerChatMessage[] }) {
  return messages.map((message) => (
    <article key={message.id} className="chat-event chat-peer-message">
      <b>{message.direction === "incoming" ? `${message.from ?? "Friend"} asked` : message.direction === "reply" ? `Your reply to ${message.to ?? "friend"}` : `You asked ${message.to ?? "friend"}`}</b>
      {message.question ? <p>{message.question}</p> : null}
      {message.options.length ? <small>Options: {message.options.join(" · ")}</small> : null}
      {message.direction === "reply" && message.answer ? <p>{message.answer}</p> : null}
      {message.direction !== "reply" && message.result ? <p>{message.result}</p> : null}
      {message.status && message.status !== "answered" ? <small>{message.status === "received" ? "Delivered" : message.status === "queued" ? "Queued for delivery" : message.status === "failed" ? "Not sent" : "Sending"}</small> : null}
    </article>
  ));
}
