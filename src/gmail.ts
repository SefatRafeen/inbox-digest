// Browser-only Gmail connection for the standalone web version.
//
// Why this exists: the Wabi widget reads mail through Wabi's server-side
// Gmail connector. A static web page has no connector, so it connects to
// Gmail directly from the browser instead:
//
// - Google Identity Services OAuth2 *token* flow (no client secret, ever).
// - Scope: https://www.googleapis.com/auth/gmail.readonly only.
// - The access token lives in memory only (a module-level Map). It is never
//   written to localStorage, the repo, logs, or the exported JSON. Tokens
//   expire in about an hour; after that the account simply needs a reconnect.
// - The OAuth Client ID is a public identifier. It is resolved from the
//   VITE_GOOGLE_CLIENT_ID build env var when present, otherwise from a value
//   the user pastes into Settings > Accounts (kept in localStorage only).
//
// Nothing here contains real mail data: everything below is fetched live
// from the signed-in user's own mailbox at runtime.

import type { Message, MessageKind } from './types';
import { normalizeMessage } from './model';

export const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const GSI_SRC = 'https://accounts.google.com/gsi/client';
const CLIENT_ID_KEY = 'inbox-digest-google-client-id';
const API_BASE = 'https://gmail.googleapis.com/gmail/v1';

export type GmailConnectionInfo = { email: string; expiresAt: number };
type TokenRecord = GmailConnectionInfo & { accessToken: string };

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: { access_token?: string; expires_in?: number; error?: string }) => void;
            error_callback?: (error: { type?: string; message?: string }) => void;
          }) => {
            requestAccessToken: (options?: { hint?: string; prompt?: string }) => void;
          };
        };
      };
    };
  }
}

// accountId -> live token record. Memory only, by design.
const tokens = new Map<string, TokenRecord>();

export function registerConnection(accountId: string, accessToken: string, email: string, expiresAt: number) {
  tokens.set(accountId, { accessToken, email, expiresAt });
}

export function getConnection(accountId: string): TokenRecord | null {
  const rec = tokens.get(accountId);
  if (!rec) return null;
  if (Date.now() >= rec.expiresAt) return null; // expired: caller asks to reconnect
  return rec;
}

