import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, RefreshCw, Search, Send, X } from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';
import type { GoogleAppCatalogItem } from '../../services/connect/appCatalog';
import {
  GoogleApiError,
  createCalendarEvent,
  createGoogleTask,
  listCalendarEvents,
  listDriveFiles,
  listGmailMessages,
  listGoogleTasks,
  listYouTubeLibrary,
  readGoogleDocPreview,
  readGoogleSheetPreview,
  sendGmailMessage,
  type CalendarEventItem,
  type DriveFileItem,
  type GmailMessageSummary,
  type GoogleDocPreview,
  type GoogleSheetPreview,
  type GoogleTaskItem,
  type YouTubeChannelItem,
} from '../../services/google/googleWorkspaceApi';

interface GoogleAppDrawerProps {
  app: GoogleAppCatalogItem;
  accessToken: string | null;
  userEmail: string | null;
  enabledForAi: boolean;
  onToggleEnabled: () => void;
  onSignIn: () => void;
  isSigningIn: boolean;
  onTokenExpired: () => void;
  onClose: () => void;
}

type PendingConfirm =
  | { kind: 'gmail'; to: string; subject: string; body: string }
  | { kind: 'calendar'; summary: string; startIso: string; endIso: string; description: string }
  | { kind: 'task'; title: string; notes: string };

function safeUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return /^https?:\/\//i.test(url.trim()) ? url.trim() : null;
}

