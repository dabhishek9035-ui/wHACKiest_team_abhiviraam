import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { google } from 'googleapis';
import { z } from 'zod';
import { CALENDAR_SCOPES, getOAuthClient } from './auth.js';
import { approvedCalendarInsert, calendarEvent, calendarEventFields } from './calendar-events.js';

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
async function primaryCalendarForWrite() {
  const auth = await getOAuthClient('Calendar');
  const scopes = (auth.credentials.scope ?? '').split(/\s+/);
  if (!CALENDAR_SCOPES.every(scope => scopes.includes(scope))) {
    throw new Error('Disconnect and reconnect Calendar in Workspace Settings to grant event creation access.');
  }
  const api = google.calendar({ version: 'v3', auth });
  try {
    const { data } = await api.calendars.get({ calendarId: 'primary', fields: 'id' });
    if (data.id) return { api, calendarId: data.id };
  } catch {
    throw new Error('Could not identify the primary Calendar. Check the connection in Workspace Settings.');
  }
  throw new Error('Google did not identify the primary Calendar.');
}

const result = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] });

server.tool('calendar_preview_event', 'Preview a personal event on the primary Google Calendar.',
  calendarEventFields, async args => {
    const event = calendarEvent(args);
    const { calendarId } = await primaryCalendarForWrite();
    return result({ calendarId, event });
  });

server.tool('calendar_create_event', 'Create a personal event on the primary Google Calendar after review.',
  calendarEventFields, async (args, extra) => {
    const event = calendarEvent(args);
    const { api, calendarId } = await primaryCalendarForWrite();
    try {
      return result(await approvedCalendarInsert(api, calendarId, event, extra._meta?.penguApproval));
    } catch (error) {
      const message = error instanceof Error && error.message.includes('exact-action approval')
        ? error.message : 'Calendar did not confirm creation. Check your Calendar before retrying.';
      return { ...result({ message }), isError: true };
    }
  });

await server.connect(new StdioServerTransport());
