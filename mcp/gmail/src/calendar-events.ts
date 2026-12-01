import type { calendar_v3 } from 'googleapis';
import { z } from 'zod';
import { canonicalJson, sha256, verifyApproval, type ApprovalPayload } from './security.js';

export const calendarEventFields = {
  title: z.string().trim().min(1).max(250),
  start: z.union([z.iso.datetime({ offset: true }), z.iso.date()]),
  end: z.union([z.iso.datetime({ offset: true }), z.iso.date()]),
  location: z.string().max(500).optional(),
  description: z.string().max(4000).optional(),
};

const schema = z.strictObject(calendarEventFields);

export function calendarEvent(input: unknown) {
  const { title, start, end, location, description } = schema.parse(input);
  const allDay = start.length === 10;
  if (allDay !== (end.length === 10) || Date.parse(end) <= Date.parse(start)) {
    throw new Error('The end must be after the start. Use two dates for an all-day event or two timestamps with offsets for a timed event.');
  }
  return {
    summary: title,
    start: allDay ? { date: start } : { dateTime: start },
    end: allDay ? { date: end } : { dateTime: end },
    ...(location !== undefined && { location }),
    ...(description !== undefined && { description }),
  };
}

export const calendarApprovalHash = (calendarId: string, event: ReturnType<typeof calendarEvent>) =>
  sha256(canonicalJson({ calendarId, event }));

export async function approvedCalendarInsert(
  api: Pick<calendar_v3.Calendar, 'events'>,
  calendarId: string,
  event: ReturnType<typeof calendarEvent>,
  approval: unknown,
) {
  const token = approval as (ApprovalPayload & { mac: string }) | undefined;
  if (typeof token?.approvalId !== 'string' || token.tool !== 'calendar_create_event' ||
      token.argsHash !== calendarApprovalHash(calendarId, event) ||
      typeof token.expiresAt !== 'string' || typeof token.mac !== 'string' ||
      !verifyApproval({ approvalId: token.approvalId, tool: token.tool, argsHash: token.argsHash,
        expiresAt: token.expiresAt }, token.mac)) {
    throw new Error('Creating this event requires a valid exact-action approval.');
  }

  // Retrying the same approved operation uses the same Calendar event ID.
  const id = 'pengu' + sha256(token.approvalId);
  const { data } = await api.events.insert({
    calendarId, requestBody: { ...event, id }, fields: 'id,htmlLink',
  });
  if (!data.id) throw new Error('Google did not confirm event creation. Check your Calendar before retrying.');
  return { eventId: data.id, url: data.htmlLink };
}
