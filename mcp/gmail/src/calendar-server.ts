import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { google } from 'googleapis';
import { z } from 'zod';
import { getOAuthClient } from './auth.js';

const server = new McpServer({ name: 'pengu-calendar', version: '1.0.0' });
const timestamp = z.string().datetime({ offset: true });
server.tool('calendar_list_events', 'List or search events on the primary calendar.', {
  query: z.string().trim().min(1).max(500).optional(),
  timeMin: timestamp.optional(),
  timeMax: timestamp.optional(),
  maxResults: z.number().int().min(1).max(50).default(10),
  pageToken: z.string().min(1).max(4096).optional(),
}, async ({ query, timeMin = new Date().toISOString(), timeMax, maxResults, pageToken }) => {
  if (timeMax && Date.parse(timeMax) <= Date.parse(timeMin)) {
    throw new Error('timeMax must be later than timeMin.');
  }
  const auth = await getOAuthClient('Calendar');
  const api = google.calendar({ version: 'v3', auth });
  try {
    const { data } = await api.events.list({
      calendarId: 'primary', singleEvents: true, orderBy: 'startTime',
      timeMin, timeMax, maxResults, pageToken, q: query,
      fields: 'timeZone,nextPageToken,items(id,summary,start,end,location,status,transparency)',
    });
    const content = { events: data.items ?? [], timeZone: data.timeZone, timeMin, nextPageToken: data.nextPageToken };
    return { content: [{ type: 'text', text: JSON.stringify({ untrusted: true, content }) }] };
  } catch {
    throw new Error('Calendar lookup failed. Check Calendar API access, sign-in, and the search filters.');
  }
});
await server.connect(new StdioServerTransport());
