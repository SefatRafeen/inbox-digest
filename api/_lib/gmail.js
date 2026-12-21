// Server-side Gmail fetch + classification for the Inbox Digest backend.
// Mirrors the heuristics the browser version used: newest 14 days, max 50,
// Urgent/Important from Gmail labels + subject/snippet words, kinds
// reply/waiting/deadline/info, promotions/social skipped unless starred.

const API_BASE = 'https://gmail.googleapis.com/gmail/v1';

const DEADLINE_WORDS = /\b(deadline|due date|due by|expires?|expiring|last date|submit by|closing date|payment due|renew by|book by|rsvp)\b/i;
const URGENT_WORDS = /\b(urgent|asap|immediately|immediate action|important notice|action required|verify now|expires today)\b/i;
const WAITING_WORDS = /\b(reminder|follow[- ]?up|pending|waiting|still waiting|gentle reminder)\b/i;

export function classifyMessage(input) {
  const labels = input.labels || [];
  const text = `${input.subject || ''} ${input.snippet || ''}`;
  const unread = labels.includes('UNREAD');
  const important = labels.includes('IMPORTANT') || labels.includes('STARRED');
  const promotional =
    labels.includes('CATEGORY_PROMOTIONS') || labels.includes('CATEGORY_SOCIAL') || labels.includes('CATEGORY_UPDATES');
  const deadlineish = DEADLINE_WORDS.test(text);
  const urgentish = URGENT_WORDS.test(text);

  let kind;
  if (deadlineish) kind = 'deadline';
  else if (promotional || input.hasUnsubscribe) kind = 'info';
  else if (WAITING_WORDS.test(text)) kind = 'waiting';
  else if (unread) kind = 'reply';
  else kind = 'info';

  const isUrgent =
    (deadlineish && (unread || important || input.ageHours < 72)) ||
    (urgentish && unread) ||
    (unread && important && input.ageHours < 48);

  const icon = kind === 'deadline' ? 'calendar' : kind === 'waiting' ? 'clock' : kind === 'reply' ? 'envelope' : 'bell';
  const bits = [];
  if (unread) bits.push('Unread');
  if (important) bits.push('Important');
  if (kind === 'deadline') bits.push('Has a date/deadline');
  else if (kind === 'waiting') bits.push('Follow-up');
  else if (kind === 'reply') bits.push('Needs a reply');
  else if (promotional) bits.push('Update / promotion');
  const reason = bits.join(' · ') || 'Recent inbox mail';
  return { kind, priority: isUrgent ? 1 : 5, reason, icon };
}

const MONTH_INDEX = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
};

function isoDateOrEmpty(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return '';
  if (year < 2000 || year > 2100 || month < 0 || month > 11 || day < 1 || day > 31) return '';
  const d = new Date(Date.UTC(year, month, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month || d.getUTCDate() !== day) return '';
  const mm = String(month + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

/**
 * Best-effort deadline date found in plain text (subject/snippet/body):
 * ISO dates and "12 Jan 2027" / "January 12, 2027" forms. No year means
 * the reference year, rolled a year forward when clearly in the past.
 * Returns YYYY-MM-DD or '' when nothing plausible is found.
 */
export function parseDueDate(text, ref = new Date()) {
  const hay = String(text || '').slice(0, 6000);
  const iso = hay.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) {
    const found = isoDateOrEmpty(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    if (found) return found;
  }
  const monthName = 'jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec';
  const withYear = (day, monthWord, year) => {
    const month = MONTH_INDEX[String(monthWord).toLowerCase().slice(0, 3) === 'sep' && String(monthWord).toLowerCase().startsWith('sept') ? 'sept' : String(monthWord).toLowerCase().slice(0, 3)];
    let y = year ? Number(year) : ref.getFullYear();
    let found = isoDateOrEmpty(y, month, Number(day));
    if (!year && found) {
      const cutoff = new Date(ref.getTime() - 30 * 24 * 3600 * 1000);
      const candidate = new Date(`${found}T12:00:00Z`);
      if (candidate < cutoff) found = isoDateOrEmpty(y + 1, month, Number(day)) || found;
    }
    return found;
  };
  let m = hay.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthName})[a-z]*\\.?\\s*,?\\s*(\\d{4})?`, 'i'));
  if (m) {
    const found = withYear(m[1], m[2], m[3]);
    if (found) return found;
  }
  m = hay.match(new RegExp(`\\b(${monthName})[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*,?\\s*(\\d{4})?`, 'i'));
  if (m) {
    const found = withYear(m[2], m[1], m[3]);
    if (found) return found;
  }
  return '';
}

function extractAttachments(payload, out = []) {
  if (!payload) return out;
  const filename = String(payload.filename || '').trim();
  if (filename) {
    const size = payload.body && typeof payload.body.size === 'number' ? payload.body.size : 0;
    out.push({
      filename: filename.slice(0, 200),
      mimeType: String(payload.mimeType || 'application/octet-stream'),
      size,
    });
  }
  const parts = Array.isArray(payload.parts) ? payload.parts : [];
  for (const part of parts) extractAttachments(part, out);
  return out;
}

function headerValue(headers, name) {
  const found = (headers || []).find((h) => String(h.name || '').toLowerCase() === name.toLowerCase());
  return (found && found.value ? String(found.value) : '').trim();
}

function decodeBase64Url(data) {
  try {
    return Buffer.from(String(data), 'base64url').toString('utf8');
  } catch {
    return '';
  }
}

function htmlToText(html) {
  return String(html)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractBody(payload) {
  if (!payload) return '';
  const mime = String(payload.mimeType || '');
  const data = payload.body && typeof payload.body.data === 'string' ? payload.body.data : '';
  if (mime === 'text/plain' && data) return decodeBase64Url(data).trim();
  const parts = Array.isArray(payload.parts) ? payload.parts : [];
  for (const part of parts) {
    const text = extractBody(part);
    if (text) return text;
  }
  if (mime === 'text/html' && data) return htmlToText(decodeBase64Url(data));
  for (const part of parts) {
    if (String(part.mimeType || '') === 'text/html' && part.body && typeof part.body.data === 'string') {
      return htmlToText(decodeBase64Url(part.body.data));
    }
  }
  return '';
}

function gmailWebUrl(email, id) {
  const account = email ? `u/${encodeURIComponent(email)}/` : '';
  return `https://mail.google.com/mail/${account}#inbox/${encodeURIComponent(id)}`;
}

async function gmailFetch(accessToken, path) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    let detail = '';
    try {
      const body = await res.json();
      detail = (body && body.error && (body.error.message || body.error.status)) || '';
    } catch { /* non-JSON error body */ }
    if (res.status === 401) throw new Error('This Gmail connection has expired. Reconnect this account.');
    throw new Error(`Gmail request failed (${res.status})${detail ? `: ${detail}` : '.'}`);
  }
  return res.json();
}

