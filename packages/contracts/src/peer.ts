/**
 * owner: M1 (contracts) with M4 (mcp/peer)
 * purpose: Pengu Meets Pengu protocol between the desktop UI and the agent.
 *
 * Rule: a peer can request, never command. Text that came from another person's
 * Pengu (question, options) is marked `untrusted: true`. The UI shows it as plain
 * text. The agent never puts it into a model prompt.
 */

export type PeerKind = "ask" | "meet" | "nudge";

export interface PeerFriend {
  peerId: string;
  /** The name YOU gave this friend when pairing. */
  label: string;
  online: boolean;
  relayConnected: boolean;
}

// ---------------------------------------------------------------------------
// Client -> Server
// ---------------------------------------------------------------------------

export interface PeerListRequestClientEvent {
  type: "peer.list.request";
}

export interface PeerInviteCreateClientEvent {
  type: "peer.invite.create";
  relayUrl: string;
  label: string;
}

export interface PeerInviteAcceptClientEvent {
  type: "peer.invite.accept";
  invite: string;
  label: string;
}

/** Answer a friend's request. Goes through the approval gate, never through the model. */
export interface PeerReplyClientEvent {
  type: "peer.reply";
  peerId: string;
  requestId: string;
  kind: PeerKind;
  /** ask/meet: index of the picked option or slot. nudge: 0 means "on it". */
  choice?: number;
  /** meet and nudge only. */
  decline?: boolean;
}

/** The user typed their own request in the Friends panel. Gate-approved, no model. */
export interface PeerSendClientEvent {
  type: "peer.send";
  peerId: string;
  kind: PeerKind;
  payload: { question: string; options: string[] } | { title: string; slots: string[] } | { text: string };
}

export interface PeerDismissClientEvent {
  type: "peer.dismiss";
  requestId: string;
}

export interface PeerRemoveClientEvent {
  type: "peer.remove";
  peerId: string;
}

export type PeerClientMessage =
  | PeerListRequestClientEvent
  | PeerInviteCreateClientEvent
  | PeerInviteAcceptClientEvent
  | PeerReplyClientEvent
  | PeerSendClientEvent
  | PeerDismissClientEvent
  | PeerRemoveClientEvent;

// ---------------------------------------------------------------------------
// Server -> Client
// ---------------------------------------------------------------------------

export interface PeerListServerEvent {
  type: "peer.list";
  /** false when Privacy Mode is on or the peer server is not running. */
  enabled: boolean;
  reason?: string;
  friends: PeerFriend[];
}

/** Sent only to the client that asked. Contains the pairing secret: show it, never log it. */
export interface PeerInviteServerEvent {
  type: "peer.invite";
  peerId: string;
  label: string;
  invite?: string;
}

export interface PeerIncomingServerEvent {
  type: "peer.incoming";
  untrusted: true;
  requestId: string;
  peerId: string;
  /** Your label for the sender. */
  from: string;
  kind: PeerKind;
  question?: string;
  options?: string[];
  expiresAt: string;
}

export type PeerDeliveryStatus = "sent" | "queued" | "received" | "failed";

export interface PeerDeliveryServerEvent {
  type: "peer.delivery";
  peerId: string;
  to: string;
  id: string;
  status: PeerDeliveryStatus;
  kind?: PeerKind;
  /** Set when this delivery is an answer to a friend's request. */
  replyTo?: string;
  /** Your own request text, so the UI can show "Waiting for Riya: …". */
  request?: { question?: string; options?: string[] };
  /** The locally approved answer on a reply delivery. */
  answer?: string;
  reason?: string;
}

export interface PeerAnsweredServerEvent {
  type: "peer.answered";
  untrusted: true;
  peerId: string;
  from: string;
  /** The id of your request that was answered. */
  requestId: string;
  kind: PeerKind;
  choice?: number;
  /** The option or slot text, looked up from YOUR request (not from the peer). */
  answer?: string;
  /** meet/nudge: the friend declined. */
  declined?: boolean;
  question?: string;
}

/** A card is gone: answered by you, dismissed, or expired. */
export interface PeerClosedServerEvent {
  type: "peer.closed";
  requestId: string;
  reason: "answered" | "dismissed" | "expired" | "removed";
}

/** A frame from a friend was refused (replay, forged, flood...). Shown in Activity. */
export interface PeerRejectedServerEvent {
  type: "peer.rejected";
  peerId: string;
  from: string;
  reason: string;
}

export type PeerServerEvent =
  | PeerListServerEvent
  | PeerInviteServerEvent
  | PeerIncomingServerEvent
  | PeerDeliveryServerEvent
  | PeerAnsweredServerEvent
  | PeerClosedServerEvent
  | PeerRejectedServerEvent;
