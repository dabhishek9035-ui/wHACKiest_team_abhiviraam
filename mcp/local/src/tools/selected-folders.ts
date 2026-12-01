import { execFile } from "node:child_process";
import { realpath, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { buildCleanEnv, isPathInside } from "../platform/windows.js";
import { LocalToolError, type ToolResult } from "../types.js";

const run = promisify(execFile);

export async function readSelectedFolder(tool: string, args: Record<string, unknown>, folders: string[]): Promise<ToolResult> {
  if (!["fs_read_file", "fs_list_dir"].includes(tool) || !Array.isArray(folders) || !folders.length ||
      typeof args.path !== "string" || !args.path.trim() || args.path.split(/[\\/]/).includes("..") ||
      /[:\x00]/.test(args.path.replace(/^[a-z]:[\\/]/i, "")) || /^[\\/]{2}/.test(args.path)) {
    throw new LocalToolError("path_outside_scope", "Choose a path inside a selected read-only folder.");
  }
  const root = args.root ?? folders[0];
  if (typeof root !== "string" || !folders.includes(root)) throw new LocalToolError("path_outside_scope", "Unknown folder.");
  const absolute = path.resolve(root, args.path);
  const lexicalRoot = folders.find(folder => isPathInside(folder, absolute));
  if (!lexicalRoot) throw new LocalToolError("path_outside_scope", "Path is outside selected folders.");
  const target = await realpath(absolute);
  if (!isPathInside(lexicalRoot, target)) throw new LocalToolError("symlink_escape", "Path leaves the selected folder.");
  const item = await stat(target);
  const listing = tool === "fs_list_dir";
  if (listing ? !item.isDirectory() : !item.isFile() || item.size > 32768) {
    throw new LocalToolError("invalid_args", listing ? "Choose a directory." : "Choose a text file up to 32 KiB.");
  }
  const limit = Math.min(500, Math.max(1, Number(args.limit) || 200));
  const script = listing
    ? '$items = @(Get-ChildItem -LiteralPath $env:PENGU_READ_TARGET -Force | Select-Object -First ([int]$env:PENGU_READ_LIMIT + 1) | Select-Object Name,PSIsContainer); ConvertTo-Json -InputObject $items -Compress'
    : '$bytes = [byte[]]@(Get-Content -LiteralPath $env:PENGU_READ_TARGET -Encoding Byte -TotalCount 32769); [Convert]::ToBase64String($bytes)';
  const { stdout } = await run(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); " + script],
    { windowsHide: true, timeout: 15000, maxBuffer: 1024 * 1024, env: {
      ...buildCleanEnv(process.env), PENGU_READ_TARGET: target, PENGU_READ_LIMIT: String(limit),
    } });
  if (listing) {
    const items = JSON.parse(stdout) as { Name: string; PSIsContainer: boolean }[];
    const entries = items.slice(0, limit).map(item => ({ name: item.Name, type: item.PSIsContainer ? "directory" : "file" }));
    return { ok: true, tool, path: target, entries, count: entries.length, truncated: items.length > limit, untrusted: true };
  }
  const bytes = Buffer.from(stdout.trim(), "base64");
  if (bytes.length > 32768 || bytes.includes(0)) throw new LocalToolError("invalid_args", "Choose a UTF-8 text file up to 32 KiB.");
  return { ok: true, tool, path: target, content: new TextDecoder("utf-8", { fatal: true }).decode(bytes), untrusted: true };
}