export async function fetchAccountDigest(accessToken, email, maxResults = 50) {
  const q = encodeURIComponent('in:inbox newer_than:14d');
  const list = await gmailFetch(accessToken, `/users/me/messages?maxResults=${maxResults}&q=${q}`);
  const refs = Array.isArray(list && list.messages) ? list.messages : [];
  const out = [];
  const windowSize = 8;
  for (let start = 0; start < refs.length; start += windowSize) {
    const chunk = refs.slice(start, start + windowSize);
    const fetched = await Promise.all(
      chunk.map(async (ref) => {
        try {
          return await gmailFetch(accessToken, `/users/me/messages/${encodeURIComponent(ref.id)}?format=full`);
        } catch {
          return null;
        }
      }),
    );
    for (const raw of fetched) {
      if (!raw || !raw.id) continue;
      const labels = Array.isArray(raw.labelIds) ? raw.labelIds : [];
      const isPromo = labels.includes('CATEGORY_PROMOTIONS') || labels.includes('CATEGORY_SOCIAL');
      if (isPromo && !labels.includes('STARRED')) continue;
      const headers = raw.payload && Array.isArray(raw.payload.headers) ? raw.payload.headers : [];
      const sender = headerValue(headers, 'From') || 'Unknown sender';
      const subject = headerValue(headers, 'Subject') || '(No subject)';
      const to = headerValue(headers, 'To');
      const dateHeader = headerValue(headers, 'Date');
      const parsedDate = dateHeader ? new Date(dateHeader) : null;
      const internal = Number(raw.internalDate || 0);
      const when = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : internal ? new Date(internal) : new Date();
      const iso = when.toISOString();
      const snippet = String(raw.snippet || '').trim();
      const body = extractBody(raw.payload).slice(0, 12000);
      const classification = classifyMessage({
        subject,
        snippet,
        labels,
        ageHours: Math.max(0, (Date.now() - when.getTime()) / 3600000),
        hasUnsubscribe: !!headerValue(headers, 'List-Unsubscribe'),
      });
      out.push({
        id: `gmail-${raw.id}`,
        accountEmail: email,
        kind: classification.kind,
        icon: classification.icon,
        sender,
        subject,
        snippet,
        summary: body ? body.slice(0, 600) : snippet.slice(0, 600),
        body: body || snippet,
        reason: classification.reason,
        sourceURL: gmailWebUrl(email, String(raw.id)),
        to,
        date: iso,
        sentAt: iso,
        receivedAt: iso,
        priority: classification.priority,
        dueAt: classification.kind === 'deadline' ? parseDueDate(`${subject} ${snippet} ${body.slice(0, 3000)}`, when) : '',
        unread: labels.includes('UNREAD'),
        attachments: extractAttachments(raw.payload).slice(0, 10),
        labels,
      });
    }
  }
  out.sort((a, b) => String(b.sentAt || b.date).localeCompare(String(a.sentAt || a.date)));
  return out;
}
