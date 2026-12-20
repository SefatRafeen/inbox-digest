import type { Message, MessageKind } from './types';

export const messageTitle = (item: Message) => item.title || item.subject || item.sender;
export const priorityLabel = (item: Message) => (item.priority === 1 ? 'Urgent' : 'Important');

export function dateLabel(value: string, tz?: string, includeYear = false) {
  if (!value) return '—';
  const dateOnly = value.length === 10;
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: includeYear ? 'numeric' : undefined,
      timeZone: dateOnly ? 'UTC' : tz || undefined,
      ...(!dateOnly ? ({ hour: 'numeric', minute: '2-digit' } as const) : {}),
    }).format(new Date(dateOnly ? value + 'T12:00:00Z' : value));
  } catch {
    return '—';
  }
}

export const defaultReply: Record<MessageKind, string> = {
  reply: 'Acknowledge the message',
  waiting: 'Send a gentle reminder',
  deadline: 'Confirm the date',
  info: 'Thank them for the update',
};

/** All = empty selection. Unknown-account items (no sourceAccountId) show in All only. */
export function itemAccountMatches(item: Message, selected: string[]) {
  if (!selected.length) return true;
  return !!item.sourceAccountId && selected.includes(item.sourceAccountId);
}

export function vibrate(pattern: number | number[] = 8) {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(pattern);
  } catch {
    /* haptics are best-effort on web */
  }
}

export function normalizeMessage(raw: unknown, fallbackAccountId = ''): Message | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown, max = 20000) => (typeof v === 'string' ? v.slice(0, max) : '');
  const kind = (['reply', 'waiting', 'deadline', 'info'].includes(String(r.kind)) ? String(r.kind) : 'info') as MessageKind;
  const sender = str(r.sender, 200);
  const subject = str(r.subject, 500);
  if (!sender && !subject && !r.title) return null;
  const priorityRaw = typeof r.priority === 'number' && Number.isFinite(r.priority) ? Math.round(r.priority) : 5;
  const suggestions = Array.isArray(r.suggestions)
    ? [...new Set(r.suggestions.filter((s): s is string => typeof s === 'string').map((s) => s.trim()).filter(Boolean))].slice(0, 3)
    : [];
  return {
    id: str(r.id, 200) || `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    kind,
    title: str(r.title, 300) || undefined,
    icon: str(r.icon, 60) || undefined,
    to: str(r.to, 300) || undefined,
    decisionSummary: str(r.decisionSummary, 2000) || undefined,
    suggestions,
    dateKind: (['deadline', 'rsvp', 'event'].includes(String(r.dateKind)) ? String(r.dateKind) : undefined) as Message['dateKind'],
    sender,
    subject,
    summary: str(r.summary, 2000),
    body: str(r.body),
    sourceURL: str(r.sourceURL, 500),
    receivedAt: str(r.receivedAt, 60),
    sentAt: str(r.sentAt, 60),
    dueAt: str(r.dueAt, 60),
    timezone: str(r.timezone, 100),
    priority: Math.min(10, Math.max(1, priorityRaw)),
    reason: str(r.reason, 300),
    draft: str(r.draft, 6000),
    reviewed: r.reviewed === true,
    removed: false,
    sourceAccountId: str(r.sourceAccountId, 200) || fallbackAccountId,
  };
}