function formatDate(raw: string): string {
  if (!raw) return '';
  const ts = Date.parse(raw);
  if (Number.isNaN(ts)) return raw;
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function GoogleAppDrawer({
  app,
  accessToken,
  userEmail,
  enabledForAi,
  onToggleEnabled,
  onSignIn,
  isSigningIn,
  onTokenExpired,
  onClose,
}: GoogleAppDrawerProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [emails, setEmails] = useState<GmailMessageSummary[]>([]);
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [tasks, setTasks] = useState<GoogleTaskItem[]>([]);
  const [ytItems, setYtItems] = useState<YouTubeChannelItem[]>([]);
  const [docPreview, setDocPreview] = useState<GoogleDocPreview | null>(null);
  const [sheetPreview, setSheetPreview] = useState<GoogleSheetPreview | null>(null);

  // Compose / create forms
  const [composeOpen, setComposeOpen] = useState(false);
  const [mailTo, setMailTo] = useState('');
  const [mailSubject, setMailSubject] = useState('');
  const [mailBody, setMailBody] = useState('');

  const [eventTitle, setEventTitle] = useState('');
  const [eventStart, setEventStart] = useState('');
  const [eventEnd, setEventEnd] = useState('');
  const [eventDesc, setEventDesc] = useState('');

  const [taskTitle, setTaskTitle] = useState('');
  const [taskNotes, setTaskNotes] = useState('');

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(
    async (queryOverride?: string) => {
      if (!accessToken) return;
      setLoading(true);
      setError(null);
      setDocPreview(null);
      setSheetPreview(null);
      const q = (queryOverride !== undefined ? queryOverride : searchQuery).trim();

      try {
        if (app.id === 'gmail') {
          setEmails(await listGmailMessages(accessToken, q, 10));
        } else if (app.id === 'calendar') {
          setEvents(await listCalendarEvents(accessToken, 10));
        } else if (app.id === 'drive') {
          setFiles(await listDriveFiles(accessToken, { query: q, pageSize: 12 }));
        } else if (app.id === 'docs') {
          setFiles(
            await listDriveFiles(accessToken, {
              query: q,
              mimeType: 'application/vnd.google-apps.document',
              pageSize: 10,
            })
          );
        } else if (app.id === 'sheets') {
          setFiles(
            await listDriveFiles(accessToken, {
              query: q,
              mimeType: 'application/vnd.google-apps.spreadsheet',
              pageSize: 10,
            })
          );
        } else if (app.id === 'tasks') {
          setTasks(await listGoogleTasks(accessToken));
        } else if (app.id === 'youtube') {
          setYtItems(await listYouTubeLibrary(accessToken));
        }
      } catch (err) {
        if (err instanceof GoogleApiError && err.status === 401) {
          onTokenExpired();
          setError('Your Google session expired. Sign in again to continue.');
        } else {
          setError(err instanceof Error ? err.message : `Failed to load ${app.name}.`);
        }
      } finally {
        setLoading(false);
      }
    },
    [accessToken, app.id, app.name, onTokenExpired, searchQuery]
  );

  useEffect(() => {
    setComposeOpen(false);
    setPendingConfirm(null);
    setSuccess(null);
    setSearchQuery('');
    if (accessToken) {
      void loadData('');
    }
  }, [accessToken, app.id, loadData]);

  const handleOpenPreview = async (file: DriveFileItem) => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      if (app.id === 'docs') {
        setDocPreview(await readGoogleDocPreview(accessToken, file.id));
      } else if (app.id === 'sheets') {
        setSheetPreview(await readGoogleSheetPreview(accessToken, file.id));
      }
    } catch (err) {
      if (err instanceof GoogleApiError && err.status === 401) {
        onTokenExpired();
      }
      setError(err instanceof Error ? err.message : 'Could not load preview.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!pendingConfirm || !accessToken) return;
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      if (pendingConfirm.kind === 'gmail') {
        await sendGmailMessage(accessToken, pendingConfirm);
        setSuccess(`Email sent to ${pendingConfirm.to}.`);
        setMailTo('');
        setMailSubject('');
        setMailBody('');
        setComposeOpen(false);
        await loadData();
      } else if (pendingConfirm.kind === 'calendar') {
        await createCalendarEvent(accessToken, pendingConfirm);
        setSuccess(`Event "${pendingConfirm.summary}" added.`);
        setEventTitle('');
        setEventStart('');
        setEventEnd('');
        setEventDesc('');
        setComposeOpen(false);
        await loadData();
      } else if (pendingConfirm.kind === 'task') {
        await createGoogleTask(accessToken, pendingConfirm);
        setSuccess(`Task "${pendingConfirm.title}" added.`);
        setTaskTitle('');
        setTaskNotes('');
        setComposeOpen(false);
        await loadData();
      }
    } catch (err) {
      if (err instanceof GoogleApiError && err.status === 401) {
        onTokenExpired();
      }
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setSubmitting(false);
      setPendingConfirm(null);
    }
  };

  const canSearch = app.id === 'gmail' || app.id === 'drive' || app.id === 'docs' || app.id === 'sheets';

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-black/55" onClick={onClose} aria-hidden="true" />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[#2C3340] bg-[#161A22]">
        <div className="flex items-start justify-between gap-3 border-b border-[#2C3340] px-5 py-4">
          <div className="min-w-0">
            <h3 className="truncate font-display text-base font-semibold text-[#E8F0FF]">
              {app.name}
            </h3>
            <p className="mt-0.5 text-xs text-[#8F9BAD]">
              <span className={accessToken ? 'text-[#42C98A]' : 'text-[#8F9BAD]'}>
                {accessToken ? 'Connected' : 'Not signed in'}
              </span>
              <span aria-hidden="true"> · </span>
              <span>{app.capabilities}</span>
              {userEmail && accessToken && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="truncate">{userEmail}</span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#8F9BAD] hover:bg-[#1D222B] hover:text-[#E8F0FF] cursor-pointer"
            aria-label="Close drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {!accessToken ? (
            <div className="space-y-4 py-6">
              <p className="text-xs leading-relaxed text-[#8F9BAD]">
                Sign in with your Google account to unlock {app.name} and your other Google
                Workspace & YouTube services. Write actions always ask for confirmation first.
              </p>
              <GoogleSignInButton onClick={onSignIn} disabled={isSigningIn} />
            </div>
          ) : (
            <>
              {/* Access Toggle + Refresh + Compose */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2C3340] pb-3">
                <button
                  type="button"
                  onClick={onToggleEnabled}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                    enabledForAi
                      ? 'bg-[#223552] text-[#5BA2FF]'
                      : 'border border-[#2C3340] bg-[#1D222B] text-[#8F9BAD]'
                  }`}
                >
                  {enabledForAi ? 'Enabled' : 'Paused'}
                </button>

                <div className="flex items-center gap-1.5">
                  {app.writeActionLabel && (
                    <button
                      type="button"
                      onClick={() => setComposeOpen((v) => !v)}
                      className="rounded-md bg-[#368BFF] px-2.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap"
                    >
                      {composeOpen ? 'Cancel' : app.writeActionLabel}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void loadData()}
                    className="inline-flex items-center gap-1 rounded-md border border-[#2C3340] bg-[#1D222B] px-2.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {error && (
                <div className="rounded-lg border border-[#F06D78]/35 bg-[#F06D78]/10 px-3 py-2 text-xs text-[#FAD0D4]">
                  {error}
                </div>
              )}
              {success && (
                <div className="rounded-lg border border-[#42C98A]/35 bg-[#42C98A]/10 px-3 py-2 text-xs text-[#C8F5DF]">
                  {success}
                </div>
              )}

              {/* Optional Write Form (ALWAYS triggers confirmation modal before sending) */}
              {composeOpen && app.id === 'gmail' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!mailTo.trim() || !mailSubject.trim()) return;
                    setPendingConfirm({
                      kind: 'gmail',
                      to: mailTo.trim(),
                      subject: mailSubject.trim(),
                      body: mailBody,
                    });
                  }}
                  className="space-y-2.5 border-b border-[#2C3340] pb-4"
                >
                  <input
                    type="email"
                    required
                    value={mailTo}
                    onChange={(e) => setMailTo(e.target.value)}
                    placeholder="Recipient email"
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
                  />
                  <input
                    type="text"
                    required
                    value={mailSubject}
                    onChange={(e) => setMailSubject(e.target.value)}
                    placeholder="Subject"
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
                  />
                  <textarea
                    rows={4}
                    required
                    value={mailBody}
                    onChange={(e) => setMailBody(e.target.value)}
                    placeholder="Write your message..."
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                  >
                    <Send className="h-3 w-3" />
                    <span>Review & send</span>
                  </button>
                </form>
              )}

              {composeOpen && app.id === 'calendar' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!eventTitle.trim() || !eventStart || !eventEnd) return;
                    setPendingConfirm({
                      kind: 'calendar',
                      summary: eventTitle.trim(),
                      startIso: new Date(eventStart).toISOString(),
                      endIso: new Date(eventEnd).toISOString(),
                      description: eventDesc,
                    });
                  }}
                  className="space-y-2.5 border-b border-[#2C3340] pb-4"
                >
                  <input
                    type="text"
                    required
                    value={eventTitle}
                    onChange={(e) => setEventTitle(e.target.value)}
                    placeholder="Event title"
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
                  />
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="space-y-1 text-[11px] text-[#8F9BAD]">
                      <span>Start</span>
                      <input
                        type="datetime-local"
                        required
                        value={eventStart}
                        onChange={(e) => setEventStart(e.target.value)}
                        className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-2.5 py-1.5 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                      />
                    </label>
                    <label className="space-y-1 text-[11px] text-[#8F9BAD]">
                      <span>End</span>
                      <input
                        type="datetime-local"
                        required
                        value={eventEnd}
                        onChange={(e) => setEventEnd(e.target.value)}
                        className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-2.5 py-1.5 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                      />
                    </label>
                  </div>
                  <input
                    type="text"
                    value={eventDesc}
                    onChange={(e) => setEventDesc(e.target.value)}
                    placeholder="Optional notes"
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                  >
                    Review & add event
                  </button>
                </form>
              )}

              {composeOpen && app.id === 'tasks' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!taskTitle.trim()) return;
                    setPendingConfirm({
                      kind: 'task',
                      title: taskTitle.trim(),
                      notes: taskNotes,
                    });
                  }}
                  className="space-y-2.5 border-b border-[#2C3340] pb-4"
                >
                  <input
                    type="text"
                    required
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    placeholder="Task title"
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={taskNotes}
                    onChange={(e) => setTaskNotes(e.target.value)}
                    placeholder="Optional notes"
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                  >
                    Review & add task
                  </button>
                </form>
              )}

              {/* Search Bar for Gmail / Drive / Docs / Sheets */}
              {canSearch && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void loadData(searchQuery);
                  }}
                  className="relative"
                >
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6F7B8F]" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={`Search ${app.name}...`}
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] py-2 pl-9 pr-3 text-xs text-[#E8F0FF] placeholder:text-[#6F7B8F] focus:border-[#368BFF] focus:outline-none"
                  />
                </form>
              )}

              {/* Doc / Sheet Preview */}
              {docPreview && (
                <div className="space-y-2 rounded-lg border border-[#2C3340] bg-[#111318] p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-[#E8F0FF]">
                      {docPreview.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDocPreview(null)}
                      className="text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                  <p className="max-h-48 overflow-y-auto whitespace-pre-wrap text-[11px] leading-relaxed text-[#A7B4C7]">
                    {docPreview.previewText || 'Empty document.'}
                  </p>
                </div>
              )}

              {sheetPreview && (
                <div className="space-y-2 rounded-lg border border-[#2C3340] bg-[#111318] p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-[#E8F0FF]">
                      {sheetPreview.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSheetPreview(null)}
                      className="text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                  {sheetPreview.rows.length === 0 ? (
                    <p className="text-[11px] text-[#8F9BAD]">No rows in first sheet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[11px] text-[#A7B4C7]">
                        <tbody>
                          {sheetPreview.rows.map((row, rIdx) => (
                            <tr key={rIdx} className="border-t border-[#2C3340]/60">
                              {row.map((cell, cIdx) => (
                                <td key={cIdx} className="py-1 pr-3 whitespace-nowrap">
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Live Lists */}
              {loading ? (
                <p className="text-xs text-[#6F7B8F]">Loading live data...</p>
              ) : app.id === 'gmail' ? (
                emails.length === 0 ? (
                  <p className="text-xs text-[#6F7B8F]">No emails found.</p>
                ) : (
                  <div className="divide-y divide-[#2C3340]">
                    {emails.map((m) => (
                      <div key={m.id} className="py-2.5 space-y-0.5">
                        <div className="truncate text-xs font-medium text-[#E8F0FF]">
                          {m.subject}
                        </div>
                        <div className="truncate text-[11px] text-[#8F9BAD]">
                          {m.from}
                        </div>
                        {m.snippet && (
                          <p className="line-clamp-2 text-[11px] text-[#6F7B8F]">{m.snippet}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )
              ) : app.id === 'calendar' ? (
                events.length === 0 ? (
                  <p className="text-xs text-[#6F7B8F]">No upcoming events.</p>
                ) : (
                  <div className="divide-y divide-[#2C3340]">
                    {events.map((ev) => (
                      <div key={ev.id} className="flex items-start justify-between gap-2 py-2.5">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-[#E8F0FF]">
                            {ev.summary}
                          </div>
                          <div className="text-[11px] text-[#8F9BAD] tabular-nums">
                            {formatDate(ev.start)}
                            {ev.location ? ` · ${ev.location}` : ''}
                          </div>
                        </div>
                        {safeUrl(ev.htmlLink) && (
                          <a
                            href={safeUrl(ev.htmlLink)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="shrink-0 p-1 text-[#8F9BAD] hover:text-[#E8F0FF]"
                            aria-label="Open event"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )
              ) : app.id === 'drive' || app.id === 'docs' || app.id === 'sheets' ? (
                files.length === 0 ? (
                  <p className="text-xs text-[#6F7B8F]">No matching files found.</p>
                ) : (
                  <div className="divide-y divide-[#2C3340]">
                    {files.map((f) => (
                      <div key={f.id} className="flex items-center justify-between gap-2 py-2.5">
                        <div className="min-w-0 flex-1">
                          {app.id === 'docs' || app.id === 'sheets' ? (
                            <button
                              type="button"
                              onClick={() => void handleOpenPreview(f)}
                              className="block max-w-full truncate text-left text-xs font-medium text-[#E8F0FF] hover:text-[#5BA2FF] cursor-pointer"
                            >
                              {f.name}
                            </button>
                          ) : safeUrl(f.webViewLink) ? (
                            <a
                              href={safeUrl(f.webViewLink)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block max-w-full truncate text-left text-xs font-medium text-[#E8F0FF] hover:text-[#5BA2FF]"
                            >
                              {f.name}
                            </a>
                          ) : (
                            <span className="block max-w-full truncate text-left text-xs font-medium text-[#E8F0FF]">
                              {f.name}
                            </span>
                          )}
                          <div className="text-[11px] text-[#6F7B8F] tabular-nums">
                            Modified {formatDate(f.modifiedTime)}
                          </div>
                        </div>
                        {safeUrl(f.webViewLink) && (
                          <a
                            href={safeUrl(f.webViewLink)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="shrink-0 p-1 text-[#8F9BAD] hover:text-[#E8F0FF]"
                            aria-label="Open file"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )
              ) : app.id === 'tasks' ? (
                tasks.length === 0 ? (
                  <p className="text-xs text-[#6F7B8F]">No open tasks.</p>
                ) : (
                  <div className="divide-y divide-[#2C3340]">
                    {tasks.map((t) => (
                      <div key={t.id} className="py-2.5">
                        <div className="text-xs font-medium text-[#E8F0FF]">{t.title}</div>
                        {t.due && (
                          <div className="text-[11px] text-[#8F9BAD] tabular-nums">
                            Due {formatDate(t.due)}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )
              ) : ytItems.length === 0 ? (
                <p className="text-xs text-[#6F7B8F]">No playlists or subscriptions found.</p>
              ) : (
                <div className="divide-y divide-[#2C3340]">
                  {ytItems.map((item) => (
                    <div key={item.id} className="py-2.5 space-y-0.5">
                      <div className="truncate text-xs font-medium text-[#E8F0FF]">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-[#8F9BAD]">
                        {item.kind === 'playlist'
                          ? `Playlist${typeof item.itemCount === 'number' ? ` · ${item.itemCount} videos` : ''}`
                          : 'Subscription'}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* Explicit Confirmation Modal for Write Actions */}
        {pendingConfirm && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 p-4">
            <div className="w-full max-w-sm space-y-3 rounded-xl border border-[#2C3340] bg-[#1D222B] p-4">
              <h4 className="font-display text-sm font-semibold text-[#E8F0FF]">
                {pendingConfirm.kind === 'gmail'
                  ? 'Confirm email send'
                  : pendingConfirm.kind === 'calendar'
                    ? 'Confirm new calendar event'
                    : 'Confirm new task'}
              </h4>
              <p className="text-xs leading-relaxed text-[#A7B4C7]">
                {pendingConfirm.kind === 'gmail'
                  ? `Send "${pendingConfirm.subject}" to ${pendingConfirm.to}?`
                  : pendingConfirm.kind === 'calendar'
                    ? `Create "${pendingConfirm.summary}" starting ${formatDate(pendingConfirm.startIso)}?`
                    : `Add task "${pendingConfirm.title}" to Google Tasks?`}
              </p>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setPendingConfirm(null)}
                  className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirmAction()}
                  className="rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Working...' : 'Confirm'}
                </button>
              </div>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