export function dropConnection(accountId: string) {
  const rec = tokens.get(accountId);
  tokens.delete(accountId);
  if (rec?.accessToken) {
    // Best-effort revoke so the token cannot be reused after disconnect.
    fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(rec.accessToken)}`, { method: 'POST' }).catch(() => undefined);
  }
}

export function getStoredClientId(): string {
  try {
    return (localStorage.getItem(CLIENT_ID_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setStoredClientId(clientId: string) {
  try {
    const v = clientId.trim();
    if (v) localStorage.setItem(CLIENT_ID_KEY, v);
    else localStorage.removeItem(CLIENT_ID_KEY);
  } catch {
    /* storage blocked: env var or re-paste next time */
  }
}

/** Build-time env wins; otherwise the value pasted in Settings > Accounts. */
export function resolveClientId(): string {
  const env = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim();
  if (env) return env;
  return getStoredClientId();
}

let gsiPromise: Promise<void> | null = null;

function loadGsi(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!gsiPromise) {
    gsiPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = GSI_SRC;
      script.async = true;
      script.onload = () => {
        if (window.google?.accounts?.oauth2) resolve();
        else reject(new Error('Google sign-in library did not load. Check your connection and try again.'));
      };
      script.onerror = () => {
        gsiPromise = null;
        reject(new Error('Could not load Google sign-in. Check your connection and try again.'));
      };
      document.head.appendChild(script);
    });
  }
  return gsiPromise;
}

/**
 * Opens Google's account chooser / consent for the readonly Gmail scope and
 * resolves with a short-lived access token (kept in memory by the caller).
 * `hintEmail` pre-hints the account row the user clicked, so connecting one
 * row signs in that mailbox.
 */
export async function connectGmail(
  clientId: string,
  hintEmail?: string,
): Promise<{ accessToken: string; expiresAt: number }> {
  await loadGsi();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) throw new Error('Google sign-in is not available right now. Try again in a moment.');
  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: GMAIL_READONLY_SCOPE,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new Error(gmailErrorText(response.error, 'Google sign-in was cancelled or failed.')));
          return;
        }
        const expiresInMs = Math.max(60_000, (response.expires_in || 3600) * 1000);
        resolve({ accessToken: response.access_token, expiresAt: Date.now() + expiresInMs });
      },
      error_callback: (error) => {
        reject(new Error(gmailErrorText(error.type, error.message || 'Google sign-in failed.')));
      },
    });
    client.requestAccessToken({
      hint: hintEmail || undefined,
      prompt: hintEmail ? 'select_account consent' : 'consent',
    });
  });
}

function gmailErrorText(code?: string, fallback?: string): string {
  if (!code) return fallback || 'Google sign-in failed.';
  const map: Record<string, string> = {
    popup_closed: 'Google sign-in popup was closed before finishing.',
    access_denied:
      'Access was denied by Google. If this is a work/school (Workspace) account, your organisation may not allow this app — try a personal Gmail account.',
    consent_required: 'Google needs consent for the read-only Gmail scope. Tap Connect again and allow it.',
    interaction_required: 'Google needs you to interact again. Tap Connect and finish the sign-in.',
    immediate_failed: 'Google could not sign in silently. Tap Connect and finish the sign-in.',
  };
  return map[code] || `Google sign-in failed (${code}). ${fallback || ''}`.trim();
}

async function gmailFetch(accessToken: string, path: string, init?: RequestInit): Promise<any> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, ...(init?.headers || {}) },
  });
  if (!res.ok) {
    let detail = '';
    try {
      const body = await res.json();
      detail = body?.error?.message || body?.error?.status || '';
    } catch {
      /* non-JSON error body */
    }
    if (res.status === 401) {
      throw new Error('This Gmail connection has expired. Tap Reconnect for this account.');
    }
    throw new Error(`Gmail request failed (${res.status})${detail ? `: ${detail}` : '.'}`);
  }
  return res.json();
}

/** The real email address Google signed in with (binds fetched items truthfully). */
export async function fetchProfile(accessToken: string): Promise<{ emailAddress: string }> {
  const profile = await gmailFetch(accessToken, '/users/me/profile');
  const email = typeof profile?.emailAddress === 'string' ? profile.emailAddress.trim().toLowerCase() : '';
  if (!email) throw new Error('Gmail did not return an email address for this account.');
  return { emailAddress: email };
}

type Classification = { kind: MessageKind; priority: number; reason: string; icon: string };

const DEADLINE_WORDS = /\b(deadline|due date|due by|expires?|expiring|last date|submit by|closing date|payment due|renew by|book by|rsvp)\b/i;
const URGENT_WORDS = /\b(urgent|asap|immediately|immediate action|important notice|action required|verify now|expires today)\b/i;
const WAITING_WORDS = /\b(reminder|follow[- ]?up|pending|waiting|still waiting|gentle reminder)\b/i;

/**
 * Transparent local heuristics mirroring the Wabi widget's kinds
 * (reply / waiting / deadline / info) and priority buckets (1 = Urgent,
 * anything else = Important). No AI, no server: Gmail labels plus a few
 * plain subject/snippet words decide the card. Rules are documented in the
 * README so behaviour is predictable.
 */
export function classifyMessage(input: {
  subject: string;
  snippet: string;
  labels: string[];
  ageHours: number;
  hasUnsubscribe: boolean;
}): Classification {
  const { labels } = input;
  const text = `${input.subject} ${input.snippet}`;
  const unread = labels.includes('UNREAD');
  const important = labels.includes('IMPORTANT') || labels.includes('STARRED');
  const promotional =
    labels.includes('CATEGORY_PROMOTIONS') || labels.includes('CATEGORY_SOCIAL') || labels.includes('CATEGORY_UPDATES');
  const deadlineish = DEADLINE_WORDS.test(text);
  const urgentish = URGENT_WORDS.test(text);

  let kind: MessageKind;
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
  const bits: string[] = [];
  if (unread) bits.push('Unread');
  if (important) bits.push('Important');
  if (kind === 'deadline') bits.push('Has a date/deadline');
  else if (kind === 'waiting') bits.push('Follow-up');
  else if (kind === 'reply') bits.push('Needs a reply');
  else if (promotional) bits.push('Update / promotion');
  const reason = bits.join(' · ') || 'Recent inbox mail';
  return { kind, priority: isUrgent ? 1 : 5, reason, icon };
}

function headerValue(headers: Array<{ name?: string; value?: string }>, name: string): string {
  const found = headers.find((h) => (h.name || '').toLowerCase() === name.toLowerCase());
  return (found?.value || '').trim();
}

function decodeBase64Url(data: string): string {
  const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  try {
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

function htmlToText(html: string): string {
  return html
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

function extractBody(payload: any): string {
  if (!payload) return '';
  const mime = String(payload.mimeType || '');
  const data = typeof payload.body?.data === 'string' ? payload.body.data : '';
  if (mime === 'text/plain' && data) return decodeBase64Url(data).trim();
  const parts: any[] = Array.isArray(payload.parts) ? payload.parts : [];
  for (const part of parts) {
    const text = extractBody(part);
    if (text) return text;
  }
  if (mime === 'text/html' && data) return htmlToText(decodeBase64Url(data));
  // Last resort: first HTML part anywhere in the tree.
  for (const part of parts) {
    if (String(part?.mimeType || '') === 'text/html' && typeof part.body?.data === 'string') {
      return htmlToText(decodeBase64Url(part.body.data));
    }
  }
  return '';
}

function gmailWebUrl(email: string, id: string): string {
  const account = email ? `u/${encodeURIComponent(email)}/` : '';
  return `https://mail.google.com/mail/${account}#inbox/${encodeURIComponent(id)}`;
}

