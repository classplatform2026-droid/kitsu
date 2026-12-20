export class GoogleApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function googleFetchJson<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `Google API request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: { message?: string } };
      if (data?.error?.message) msg = data.error.message;
    } catch {
      // ignore json parse error
    }
    throw new GoogleApiError(msg, res.status);
  }
  return (await res.json()) as T;
}

export interface GmailMessageSummary {
  id: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
}

export async function listGmailMessages(
  accessToken: string,
  query = '',
  maxResults = 10
): Promise<GmailMessageSummary[]> {
  const qs = new URLSearchParams({ maxResults: String(maxResults) });
  if (query.trim()) qs.set('q', query.trim());
  const list = await googleFetchJson<{ messages?: Array<{ id: string }> }>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${qs.toString()}`,
    accessToken
  );
  const ids = (list.messages || []).slice(0, maxResults).map((m) => m.id);
  if (ids.length === 0) return [];

  const details = await Promise.all(
    ids.map((id) =>
      googleFetchJson<{
        id: string;
        snippet?: string;
        payload?: { headers?: Array<{ name: string; value: string }> };
      }>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        accessToken
      ).catch(() => null)
    )
  );

  return details
    .filter((d): d is NonNullable<typeof d> => Boolean(d))
    .map((d) => {
      const headers = d.payload?.headers || [];
      const getH = (name: string) =>
        headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
      return {
        id: d.id,
        subject: getH('Subject') || '(No subject)',
        from: getH('From') || 'Unknown sender',
        date: getH('Date') || '',
        snippet: d.snippet || '',
      };
    });
}

function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sendGmailMessage(
  accessToken: string,
  params: { to: string; subject: string; body: string }
): Promise<{ id: string }> {
  const safeTo = params.to.replace(/[\r\n]/g, '').trim();
  const safeSubject = params.subject.replace(/[\r\n]/g, '').trim();
  const mime = [
    `To: ${safeTo}`,
    `Subject: =?UTF-8?B?${btoa(unescape(encodeURIComponent(safeSubject)))}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    params.body,
  ].join('\r\n');

  return googleFetchJson<{ id: string }>(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ raw: encodeBase64UrlUtf8(mime) }),
    }
  );
}

export interface CalendarEventItem {
  id: string;
  summary: string;
  start: string;
  end: string;
  location: string;
  htmlLink: string;
}

export async function listCalendarEvents(
  accessToken: string,
  maxResults = 10
): Promise<CalendarEventItem[]> {
  const qs = new URLSearchParams({
    timeMin: new Date().toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: String(maxResults),
  });
  const data = await googleFetchJson<{
    items?: Array<{
      id: string;
      summary?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
      location?: string;
      htmlLink?: string;
    }>;
  }>(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${qs.toString()}`,
    accessToken
  );

  return (data.items || []).map((ev) => ({
    id: ev.id,
    summary: ev.summary || '(Untitled event)',
    start: ev.start?.dateTime || ev.start?.date || '',
    end: ev.end?.dateTime || ev.end?.date || '',
    location: ev.location || '',
    htmlLink: ev.htmlLink || '',
  }));
}

export async function createCalendarEvent(
  accessToken: string,
  params: { summary: string; startIso: string; endIso: string; description?: string }
): Promise<{ id: string; htmlLink?: string }> {
  return googleFetchJson<{ id: string; htmlLink?: string }>(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        summary: params.summary.trim(),
        description: params.description?.trim() || undefined,
        start: { dateTime: params.startIso },
        end: { dateTime: params.endIso },
      }),
    }
  );
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  webViewLink: string;
}

export async function listDriveFiles(
  accessToken: string,
  options?: { query?: string; mimeType?: string; pageSize?: number }
): Promise<DriveFileItem[]> {
  const parts = ['trashed = false'];
  if (options?.mimeType) {
    parts.push(`mimeType = '${options.mimeType.replace(/'/g, '')}'`);
  }
  if (options?.query?.trim()) {
    const escaped = options.query.trim().replace(/'/g, "\\'");
    parts.push(`name contains '${escaped}'`);
  }
  const qs = new URLSearchParams({
    q: parts.join(' and '),
    pageSize: String(options?.pageSize ?? 12),
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink)',
  });
  const data = await googleFetchJson<{ files?: DriveFileItem[] }>(
    `https://www.googleapis.com/drive/v3/files?${qs.toString()}`,
    accessToken
  );
  return data.files || [];
}

