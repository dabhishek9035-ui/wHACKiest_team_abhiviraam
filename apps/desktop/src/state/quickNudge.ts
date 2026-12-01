import type { Friend } from "./peers";

const NUDGE_MAX_LENGTH = 140;

export type QuickNudgeParse =
  | { type: "request" }
  | { type: "nudge"; peerId: string; friendLabel: string; text: string }
  | { type: "error"; message: string };

export interface QuickNudgeMention {
  start: number;
  end: number;
  query: string;
}

export function getQuickNudgeMention(input: string, cursor: number): QuickNudgeMention | null {
  const start = input.lastIndexOf("@", Math.max(0, cursor - 1));
  const before = input[start - 1];
  if (start < 0 || (start > 0 && (before === undefined || !/\s/.test(before)))) return null;
  const tail = input.slice(start + 1);
  const separator = tail.search(/\s/);
  const end = separator < 0 ? input.length : start + 1 + separator;
  if (cursor < start + 1 || cursor > end) return null;
  return { start, end, query: input.slice(start + 1, end) };
}

export function parseQuickNudge(input: string, friends: Friend[]): QuickNudgeParse {
  const message = input.trim();
  const lowerMessage = message.toLowerCase();
  const mentions = friends.flatMap((friend) => {
    if (!friend.label) return [];
    const needle = `@${friend.label}`.toLowerCase();
    const found: { friend: Friend; start: number; end: number }[] = [];
    let start = lowerMessage.indexOf(needle);
    while (start >= 0) {
      const end = start + needle.length;
      const before = message[start - 1];
      const after = message[end];
      if ((start === 0 || (before !== undefined && /\s/.test(before))) && (after === undefined || /\s/.test(after))) {
        found.push({ friend, start, end });
      }
      start = lowerMessage.indexOf(needle, start + 1);
    }
    return found;
  });
  if (!mentions.length) {
    return message.startsWith("@")
      ? { type: "error", message: "Friend not found. Use @ followed by a friend's exact name." }
      : { type: "request" };
  }

  const firstPosition = Math.min(...mentions.map((mention) => mention.start));
  const atFirstPosition = mentions.filter((mention) => mention.start === firstPosition);
  const longest = Math.max(...atFirstPosition.map((mention) => mention.friend.label.length));
  const best = atFirstPosition.filter((mention) => mention.friend.label.length === longest);
  if (best.length > 1) return { type: "error", message: "That friend name isn't unique. Use the Friends tab to choose the right person." };
  if (mentions.some((mention) => mention.start !== firstPosition)) return { type: "error", message: "Use one friend mention per quick nudge." };

  const selected = best[0];
  if (!selected) return { type: "request" };
  const { friend, start, end } = selected;
  const text = `${message.slice(0, start)} ${message.slice(end)}`.replace(/\s+/g, " ").trim();
  if (!text) return { type: "error", message: `Add a short nudge after @${friend.label}.` };
  if (text.length > NUDGE_MAX_LENGTH) return { type: "error", message: "A quick nudge must be 140 characters or fewer." };
  return { type: "nudge", peerId: friend.peerId, friendLabel: friend.label, text };
}
