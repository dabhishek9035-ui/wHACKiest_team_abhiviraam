import type { PeerCore, SendPreview } from "./core.js";
import type { SendInput } from "./core.js";

/**
 * The card the user approves. It has EXACTLY these four keys.
 *
 * Do not add `recipient`, `to` or `command`: ApprovalModal treats those as an
 * email or a shell command and disables Approve. We use `peer` inside `args`.
 */
export interface ApprovalPreview {
  title: string;
  args: Record<string, unknown>;
  impact: string;
  reversible: boolean;
}

const human = (ms: number): string => {
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h` : `${Math.round(h / 24)} d`;
};

/** Throws PeerError if the send would be refused. Never sends anything. */
export function buildSendPreview(core: PeerCore, input: SendInput): ApprovalPreview {
  const p = core.previewSend(input);
  return renderPreview(p);
}

export function renderPreview(p: SendPreview): ApprovalPreview {
  const base = { peer: p.peerLabel, type: p.kind };
  const ctx = p.replyContext?.question ?? "(request not available)";
  if (p.replyTo && p.kind === "meet") {
    const r = p.payload as { choice?: number; decline?: boolean };
    const slot = r.choice !== undefined ? p.replyContext?.options?.[r.choice] ?? `time ${r.choice + 1}` : undefined;
    return {
      title: `Reply to ${p.peerLabel}`,
      args: { ...base, about: ctx, answer: slot ? `Agree on ${slot}` : "Decline (none of these times work)" },
      impact: `${p.peerLabel}'s Pengu will receive this answer. Only the text shown here is sent.`,
      reversible: false,
    };
  }
  if (p.replyTo && p.kind === "nudge") {
    const r = p.payload as { ack?: boolean; decline?: boolean };
    return {
      title: `Reply to ${p.peerLabel}`,
      args: { ...base, nudge: ctx, answer: r.decline ? "Decline" : "On it" },
      impact: `${p.peerLabel}'s Pengu will receive this answer. Only the text shown here is sent.`,
      reversible: false,
    };
  }
  if (p.replyTo) {
    const choice = (p.payload as { choice: number }).choice;
    const options = p.replyContext?.options ?? [];
    return {
      title: `Reply to ${p.peerLabel}`,
      args: {
        ...base,
        question: p.replyContext?.question ?? "(question not available)",
        answer: options[choice] ?? `option ${choice + 1}`,
      },
      impact: `${p.peerLabel}'s Pengu will receive this answer. Only the text shown here is sent.`,
      reversible: false,
    };
  }
  if (p.kind === "meet") {
    const req = p.payload as { title: string; slots: string[] };
    return {
      title: `Suggest a time to ${p.peerLabel}`,
      args: { ...base, about: req.title, times: req.slots, expiresIn: human(p.ttlMs) },
      impact: `${p.peerLabel}'s Pengu will show these times. ${p.peerLabel} can agree to one or decline. Only the text shown here is sent.`,
      reversible: false,
    };
  }
  if (p.kind === "nudge") {
    const req = p.payload as { text: string };
    return {
      title: `Nudge ${p.peerLabel}`,
      args: { ...base, nudge: req.text, expiresIn: human(p.ttlMs) },
      impact: `${p.peerLabel}'s Pengu will show this reminder. Only the text shown here is sent.`,
      reversible: false,
    };
  }
  const req = p.payload as { question: string; options: string[] };
  return {
    title: `Send a question to ${p.peerLabel}`,
    args: { ...base, question: req.question, options: req.options, expiresIn: human(p.ttlMs) },
    impact: `${p.peerLabel}'s Pengu will show this on their screen. Only the text shown here is sent.`,
    reversible: false,
  };
}
