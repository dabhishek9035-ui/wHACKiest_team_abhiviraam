import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Readable } from 'node:stream';
import { z } from 'zod';
import { getOAuthClient } from './auth.js';

const server = new McpServer({ name: 'pengu-drive', version: '1.0.0' });
const filesUrl = 'https://www.googleapis.com/drive/v3/files';
const fields = 'id,name,mimeType,webViewLink,modifiedTime';
const exportTypes = new Map([
  ['application/vnd.google-apps.document', 'text/plain'],
  ['application/vnd.google-apps.presentation', 'text/plain'],
  ['application/vnd.google-apps.spreadsheet', 'text/csv'],
]);
const result = (content: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify({ untrusted: true, content }) }] });

server.tool('drive_search_files', 'Search Google Drive by keyword. Omit query to list recent files.', {
  query: z.string().trim().min(1).max(500).optional(),
  pageToken: z.string().min(1).max(4096).optional(),
}, async ({ query, pageToken }) => {
  const auth = await getOAuthClient('Drive');
  const term = query?.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = term ? "trashed = false and (name contains '" + term + "' or fullText contains '" + term + "')" : 'trashed = false';
  const response = await auth.request({ url: filesUrl, params: {
    q, pageToken, pageSize: 20, orderBy: 'modifiedTime desc', fields: 'nextPageToken,files(' + fields + ')',
    supportsAllDrives: true, includeItemsFromAllDrives: true,
  } });
  return result(response.data);
});

server.tool('drive_read_file', 'Read Google Docs, Slides, the first sheet of a spreadsheet, or an uploaded text file. Use a file ID from search.', {
  fileId: z.string().regex(/^[a-zA-Z0-9_-]{1,256}$/),
}, async ({ fileId }) => {
  const auth = await getOAuthClient('Drive');
  const url = filesUrl + '/' + fileId;
  const { data: file } = await auth.request<{ name: string; mimeType: string }>({ url, params: { fields, supportsAllDrives: true } });
  const mimeType = exportTypes.get(file.mimeType);
  if (!mimeType && !/^(?:text\/|application\/(?:json|xml|javascript)$)/.test(file.mimeType)) {
    return result({ file, message: 'Text extraction is unavailable for this file type.' });
  }
  const { data } = await auth.request<Readable>({
    url: mimeType ? url + '/export' : url,
    params: mimeType ? { mimeType } : { alt: 'media', supportsAllDrives: true },
    responseType: 'stream',
  });
  const limit = 32 * 1024;
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of data) {
    const bytes = Buffer.from(chunk);
    chunks.push(bytes.subarray(0, limit - size));
    size += bytes.length;
    if (size > limit) break;
  }
  return result({ file, text: Buffer.concat(chunks).toString('utf8'), truncated: size > limit });
});

await server.connect(new StdioServerTransport());
