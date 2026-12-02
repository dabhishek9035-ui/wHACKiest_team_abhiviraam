import { existsSync, realpathSync, statSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { DesktopSettings, ServerEvent } from "@pengu/contracts";
import { defaultDatabasePath } from "./store.js";
import { LANGUAGE_CAPABILITIES, supportsVoice } from "./voice/languages.js";

const defaults: DesktopSettings = { modelProvider: "sarvam", ollamaModel: "qwen3:4b", permissionMode: "smart", language: "en-IN", privacy: false, browserProfile: "Default" };
const validProfile = (value: unknown): value is string =>
  typeof value === "string" && /^(Default|Profile [1-9][0-9]*)$/.test(value);

export class AgentSettings {
  private value = defaults;
  constructor(readonly filename = path.join(path.dirname(process.env.PENGU_DB_PATH || defaultDatabasePath()), "settings.json"),
    private readonly chromeDir = path.join(process.env.LOCALAPPDATA ?? "", "Google", "Chrome", "User Data"), readonly capsule?: string) {
    if (existsSync(filename)) this.value = this.validate({ ...defaults, ...JSON.parse(readFileSync(filename, "utf8")) });
  }
  get current(): Readonly<DesktopSettings> { return this.value; }
  profiles(): string[] {
    if (this.capsule) return [];
    const entries = existsSync(this.chromeDir) ? readdirSync(this.chromeDir, { withFileTypes: true }) : [];
    return ["Default", ...entries.filter(e => e.isDirectory() && e.name !== "Default" && validProfile(e.name)).map(e => e.name)];
  }
  private validate(input: DesktopSettings): DesktopSettings {
    if (!input || !["manual", "smart", "full"].includes(input.permissionMode) || !supportsVoice(input.language)
      || typeof input.privacy !== "boolean" || !validProfile(input.browserProfile)) throw new Error("Invalid desktop settings.");
    if ((input.modelProvider !== "sarvam" && input.modelProvider !== "ollama") ||
        typeof input.ollamaModel !== "string" || !/^[a-z0-9][a-z0-9._:/-]{0,119}$/i.test(input.ollamaModel)) {
      throw new Error("Choose a provider and enter a valid Ollama model name.");
    }
    return input;
  }
  update(patch: Partial<DesktopSettings>) {
    if (!patch || typeof patch !== "object" || Array.isArray(patch) || !Object.keys(patch).length ||
      Object.keys(patch).some(key => key !== "readFolders" && !Object.hasOwn(defaults, key))) throw new Error("Unknown setting.");
    if (Object.hasOwn(patch, "readFolders")) {
      if (this.capsule || !Array.isArray(patch.readFolders) || patch.readFolders.length > 64) throw new Error("Invalid folder selection.");
      patch = { ...patch, readFolders: [...new Set(patch.readFolders.map(folder => {
        if (typeof folder !== "string") throw new Error("Enter an existing local folder path.");
        if (this.value.readFolders?.includes(folder)) return folder;
        folder = folder.trim().replace(/^"(.*)"$/, "$1");
        if (!/^[a-z]:[\\/]/i.test(folder) || !statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new Error("Enter an existing local folder path.");
        return realpathSync.native(folder);
      }))] };
    }
    const next = this.validate({ ...this.value, ...patch });
    if (patch.browserProfile !== undefined && !this.profiles().includes(next.browserProfile)) throw new Error("Chrome profile is unavailable.");
    mkdirSync(path.dirname(this.filename), { recursive: true, mode: 0o700 });
    const temp = this.filename + "." + randomUUID();
    writeFileSync(temp, JSON.stringify(next), { mode: 0o600 });
    renameSync(temp, this.filename);
    this.value = next;
  }
  snapshot(): Extract<ServerEvent, { type: "settings.state" }> {
    return { type: "settings.state", settings: this.value, capsule: this.capsule, profiles: this.profiles(),
      languages: Object.fromEntries(Object.entries(LANGUAGE_CAPABILITIES).map(([code, lang]) => [code, lang.label])) };
  }
  requireCloud() {
    if (this.value.privacy) throw new Error("Privacy Mode is active. Choose Ollama for typed chat. Voice and cloud chat are blocked in Privacy Mode.");
  }
}
