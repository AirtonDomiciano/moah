/** Consulta events.list da Calendar API v3. Só lê o calendário informado. */

import { AppError } from "../../domain/errors.js";

export interface CalendarEvent {
  id: string;
  title: string;
  when: string;
  allDay: boolean;
  /** Instante ISO do início. Dia inteiro fica sem instante. */
  start: string | null;
  /** Instante ISO do fim. Dia inteiro fica sem instante. */
  end: string | null;
  link: string | null;
  meetCode: string | null;
  /** Convite recusado por quem consulta. Não é prova de ausência na chamada. */
  declined: boolean;
}

export const AGENDA_QUERY_FAILURE = "Não consegui consultar a agenda.";
export const AGENDA_AUTH_FAILURE = "A conta Google não autorizou a leitura deste calendário.";
export const CALENDAR_API_LIBRARY_URL = "https://console.cloud.google.com/apis/library/calendar-json.googleapis.com";

const PAGE_SIZE = "250";
const MAX_PAGES = 50;

export function agendaApiDisabledSpeech(url: string = CALENDAR_API_LIBRARY_URL): string {
  return `A Calendar API está desativada. Ative a Google Calendar API em ${url} e espere alguns minutos.`;
}

export async function listEvents(
  input: {
    accessToken: string;
    calendarId: string;
    timeMin: string;
    timeMax: string;
    timeZone: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<CalendarEvent[]> {
  const events: CalendarEvent[] = [];
  let pageToken = "";
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params = new URLSearchParams({
      singleEvents: "true",
      orderBy: "startTime",
      timeMin: input.timeMin,
      timeMax: input.timeMax,
      maxResults: PAGE_SIZE,
      timeZone: input.timeZone,
    });
    if (pageToken) {
      params.set("pageToken", pageToken);
    }
    const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(input.calendarId)}/events?${params}`;
    let response: Response;
    try {
      response = await fetchImpl(url, { headers: { authorization: `Bearer ${input.accessToken}` } });
    } catch {
      throw new AppError(AGENDA_QUERY_FAILURE, "unavailable");
    }
    const body = await response.text().catch(() => "");
    if (!response.ok) {
      throw calendarError(response.status, body);
    }
    let payload: CalendarPage;
    try {
      payload = JSON.parse(body) as CalendarPage;
    } catch {
      throw new AppError(AGENDA_QUERY_FAILURE, "unavailable");
    }
    events.push(
      ...(payload.items ?? []).filter((item) => item.status !== "cancelled").map((item) => toEvent(item, input.timeZone)),
    );
    const next = payload.nextPageToken?.trim() ?? "";
    if (!next) {
      return events;
    }
    if (next === pageToken) {
      throw new AppError(AGENDA_QUERY_FAILURE, "unavailable");
    }
    pageToken = next;
  }
  throw new AppError(AGENDA_QUERY_FAILURE, "unavailable");
}

interface CalendarPage {
  nextPageToken?: string;
  items?: Array<{
    id?: string;
    status?: string;
    summary?: string;
    hangoutLink?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
    attendees?: Array<{ self?: boolean; responseStatus?: string }>;
    conferenceData?: { entryPoints?: Array<{ entryPointType?: string; uri?: string }> };
  }>;
}

function toEvent(item: NonNullable<CalendarPage["items"]>[number], timeZone: string): CalendarEvent {
  const timed = Boolean(item.start?.dateTime);
  const link = meetingLink(item);
  return {
    id: item.id?.trim() ?? "",
    title: item.summary?.trim() || "sem título",
    when: timed ? formatClock(item.start?.dateTime ?? "", timeZone) : "o dia inteiro",
    allDay: !timed,
    start: timed ? normalizeInstant(item.start?.dateTime ?? "") : null,
    end: timed ? normalizeInstant(item.end?.dateTime ?? "") : null,
    link,
    meetCode: meetCodeFromLink(link),
    declined: (item.attendees ?? []).some((person) => person.self === true && person.responseStatus === "declined"),
  };
}

function meetingLink(item: NonNullable<CalendarPage["items"]>[number]): string | null {
  const hangout = item.hangoutLink?.trim();
  if (hangout) {
    return hangout;
  }
  const video = item.conferenceData?.entryPoints?.find((point) => point.entryPointType === "video" && point.uri?.trim());
  return video?.uri?.trim() || null;
}

export function meetCodeFromLink(link: string | null): string | null {
  if (!link) {
    return null;
  }
  const found = link.match(/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})/i);
  return found?.[1]?.toLowerCase() ?? null;
}

function normalizeInstant(value: string): string | null {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  return new Date(parsed).toISOString();
}

function calendarError(status: number, body: string): AppError {
  if (status === 403) {
    const disabled = disabledApiUrl(body);
    if (disabled) {
      return new AppError(agendaApiDisabledSpeech(disabled), "unavailable");
    }
  }
  if (status === 401 || status === 403) {
    return new AppError(AGENDA_AUTH_FAILURE, "unavailable");
  }
  return new AppError(AGENDA_QUERY_FAILURE, "unavailable");
}

function disabledApiUrl(body: string): string | null {
  if (!/"reason"\s*:\s*"(?:accessNotConfigured|SERVICE_DISABLED)"/.test(body) && !/has not been used|it is disabled/i.test(body)) {
    return null;
  }
  const found = body.match(
    /https:\/\/console\.(?:developers|cloud)\.google\.com\/apis\/(?:api|library)\/calendar-json\.googleapis\.com[^"\\\s]*/,
  );
  return found?.[0] ?? CALENDAR_API_LIBRARY_URL;
}

function formatClock(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("pt-BR", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(instant));
  const hour = parts.find((part) => part.type === "hour")?.value ?? "0";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  return `${hour}:${minute}`;
}
