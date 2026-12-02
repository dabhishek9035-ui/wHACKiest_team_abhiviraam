/**
 * owner: M1 (Ronit Kapar)
 * purpose: MCP tool registry loading servers.config.json and each server's tool-manifest.json, validating arguments, and stripping reserved auth fields from LLM schemas.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv";
import type { JsonSchemaValidator } from "@modelcontextprotocol/sdk/validation";
import {
  RESERVED_APPROVAL_TOKEN_FIELD,
  type SignedApprovalToken,
  type ToolCallResult,
  type ToolManifest,
  type ToolManifestEntry,
} from "@pengu/contracts";
import {
  McpStdioClient,
  type McpServerConnection,
  type McpToolDescriptor,
} from "./client.js";

export interface RegisteredTool {
  server: string;
  name: string;
  description: string;
  manifest: ToolManifestEntry;
  inputSchema: Record<string, unknown>;
}

export interface ServerConfigEntry {
  id: string;
  command: string;
  args: string[];
  manifestPath: string;
  enabled?: boolean;
}

export interface ServersConfigFile {
  servers: ServerConfigEntry[];
}

export interface ModelVisibleToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export class McpToolRegistry {
  private readonly connections = new Map<string, McpServerConnection>();
  private readonly tools = new Map<string, RegisteredTool>();
  private readonly schemaValidator = new AjvJsonSchemaValidator();
  private readonly proposalValidators = new Map<string, JsonSchemaValidator<unknown>>();

  async registerServer(
    connection: McpServerConnection,
    manifest: ToolManifest
  ): Promise<RegisteredTool[]> {
    if (!connection.isConnected()) {
      await connection.connect();
    }
    this.connections.set(connection.serverId, connection);

    const listed: McpToolDescriptor[] = await connection.listTools();
    const manifestByName = new Map<string, ToolManifestEntry>();
    for (const entry of manifest.tools) {
      manifestByName.set(entry.name, entry);
    }

    const registered: RegisteredTool[] = [];
    for (const descriptor of listed) {
      const entry = manifestByName.get(descriptor.name);
      // Fail closed: tools exposed by a server without a manifest entry are NOT registered.
      if (!entry) continue;

      const rawSchema =
        (descriptor.inputSchema as Record<string, unknown> | undefined) ??
        (entry.inputSchema as unknown as Record<string, unknown> | undefined) ?? {
          type: "object",
          properties: {},
          additionalProperties: true,
        };

      const sanitizedSchema = this.stripReservedFieldsFromSchema(rawSchema);

      const reg: RegisteredTool = {
        server: connection.serverId,
        name: descriptor.name,
        description: entry.description || descriptor.description || "",
        manifest: entry,
        inputSchema: sanitizedSchema,
      };
      this.tools.set(reg.name, reg);
      this.proposalValidators.delete(reg.name);
      registered.push(reg);
    }

    return registered;
  }

  async loadFromConfigFile(configPath: string, capsuleFolder?: string, credentialDir?: string, settingsFile?: string): Promise<void> {
    const raw = await readFile(configPath, "utf8");
    const parsed = JSON.parse(raw) as ServersConfigFile;
    const baseDir = path.dirname(configPath);

    // One broken server must not take the others down with it.
    const failures: string[] = [];
    for (const server of parsed.servers) {
      if (server.enabled === false || (capsuleFolder && !["local", "gmail", "calendar", "drive"].includes(server.id))) continue;
      try {
        const manifestAbs = path.resolve(baseDir, server.manifestPath);
        const manifestRaw = await readFile(manifestAbs, "utf8");
        const manifest = JSON.parse(manifestRaw) as ToolManifest;
        if (capsuleFolder && server.id === "local") {
          const fileTools = new Set(["fs_read_file", "fs_list_dir", "fs_create_folder"]);
          manifest.tools = manifest.tools.filter((tool) => fileTools.has(tool.name));
        }
        const resolvedArgs = server.args.map((arg) =>
          arg.startsWith(".") ? path.resolve(baseDir, arg) : arg
        );
        const conn = new McpStdioClient({
          serverId: server.id,
          command: server.command,
          args: resolvedArgs,
          env: {
            ...(settingsFile && server.id === "local" && { PENGU_FOLDER_SETTINGS: settingsFile }),
            PENGU_CAPSULE_FOLDER: capsuleFolder ?? "",
            PENGU_GOOGLE_CREDENTIAL_DIR: credentialDir ?? "",
            ...(capsuleFolder && { PENGU_APPROVED_ROOTS: capsuleFolder }),
          },
        });
        await this.registerServer(conn, manifest);
      } catch (err) {
        failures.push(`${server.id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (failures.length) {
      throw new Error(`Some MCP servers did not start (${failures.join("; ")})`);
    }
  }

  getTool(toolName: string): RegisteredTool | undefined {
    return this.tools.get(toolName);
  }

  listRegisteredTools(): RegisteredTool[] {
    return Array.from(this.tools.values());
  }

  isServerConnected(serverId: string): boolean {
    return this.connections.get(serverId)?.isConnected() ?? false;
  }

  /**
   * Agent-only tools (manifest `modelVisible: false`, e.g. peer_poll, peer_preview)
   * are never offered to the model, and the runtime refuses them if named.
   */
  isModelVisible(toolName: string): boolean {
    const reg = this.tools.get(toolName);
    return reg !== undefined && reg.manifest.modelVisible !== false;
  }

  /**
   * Returns OpenAI-compatible tool definitions safe to pass to GLM.
   * Reserved authorization fields are guaranteed to be absent.
   */
  getModelVisibleTools(): ModelVisibleToolDefinition[] {
    return this.listRegisteredTools()
      .filter((tool) => this.isServerConnected(tool.server) && tool.manifest.modelVisible !== false)
      .map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: `[${t.manifest.riskClass}] ${t.description}`,
        parameters: this.proposalSchema(t),
      },
      }));
  }

  private proposalSchema(tool: RegisteredTool): Record<string, unknown> {
    return this.stripReservedFieldsFromSchema(tool.inputSchema,
      tool.name === "gmail_send_draft" ? ["contentHash"] : []);
  }

  validateProposal(name: string, args: Record<string, unknown>): string | undefined {
    const tool = this.getTool(name);
    if (!tool || !this.isServerConnected(tool.server)) return "This tool is unavailable.";
    if ([RESERVED_APPROVAL_TOKEN_FIELD, "_authorization", "_meta"].some(field => Object.hasOwn(args, field))) {
      return "Tool arguments cannot include authorization fields.";
    }
    try {
      let validate = this.proposalValidators.get(name);
      if (!validate) {
        validate = this.schemaValidator.getValidator(this.proposalSchema(tool));
        this.proposalValidators.set(name, validate);
      }
      const result = validate(args);
      if (!result.valid) return "Invalid tool arguments: " + result.errorMessage;
    } catch {
      return "Cannot validate this tool's arguments.";
    }
  }

  validateToolArgs(
    toolName: string,
    args: Record<string, unknown>
  ): { valid: boolean; reason?: string } {
    const reg = this.tools.get(toolName);
    if (!reg) {
      return { valid: false, reason: `Unknown tool '${toolName}'.` };
    }
    if (RESERVED_APPROVAL_TOKEN_FIELD in args) {
      return {
        valid: false,
        reason: `Reserved field '${RESERVED_APPROVAL_TOKEN_FIELD}' cannot be supplied in tool arguments.`,
      };
    }
    const required = reg.inputSchema.required;
    if (Array.isArray(required)) {
      for (const reqKey of required) {
        if (typeof reqKey === "string" && !(reqKey in args)) {
          return {
            valid: false,
            reason: `Missing required argument '${reqKey}' for tool '${toolName}'.`,
          };
        }
      }
    }
    return { valid: true };
  }

  async invokeTool(
    toolName: string,
    args: Record<string, unknown>,
    approvalToken?: SignedApprovalToken
  ): Promise<ToolCallResult> {
    const reg = this.tools.get(toolName);
    if (!reg) {
      return {
        ok: false,
        error: {
          code: "UNKNOWN_TOOL",
          message: `Tool '${toolName}' is not registered in McpToolRegistry.`,
        },
      };
    }
    const validation = this.validateToolArgs(toolName, args);
    if (!validation.valid) {
      return {
        ok: false,
        error: {
          code: "INVALID_TOOL_ARGS",
          message: validation.reason ?? "Invalid tool arguments.",
        },
      };
    }
    const conn = this.connections.get(reg.server);
    if (!conn || !conn.isConnected()) {
      return {
        ok: false,
        error: {
          code: "SERVER_UNAVAILABLE",
          message: `MCP server '${reg.server}' is not connected.`,
        },
      };
    }
    return conn.callTool(toolName, args, approvalToken);
  }

  async closeAll(): Promise<void> {
    for (const conn of this.connections.values()) {
      await conn.close();
    }
    this.connections.clear();
  }

  private stripReservedFieldsFromSchema(
    schema: Record<string, unknown>,
    extra: string[] = [],
  ): Record<string, unknown> {
    const copy: Record<string, unknown> = { ...schema };
    const serverFields = [RESERVED_APPROVAL_TOKEN_FIELD, "_authorization", "_meta", ...extra];
    if (copy.properties && typeof copy.properties === "object") {
      const props = { ...(copy.properties as Record<string, unknown>) };
      for (const field of serverFields) delete props[field];
      copy.properties = props;
    }
    if (Array.isArray(copy.required)) {
      copy.required = copy.required.filter(
        (k) => !serverFields.includes(String(k))
      );
    }
    return copy;
  }
}
