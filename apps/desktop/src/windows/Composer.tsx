import { FormattedReply } from "../components/FormattedReply";
import type { FormEvent, KeyboardEvent } from "react";
import { GmailConnectButton } from "../components/GmailConnectButton";
import { MicButton } from "../components/MicButton";
import { FriendChatMessages } from "../components/FriendChatMessages";
import type { PeerView } from "../state/peers";
import type { ServerEvent } from "../state/wsClient";
import { useTranscriptDraft } from "../state/useTranscriptDraft";
interface ComposerProps { approval?: ServerEvent; onReview: () => void; onClose: () => void; send: (event: { type: string; [key: string]: unknown }) => void; events: ServerEvent[]; peers: PeerView; }
export function Composer({ approval, onReview, onClose, send, events, peers }: ComposerProps) {
  const draft = useTranscriptDraft(events);
  function submit(event: FormEvent) { event.preventDefault(); const request = draft.text.trim(); if (request) { send({ type: "user.message", text: request, source: draft.source }); draft.clear(); } }
  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }
  const last = [...events].reverse().find((event) => event.type === "voice.transcript" || event.type === "task.finished" || event.type === "error");
  return <form className="composer" onSubmit={submit}><div className="panel-head"><strong>Quick request</strong><button type="button" onClick={onClose}>Close</button></div><label htmlFor="composer-text">What should Pengu do?</label><textarea id="composer-text" rows={3} value={draft.text} onChange={(event) => draft.editText(event.target.value)} onKeyDown={handleKeyDown} placeholder="Type a request (Enter to send, Shift+Enter for a new line)"/><div className="request-actions"><MicButton send={send}/><button type="submit" disabled={!draft.text.trim()}>Send</button></div>{peers.chatMessages.length ? <section className="quick-friend-chat" aria-label="Friend messages"><strong>Friend chat</strong><div className="chat-log" aria-live="polite"><FriendChatMessages messages={peers.chatMessages}/></div></section> : null}<GmailConnectButton events={events} send={send}/>{approval ? <button className="approval-review" type="button" onClick={onReview}>Review pending action</button> : last?.type === "task.finished" ? <div className="composer-result" role="status"><FormattedReply text={String(last.summary ?? "")}/></div> : last ? <p className="composer-result" role="status">{String(last.text ?? last.summary ?? last.message ?? "")}</p> : null}</form>;
}
