// Backend Gmail connection for the standalone web version.
//
// The Wabi widget reads mail through Wabi's server-side Gmail connector.
// This web version does the same kind of thing with its own tiny backend:
// Vercel Functions in /api run the Google OAuth *code* flow. The browser
// only ever navigates to /api/auth/google (Google's hosted sign-in page),
// and afterwards calls /api/auth/status and /api/digest with a httpOnly
// session cookie. No access token, refresh token, client secret, or
// Turso credential ever reaches this bundle — those live on the server.
//
// Mail classification (Urgent/Important, reply/waiting/deadline/info)
// happens server-side in api/_lib/gmail.js and returns the same item
// shape the UI consumes, plus `accountEmail` to bind rows truthfully.

export type BackendStatus = {
  configured: boolean;
  missing?: string[];
  connectedAccounts: string[];
  appwriteEmail?: string;
  storageOk?: boolean;
  storageError?: string;
};

export type RawDigestItem = {
  id: string;
  accountEmail: string;
  kind: 'reply' | 'waiting' | 'deadline' | 'info';
  icon?: string;
  sender: string;
  subject: string;
  snippet?: string;
  summary: string;
  body: string;
  reason: string;
  sourceURL: string;
  to?: string;
  date: string;
  sentAt: string;
  receivedAt: string;
  priority: number;
  dueAt?: string;
  unread?: boolean;
  attachments?: { filename: string; mimeType?: string; size?: number }[];
  labels?: string[];
};

export type BackendDigest = {
  configured: boolean;
  connectedAccounts: string[];
  items: RawDigestItem[];
  errors: Record<string, string>;
};

async function readJson(res: Response): Promise<any> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchBackendStatus(): Promise<BackendStatus> {
  const res = await fetch('/api/auth/status', { credentials: 'same-origin' });
  const json = await readJson(res);
  if (!json || typeof json.configured !== 'boolean') {
    // Local `vite dev` has no /api functions: treat as not configured.
    return { configured: false, missing: [], connectedAccounts: [] };
  }
  return {
    configured: json.configured === true,
    missing: Array.isArray(json.missing) ? json.missing.filter((m: unknown) => typeof m === 'string') : [],
    connectedAccounts: Array.isArray(json.connectedAccounts)
      ? json.connectedAccounts.filter((e: unknown) => typeof e === 'string')
      : [],
    appwriteEmail: typeof json.appwriteEmail === 'string' ? json.appwriteEmail : '',
    storageOk: json.storageOk === true,
    storageError:
      typeof json.storageError === 'string' && /^[a-z0-9_]+$/.test(json.storageError) ? json.storageError : '',
  };
}

export async function fetchBackendDigest(): Promise<BackendDigest> {
  const res = await fetch('/api/digest', { credentials: 'same-origin' });
  const json = await readJson(res);
  if (!res.ok) {
    const msg =
      (json && typeof json.error === 'string' && json.error) ||
      (res.status === 401
        ? 'Gmail is not connected for this sign-in yet.'
        : 'The mail service is not set up yet.');
    throw new Error(msg);
  }
  return {
    configured: json?.configured === true,
    connectedAccounts: Array.isArray(json?.connectedAccounts) ? json.connectedAccounts : [],
    items: Array.isArray(json?.items) ? json.items : [],
    errors: json?.errors && typeof json.errors === 'object' ? json.errors : {},
  };
}

export async function disconnectBackendAccount(email: string): Promise<string[]> {
  try {
    const res = await fetch('/api/auth/disconnect', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const json = await readJson(res);
    if (res.ok && Array.isArray(json?.connectedAccounts)) return json.connectedAccounts;
  } catch {
    /* best-effort: the local row removal still happens */
  }
  return [];
}

/** Full-page navigation to Google sign-in via the backend. */
export function connectUrlFor(emailHint?: string): string {
  const hint = (emailHint || '').trim();
  return hint.includes('@') ? `/api/auth/google?account=${encodeURIComponent(hint)}` : '/api/auth/google';
}

export function startBackendConnect(emailHint?: string) {
  window.location.href = connectUrlFor(emailHint);
}

/** Bind the backend Gmail connection to the signed-in Appwrite user. */
export async function bindAppwriteUser(userId: string, email: string) {
  try {
    const res = await fetch('/api/auth/bind', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, email }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export type UserDigestStateBlob = {
  v: 1;
  dismissedIds: string[];
  pinnedIds: string[];
  snoozed: Record<string, string>;
  reminded: Record<string, string>;
  dueOverrides: Record<string, string>;
  mutedSenders: string[];
};

/** Per-user digest state kept server-side in Turso; keyed by Appwrite user id. */
export async function fetchUserState(): Promise<UserDigestStateBlob | null> {
  try {
    const res = await fetch('/api/state', { credentials: 'same-origin' });
    if (!res.ok) return null;
    const json = await readJson(res);
    const st = json?.state;
    if (!st || typeof st !== 'object') return null;
    return st as UserDigestStateBlob;
  } catch {
    return null;
  }
}

export async function saveUserState(state: UserDigestStateBlob) {
  try {
    await fetch('/api/state', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state }),
    });
  } catch {
    /* localStorage per-user copy still holds the state */
  }
}
