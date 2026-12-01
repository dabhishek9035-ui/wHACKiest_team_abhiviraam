import { FormattedReply } from "../components/FormattedReply";
import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { GmailConnectButton } from "../components/GmailConnectButton";
import { MicButton } from "../components/MicButton";
import { FriendChatMessages } from "../components/FriendChatMessages";
import type { PeerView } from "../state/peers";
import { getQuickNudgeMention, parseQuickNudge } from "../state/quickNudge";
import type { ServerEvent } from "../state/wsClient";
import { useTranscriptDraft } from "../state/useTranscriptDraft";
interface ComposerProps { approval?: ServerEvent; onReview: () => void; onClose: () => void; send: (event: { type: string; [key: string]: unknown }) => void; events: ServerEvent[]; peers: PeerView; }
export function Composer({ approval, onReview, onClose, send, events, peers }: ComposerProps) {
  const draft = useTranscriptDraft(events);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [quickNudgeError, setQuickNudgeError] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);
  const [selectedSuggestion, setSelectedSuggestion] = useState(0);
  const [dismissedMention, setDismissedMention] = useState<string | null>(null);
  const mention = getQuickNudgeMention(draft.text, cursor);
  const suggestions = mention && mention.query !== dismissedMention
    ? peers.friends.filter((friend) => friend.label.toLowerCase().startsWith(mention.query.toLowerCase())).slice(0, 8)
    : [];
  const activeSuggestionIndex = Math.min(selectedSuggestion, Math.max(0, suggestions.length - 1));

  function chooseFriend(friend: PeerView["friends"][number]) {
    const currentMention = getQuickNudgeMention(draft.text, cursor);
    if (!currentMention) return;
    const replacement = `@${friend.label} `;
    const next = draft.text.slice(0, currentMention.start) + replacement + draft.text.slice(currentMention.end);
    const nextCursor = currentMention.start + replacement.length;
    draft.editText(next);
    setCursor(nextCursor);
    setSelectedSuggestion(0);
    setDismissedMention(null);
    setQuickNudgeError(null);
    window.requestAnimationFrame(() => {
      textarea.current?.focus();
      textarea.current?.setSelectionRange(nextCursor, nextCursor);
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const request = draft.text.trim();
    if (!request) return;
    const parsed = parseQuickNudge(request, peers.friends);
    if (parsed.type === "error") {
      setQuickNudgeError(parsed.message);
      return;
    }
    setQuickNudgeError(null);
    if (parsed.type === "nudge") {
      send({ type: "peer.send", peerId: parsed.peerId, kind: "nudge", payload: { text: parsed.text } });
    } else {
      send({ type: "user.message", text: request, source: draft.source });
    }
    draft.clear();
  }
  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (suggestions.length && event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedSuggestion((index) => (index + 1) % suggestions.length);
      return;
    }
    if (suggestions.length && event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedSuggestion((index) => (index - 1 + suggestions.length) % suggestions.length);
      return;
    }
    if (suggestions.length && event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      const friend = suggestions[activeSuggestionIndex];
      if (friend) chooseFriend(friend);
      return;
    }
    if (suggestions.length && event.key === "Escape") {
      setDismissedMention(mention?.query ?? null);
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }
  const last = [...events].reverse().find((event) => event.type === "voice.transcript" || event.type === "task.finished" || event.type === "error");
  return <form className="composer" onSubmit={submit}><div className="panel-head"><strong>Quick request</strong><button type="button" onClick={onClose}>Close</button></div><label htmlFor="composer-text">What should Pengu do?</label><textarea id="composer-text" ref={textarea} rows={3} value={draft.text} onChange={(event) => { setQuickNudgeError(null); setCursor(event.currentTarget.selectionStart); setSelectedSuggestion(0); setDismissedMention(null); draft.editText(event.target.value); }} onClick={(event) => setCursor(event.currentTarget.selectionStart)} onKeyUp={(event) => setCursor(event.currentTarget.selectionStart)} onSelect={(event) => setCursor(event.currentTarget.selectionStart)} onKeyDown={handleKeyDown} aria-autocomplete="list" aria-expanded={suggestions.length > 0} aria-controls="quick-friend-suggestions" aria-activedescendant={suggestions.length ? `quick-friend-suggestion-${activeSuggestionIndex}` : undefined} placeholder="Ask Pengu or type @FriendName to nudge them"/>{suggestions.length ? <div id="quick-friend-suggestions" className="friend-mention-suggestions" role="listbox" aria-label="Friends">{suggestions.map((friend, index) => <button key={friend.peerId} id={`quick-friend-suggestion-${index}`} type="button" role="option" aria-selected={index === activeSuggestionIndex} onMouseDown={(event) => event.preventDefault()} onClick={() => chooseFriend(friend)}>@{friend.label}</button>)}</div> : null}<small>Use @FriendName followed by a message for a quick nudge. Sending requires approval.</small>{quickNudgeError ? <p role="alert">{quickNudgeError}</p> : null}<div className="request-actions"><MicButton send={send}/><button type="submit" disabled={!draft.text.trim()}>Send</button></div>{peers.chatMessages.length ? <section className="quick-friend-chat" aria-label="Friend messages"><strong>Friend chat</strong><div className="chat-log" aria-live="polite"><FriendChatMessages messages={peers.chatMessages}/></div></section> : null}<GmailConnectButton events={events} send={send}/>{approval ? <button className="approval-review" type="button" onClick={onReview}>Review pending action</button> : last?.type === "task.finished" ? <div className="composer-result" role="status"><FormattedReply text={String(last.summary ?? "")}/></div> : last ? <p className="composer-result" role="status">{String(last.text ?? last.summary ?? last.message ?? "")}</p> : null}</form>;
}
