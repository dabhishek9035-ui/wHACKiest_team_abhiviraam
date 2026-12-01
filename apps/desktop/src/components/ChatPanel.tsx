import { FormattedReply } from "./FormattedReply";
import type { FormEvent, KeyboardEvent } from "react";
import type { ServerEvent } from "../state/wsClient";
import { useTranscriptDraft } from "../state/useTranscriptDraft";
import { useReplySpeech } from "../state/useReplySpeech";
import { MicButton } from "./MicButton";
import type { PeerView } from "../state/peers";
import { FriendChatMessages } from "./FriendChatMessages";

export function ChatPanel({ events, send, status, peers }: { events: ServerEvent[]; send: (event: { type: string; [key: string]: unknown }) => void; status: string; peers: PeerView }) {
  const speech = useReplySpeech(events, send, status);
  const draft = useTranscriptDraft(events);
  function submit(event: FormEvent) { event.preventDefault(); const request = draft.text.trim(); if (!request) return; speech.stop(); send({ type: "user.message", text: request, source: draft.source }); draft.clear(); }
  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }
  const chat = events.filter((e) => ["task.created", "task.finished", "voice.transcript", "tts.unsupported", "error"].includes(e.type));
  return <div className="chat-panel"><p className="connection" role="status">Agent: {status}</p>
    <div className="chat-log" aria-live="polite"><FriendChatMessages messages={peers.chatMessages}/>{chat.length ? chat.map((e, i) => <article key={`${e.type}-${i}`} className="chat-event"><b>{e.type === "task.created" ? "You" : e.type === "task.finished" ? String(e.status) : e.type === "voice.transcript" ? `Transcript${e.language ? ` · ${String(e.language)}` : ""}` : e.type === "tts.unsupported" ? "Voice unavailable" : "Notice"}</b>{e.type === "task.finished" ? <FormattedReply text={String(e.summary ?? "")}/> : <p>{String(e.request ?? e.text ?? (e.type === "tts.unsupported" ? e.reason : e.message) ?? "")}</p>}{e.type === "task.finished" && (Array.isArray(e.unresolved) ? e.unresolved.some(reason => reason !== e.summary) : Boolean(e.unresolved)) ? <p>Needs attention: {Array.isArray(e.unresolved) ? e.unresolved.filter(reason => reason !== e.summary).join(", ") : String(e.unresolved)}</p> : null}{e.type === "task.finished" && e.summary ? <button className="reply-speech" type="button" disabled={status !== "connected"} onClick={() => speech.activeReply === e ? speech.stop() : speech.speak(e)}>{speech.activeReply === e ? "Stop speaking" : "Speak reply"}</button> : null}</article>) : null}{!chat.length && !peers.chatMessages.length ? <p>Send a request to see its progress here.</p> : null}</div>
    {speech.error && <p role="alert">{speech.error}</p>}
    <form className="request-form" onSubmit={submit}><label htmlFor="request-text">Message Pengu</label><textarea id="request-text" rows={3} value={draft.text} onChange={(e) => { speech.stop(); draft.editText(e.target.value); }} onKeyDown={handleKeyDown} placeholder="Ask Pengu to help (Enter to send, Shift+Enter for a new line)"/><div className="request-actions"><MicButton send={send}/><button type="submit" disabled={!draft.text.trim()}>Send request</button></div></form>
  </div>;
}
