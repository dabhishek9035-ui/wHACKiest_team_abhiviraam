import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { GoogleAuthClientEvent, GoogleAuthStatusServerEvent, GoogleService } from "@pengu/contracts";
import type { McpToolRegistry } from "./mcp/registry.js";

const services = {
  gmail: { label: "Gmail", entry: "auth-cli.js" },
  calendar: { label: "Calendar", entry: "calendar-auth-cli.js" },
  drive: { label: "Drive", entry: "drive-auth-cli.js" },
} as const;

type Status = GoogleAuthStatusServerEvent["status"];

export class GoogleAuthorization {
  private readonly processes = new Map<GoogleService, ChildProcess>();
  private readonly disconnecting = new Set<GoogleService>();
  private readonly failures = new Map<GoogleService, string>();
  private closed = false;

  constructor(private readonly dist: string, private readonly credentialDir: string | undefined,
    private readonly registry: McpToolRegistry,
    private readonly emit: (event: GoogleAuthStatusServerEvent) => void) {}

  async handle({ type, service }: GoogleAuthClientEvent): Promise<GoogleAuthStatusServerEvent> {
    const { label, entry } = services[service];
    const status = (value: Status, message: string): GoogleAuthStatusServerEvent =>
      ({ type: "google.auth.status", service, status: value, message });
    if (!this.registry.isServerConnected(service) || !existsSync(path.join(this.dist, entry))) {
      return status("unavailable", label + " tools are unavailable.");
    }
    if (!process.env.GOOGLE_CLIENT_ID?.trim() || !process.env.GOOGLE_CLIENT_SECRET?.trim()) {
      return status("unavailable", "Configure the Google Desktop OAuth client in the agent environment.");
    }
    if (this.processes.has(service)) return status("starting", "Finish Google sign-in in your browser.");
    if (this.disconnecting.has(service)) return status("starting", "Disconnecting " + label + "…");
    if (type === "google.auth.start") {
      this.failures.delete(service);
      const child = spawn(process.execPath, [path.join(this.dist, entry)], {
        env: { ...process.env, PENGU_GOOGLE_CREDENTIAL_DIR: this.credentialDir ?? "", PENGU_GOOGLE_DESKTOP: "1" },
        stdio: ["ignore", "ignore", "pipe"], windowsHide: true,
      });
      this.processes.set(service, child);
      let stderr = "";
      child.stderr?.on("data", chunk => { stderr = (stderr + String(chunk)).slice(-4000); });
      child.on("error", () => { /* close reports spawn failure too */ });
      child.once("close", code => {
        this.processes.delete(service);
        if (this.closed) return;
        if (code === 0) {
          this.emit(status("connected", label + " is connected."));
          return;
        }
        const message = stderr.includes("access_denied")
          ? "Google access was denied. Check the account and OAuth test-user settings, then try again."
          : label + " sign-in did not complete. Try connecting again.";
        this.failures.set(service, message);
        this.emit(status("failed", message));
      });
      return status("starting", "Finish Google sign-in in your browser.");
    }
    const auth = await import(pathToFileURL(path.join(this.dist, "auth.js")).href) as {
      isGoogleConnected(service: typeof label, directory?: string): Promise<boolean>;
      disconnectGoogle(service: typeof label, directory?: string): Promise<void>;
    };
    if (type === "google.auth.disconnect") {
      // An authorization start may have arrived during the import.
      if (this.processes.has(service) || this.disconnecting.has(service)) {
        return status("starting", "A connection change is in progress.");
      }
      this.disconnecting.add(service);
      try {
        await auth.disconnectGoogle(label, this.credentialDir);
        this.failures.delete(service);
        return status("not_connected", label + " disconnected from this workspace.");
      } finally {
        this.disconnecting.delete(service);
      }
    }
    const connected = await auth.isGoogleConnected(label, this.credentialDir);
    if (this.processes.has(service)) return status("starting", "Finish Google sign-in in your browser.");
    const failure = this.failures.get(service);
    if (failure) return status("failed", failure);
    return connected ? status("connected", label + " is connected.")
      : status("not_connected", "Connect " + label + " to use it in this workspace.");
  }

  close(): void {
    this.closed = true;
    for (const child of this.processes.values()) child.kill();
  }
}
