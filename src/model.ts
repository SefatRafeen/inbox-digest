import type { AttachmentRef, Message, MessageKind } from './types';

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

/**
 * Stable identity for a sender, used by Mute sender: the email address when
 * the From header has one ("Name <a@b.c>"), otherwise the trimmed sender text.
 * `key` is the lower-cased match value stored in mutedSenders; `label` is
 * what Settings shows.
 */
export function senderIdentity(sender: string): { key: string; label: string } {
  const raw = (sender || '').trim();
  const match = raw.match(/<([^>]+)>/);
  const email = (match ? match[1] : raw.includes('@') ? raw : '').trim().toLowerCase();
  return email
    ? { key: email, label: email }
    : { key: raw.toLowerCase(), label: raw || 'Unknown sender' };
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
  const labels = Array.isArray(r.labels)
    ? r.labels.filter((l): l is string => typeof l === 'string')
    : [];
  const attachments: AttachmentRef[] = Array.isArray(r.attachments)
    ? r.attachments
        .map((a) => {
          if (!a || typeof a !== 'object') return null;
          const o = a as Record<string, unknown>;
          const filename = str(o.filename, 200).trim();
          if (!filename) return null;
          return {
            filename,
            mimeType: str(o.mimeType, 100) || 'application/octet-stream',
            size: typeof o.size === 'number' && Number.isFinite(o.size) ? o.size : 0,
          };
        })
        .filter((a): a is AttachmentRef => !!a)
        .slice(0, 10)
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
    unread: typeof r.unread === 'boolean' ? r.unread : labels.includes('UNREAD'),
    pinned: r.pinned === true,
    snoozeUntil: str(r.snoozeUntil, 60),
    remindAt: str(r.remindAt, 60),
    attachments,
    sourceAccountId: str(r.sourceAccountId, 200) || fallbackAccountId,
  };
}
