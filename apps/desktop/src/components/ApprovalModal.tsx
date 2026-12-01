import type { ServerEvent } from "../state/wsClient";

function display(value: unknown) { return typeof value === "string" || typeof value === "number" ? String(value) : value == null ? "" : JSON.stringify(value, null, 2); }
// Pengu friend previews ({title, args, impact, reversible}) read better as "key: value" lines.
function friendly(value: unknown): string {
  if (Array.isArray(value)) return value.map(friendly).join(" · ");
  if (value && typeof value === "object") return Object.entries(value).map(([k, v]) => `${k}: ${friendly(v)}`).join("\n");
  return display(value);
}
export function ApprovalModal({ event, send }: { event: ServerEvent; send: (event: { type: string; [key: string]: unknown }) => void }) {
  const preview = (event.preview && typeof event.preview === "object" ? event.preview : {}) as Record<string, unknown>;
  const email = "recipient" in preview || "to" in preview;
  const command = "command" in preview || "commandId" in preview;
  const needed = email ? ["to", "recipient", "subject", "body"] : command ? ["command", "commandId", "arguments", "args", "cwd", "purpose", "impact", "reversibility"] : [];
  const has = (key: string) => key in preview && display(preview[key]).trim() !== "";
  const missing = needed.filter((key) => !has(key) && !(key === "reversibility" && typeof preview.reversible === "boolean") && !(key === "recipient" && has("to")) && !(key === "to" && has("recipient")) && !(key === "args" && has("arguments")) && !(key === "arguments" && has("args")) && !(key === "command" && has("commandId")) && !(key === "commandId" && has("command")));
  const expired = !event.expiresAt || new Date(String(event.expiresAt)).getTime() <= Date.now();
  const disabled = expired || missing.length > 0;
  return <div className="modal-backdrop" role="presentation"><section className="approval-modal" role="dialog" aria-modal="true" aria-labelledby="approval-title"><h3 id="approval-title">Review this action</h3><p>{String(event.reason ?? "The agent requires your approval for this exact action.")}</p><dl>{Object.entries(preview).map(([key, value]) => <div key={key}><dt>{key}</dt><dd className={key === "body" || key === "arguments" || key === "args" ? "sensitive-preview" : ""}>{email || command ? display(value) : friendly(value)}</dd></div>)}</dl>{expired ? <p role="alert">This approval has expired. Request a fresh preview.</p> : missing.length ? <p role="alert">Cannot approve: required preview details are missing ({missing.join(", ")}).</p> : null}<div className="modal-actions"><button onClick={() => { send({ type: "approval.decision", approvalId: event.approvalId, decision: "deny" }); }}>Deny</button><button disabled={disabled} onClick={() => { send({ type: "approval.decision", approvalId: event.approvalId, decision: "approve" }); }}>Approve exact action</button></div></section></div>;
}
