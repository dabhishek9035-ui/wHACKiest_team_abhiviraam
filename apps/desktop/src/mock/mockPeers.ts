// owner: M2
// purpose: Pengu Meets Pengu side of the UI mock (?mock=1). Plays a friend "Riya"
// who is online, sends one question, receives your answers and answers yours.
import type { ClientEvent, ServerEvent } from "../state/wsClient";

type Emit = (event: ServerEvent, wait?: number) => void;

export function createMockPeers(emit: Emit) {
  let friends = [{ peerId: "riya0000000a", label: "Riya", online: true, relayConnected: true }];
  const pending = new Map<string, () => void>();
  let visited = false;
  let n = 0;
  const id = () => (Date.now().toString(16) + (n++).toString(16)).padEnd(32, "0").slice(0, 32);
  const list = (wait = 0) => emit({ type: "peer.list", enabled: true, friends }, wait);
  const askApproval = (preview: Record<string, unknown>, onApprove: () => void) => {
    const taskId = `mock-peer-${n++}`;
    const approvalId = `approval-${taskId}`;
    pending.set(approvalId, () => {
      onApprove();
      emit({ type: "task.finished", taskId, status: "completed", summary: String(preview.title), unresolved: [] }, 100);
    });
    emit({ type: "task.created", taskId, request: String(preview.title) });
    emit({ type: "approval.requested", approvalId, taskId, preview, reason: "Messages to a friend's Pengu need your approval of the exact content.",
      expiresAt: new Date(Date.now() + 180_000).toISOString() }, 150);
  };

  return {
    /** Returns true when the event was a peer event (or a peer approval). */
    handle(event: ClientEvent): boolean {
      switch (event.type) {
        case "peer.list.request":
          list();
          if (!visited) {
            visited = true;
            emit({ type: "peer.incoming", untrusted: true, requestId: id(), peerId: friends[0]!.peerId, from: "Riya", kind: "ask",
              question: "Pizza or dosa for the team lunch?", options: ["Pizza", "Dosa", "Both"],
              expiresAt: new Date(Date.now() + 3600_000).toISOString() }, 1500);
          }
          return true;
        case "peer.invite.create":
          emit({ type: "peer.invite", peerId: "new000000000", label: String(event.label), invite: "pengu1.mock-invite-for-the-ui-only.do-not-use" });
          return true;
        case "peer.invite.accept":
          friends = [...friends, { peerId: `mock${n++}`.padEnd(12, "0"), label: String(event.label), online: false, relayConnected: true }];
          emit({ type: "peer.invite", peerId: friends.at(-1)!.peerId, label: String(event.label) });
          list(50);
          return true;
        case "peer.remove":
          friends = friends.filter((f) => f.peerId !== event.peerId);
          list();
          return true;
        case "peer.dismiss":
          emit({ type: "peer.closed", requestId: event.requestId, reason: "dismissed" });
          return true;
        case "peer.reply": {
          const requestId = String(event.requestId);
          const answer = event.decline ? "Decline" : event.kind === "nudge" ? "On it" : `option ${Number(event.choice) + 1}`;
          askApproval({ title: "Reply to Riya", args: { peer: "Riya", type: event.kind, answer },
            impact: "Riya's Pengu will receive this answer. Only the text shown here is sent.", reversible: false }, () => {
            emit({ type: "peer.delivery", peerId: event.peerId, to: "Riya", id: id(), status: "sent", kind: event.kind, replyTo: requestId, answer }, 200);
            emit({ type: "peer.closed", requestId, reason: "answered" }, 250);
          });
          return true;
        }
        case "peer.send": {
          const raw = (event.payload ?? {}) as { question?: string; options?: string[]; title?: string; slots?: string[]; text?: string };
          const kind = String(event.kind ?? "ask");
          // One card shape for every kind, like mcp/peer.
          const payload = kind === "meet" ? { question: raw.title, options: raw.slots } : kind === "nudge" ? { question: raw.text, options: [] } : raw;
          const to = friends.find((f) => f.peerId === event.peerId)?.label ?? "Friend";
          askApproval({ title: kind === "meet" ? `Suggest a time to ${to}` : kind === "nudge" ? `Nudge ${to}` : `Send a question to ${to}`,
            args: { peer: to, type: kind, question: payload.question, options: payload.options, expiresIn: "60 min" },
            impact: `${to}'s Pengu will show this on their screen. Only the text shown here is sent.`, reversible: false }, () => {
            const msg = id();
            const request = { question: payload.question, options: payload.options };
            emit({ type: "peer.delivery", peerId: event.peerId, to, id: msg, status: "sent", kind, request }, 300);
            emit({ type: "peer.delivery", peerId: event.peerId, to, id: msg, status: "received", kind }, 900);
            // The mock friend picks the second time when there is one, so "agreed on ..." is visible.
            const choice = kind === "meet" ? Math.min(1, (payload.options?.length ?? 1) - 1) : kind === "nudge" ? undefined : 0;
            emit({ type: "peer.answered", untrusted: true, peerId: event.peerId, from: to, requestId: msg, kind, choice,
              answer: choice === undefined ? undefined : payload.options?.[choice], question: payload.question }, 4500);
          });
          return true;
        }
        case "approval.decision": {
          const run = pending.get(String(event.approvalId));
          if (!run) return false;
          pending.delete(String(event.approvalId));
          if (event.decision === "approve") run();
          else emit({ type: "task.finished", taskId: "mock-peer", status: "cancelled", summary: "Not sent.", unresolved: [] });
          return true;
        }
        default:
          return false;
      }
    },
  };
}