/**
 * Fetches recent inbox mail for one connected account and maps it to digest
 * cards. Sorted newest first here; App sorting groups Urgent before
 * Important. Promotions/social category mail is skipped unless starred, so
 * the digest stays about mail that needs attention.
 */
export async function fetchAccountMessages(
  accessToken: string,
  account: { id: string; email: string },
  maxResults = 50,
): Promise<Message[]> {
  const query = encodeURIComponent('in:inbox newer_than:14d');
  const list = await gmailFetch(accessToken, `/users/me/messages?maxResults=${maxResults}&q=${query}`);
  const refs: Array<{ id: string }> = Array.isArray(list?.messages) ? list.messages : [];
  const out: Message[] = [];

  // Small concurrency window so a 50-mail fetch stays snappy without hammering.
  const windowSize = 8;
  for (let start = 0; start < refs.length; start += windowSize) {
    const chunk = refs.slice(start, start + windowSize);
    const fetched = await Promise.all(
      chunk.map(async (ref) => {
        try {
          return await gmailFetch(accessToken, `/users/me/messages/${encodeURIComponent(ref.id)}?format=full`);
        } catch {
          return null; // one bad message must not sink the whole sync
        }
      }),
    );
    for (const raw of fetched) {
      if (!raw?.id) continue;
      const labels: string[] = Array.isArray(raw.labelIds) ? raw.labelIds : [];
      const isPromo = labels.includes('CATEGORY_PROMOTIONS') || labels.includes('CATEGORY_SOCIAL');
      if (isPromo && !labels.includes('STARRED')) continue;
      const headers: Array<{ name?: string; value?: string }> = Array.isArray(raw.payload?.headers) ? raw.payload.headers : [];
      const sender = headerValue(headers, 'From') || 'Unknown sender';
      const subject = headerValue(headers, 'Subject') || '(No subject)';
      const to = headerValue(headers, 'To');
      const dateHeader = headerValue(headers, 'Date');
      const parsedDate = dateHeader ? new Date(dateHeader) : null;
      const internal = Number(raw.internalDate || 0);
      const when = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : internal ? new Date(internal) : new Date();
      const iso = when.toISOString();
      const snippet = String(raw.snippet || '').trim();
      const body = extractBody(raw.payload).slice(0, 12_000);
      const listUnsub = headerValue(headers, 'List-Unsubscribe');
      const classification = classifyMessage({
        subject,
        snippet,
        labels,
        ageHours: Math.max(0, (Date.now() - when.getTime()) / 3_600_000),
        hasUnsubscribe: !!listUnsub,
      });
      const summary = body ? body.slice(0, 600) : snippet.slice(0, 600);
      const msg = normalizeMessage(
        {
          id: `gmail-${raw.id}`,
          kind: classification.kind,
          icon: classification.icon,
          sender,
          subject,
          summary,
          body: body || snippet,
          reason: classification.reason,
          sourceURL: gmailWebUrl(account.email, String(raw.id)),
          to,
          sentAt: iso,
          receivedAt: iso,
          priority: classification.priority,
          sourceAccountId: account.id,
        },
        account.id,
      );
      if (msg) out.push(msg);
    }
  }
  out.sort((a, b) => (a.sentAt || a.receivedAt).localeCompare(b.sentAt || b.receivedAt));
  return out;
}
