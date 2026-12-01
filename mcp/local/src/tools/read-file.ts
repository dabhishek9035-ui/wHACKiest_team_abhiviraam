import { isUtf8 } from "node:buffer";
import { open } from "node:fs/promises";
import path from "node:path";
import { isPathInside, resolveWithinRoots } from "../platform/windows.js";
import { LocalToolError, type ToolContext } from "../types.js";

const MAX_BYTES = 32 * 1024;

export async function readFileText(ctx: ToolContext, args: { path?: unknown; root?: unknown }) {
  if (typeof args.path !== "string" || !args.path.trim() ||
      /[:\x00]/.test(args.path.replace(/^[a-z]:[\\/]/i, "")) ||
      args.path.split(/[\\/]/).includes("..")) {
    throw new LocalToolError("invalid_args", "Provide a file path inside an approved folder.");
  }
  const root = args.root === undefined
    ? ctx.roots.find(r => r.id === ctx.defaultRootId) ?? ctx.roots[0]
    : ctx.roots.find(r => r.absolute === args.root);
  if (!root) throw new LocalToolError("path_outside_scope", "Unknown approved folder.");
  const { target } = resolveWithinRoots([root], root.id, args.path, { mustExist: true });
  const limits = (ctx.env.PENGU_APPROVED_ROOTS ?? "").split(",").map(p => p.trim()).filter(Boolean);
  if (limits.length && !limits.some(folder => isPathInside(folder, target))) {
    throw new LocalToolError("path_outside_scope", "File resolves outside approved folders.");
  }
  if (![".txt", ".md"].includes(path.extname(target).toLowerCase())) {
    throw new LocalToolError("invalid_args", "Choose a .txt or .md file.");
  }
  const handle = await open(target, "r");
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_BYTES) {
      throw new LocalToolError("invalid_args", "Choose a regular text file of at most 32 KiB.");
    }
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await handle.read(buffer, size, buffer.length - size, null);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > MAX_BYTES) throw new LocalToolError("invalid_args", "File exceeds 32 KiB.");
    const bytes = buffer.subarray(0, size);
    if (bytes.includes(0) || !isUtf8(bytes)) {
      throw new LocalToolError("invalid_args", "The file must contain UTF-8 text.");
    }
    return { ok: true, tool: "fs_read_file", path: target, untrusted: true, content: new TextDecoder().decode(bytes) };
  } finally {
    await handle.close();
  }
}