export interface GoogleDocPreview {
  documentId: string;
  title: string;
  previewText: string;
}

export async function readGoogleDocPreview(
  accessToken: string,
  documentId: string
): Promise<GoogleDocPreview> {
  const data = await googleFetchJson<{
    documentId: string;
    title?: string;
    body?: {
      content?: Array<{
        paragraph?: {
          elements?: Array<{ textRun?: { content?: string } }>;
        };
      }>;
    };
  }>(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`,
    accessToken
  );
  const chunks: string[] = [];
  for (const el of data.body?.content || []) {
    for (const run of el.paragraph?.elements || []) {
      if (run.textRun?.content) chunks.push(run.textRun.content);
    }
    if (chunks.join('').length > 1500) break;
  }
  return {
    documentId: data.documentId,
    title: data.title || 'Untitled document',
    previewText: chunks.join('').trim().slice(0, 1500),
  };
}

export interface GoogleSheetPreview {
  spreadsheetId: string;
  title: string;
  sheetNames: string[];
  rows: string[][];
}

export async function readGoogleSheetPreview(
  accessToken: string,
  spreadsheetId: string
): Promise<GoogleSheetPreview> {
  const meta = await googleFetchJson<{
    spreadsheetId: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,properties.title,sheets.properties.title`,
    accessToken
  );
  const sheetNames = (meta.sheets || [])
    .map((s) => s.properties?.title || '')
    .filter(Boolean);
  let rows: string[][] = [];
  if (sheetNames.length > 0) {
    const first = encodeURIComponent(`'${sheetNames[0].replace(/'/g, "''")}'!A1:F10`);
    const vals = await googleFetchJson<{ values?: string[][] }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${first}`,
      accessToken
    ).catch(() => ({ values: [] }));
    rows = vals.values || [];
  }
  return {
    spreadsheetId: meta.spreadsheetId,
    title: meta.properties?.title || 'Untitled sheet',
    sheetNames,
    rows,
  };
}

export interface GoogleTaskItem {
  id: string;
  title: string;
  status: string;
  due?: string;
}

export async function listGoogleTasks(accessToken: string): Promise<GoogleTaskItem[]> {
  const data = await googleFetchJson<{ items?: GoogleTaskItem[] }>(
    'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks?showCompleted=false&maxResults=15',
    accessToken
  );
  return data.items || [];
}

export async function createGoogleTask(
  accessToken: string,
  params: { title: string; notes?: string }
): Promise<GoogleTaskItem> {
  return googleFetchJson<GoogleTaskItem>(
    'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        title: params.title.trim(),
        notes: params.notes?.trim() || undefined,
      }),
    }
  );
}

export interface YouTubeChannelItem {
  id: string;
  title: string;
  description: string;
  thumbnail: string;
  kind: 'subscription' | 'playlist';
  itemCount?: number;
}

export async function listYouTubeLibrary(
  accessToken: string
): Promise<YouTubeChannelItem[]> {
  const [subs, lists] = await Promise.all([
    googleFetchJson<{
      items?: Array<{
        id: string;
        snippet?: {
          title?: string;
          description?: string;
          thumbnails?: { default?: { url?: string } };
        };
      }>;
    }>(
      'https://www.googleapis.com/youtube/v3/subscriptions?part=snippet&mine=true&maxResults=8',
      accessToken
    ).catch(() => ({ items: [] })),
    googleFetchJson<{
      items?: Array<{
        id: string;
        snippet?: {
          title?: string;
          description?: string;
          thumbnails?: { default?: { url?: string } };
        };
        contentDetails?: { itemCount?: number };
      }>;
    }>(
      'https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&mine=true&maxResults=8',
      accessToken
    ).catch(() => ({ items: [] })),
  ]);

  const out: YouTubeChannelItem[] = [];
  for (const p of lists.items || []) {
    out.push({
      id: `pl-${p.id}`,
      title: p.snippet?.title || 'Untitled playlist',
      description: p.snippet?.description || '',
      thumbnail: p.snippet?.thumbnails?.default?.url || '',
      kind: 'playlist',
      itemCount: p.contentDetails?.itemCount,
    });
  }
  for (const s of subs.items || []) {
    out.push({
      id: `sub-${s.id}`,
      title: s.snippet?.title || 'Subscribed channel',
      description: s.snippet?.description || '',
      thumbnail: s.snippet?.thumbnails?.default?.url || '',
      kind: 'subscription',
    });
  }
  return out;
}
