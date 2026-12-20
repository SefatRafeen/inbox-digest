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
  };
}

export async function fetchBackendDigest(): Promise<BackendDigest> {
  const res = await fetch('/api/digest', { credentials: 'same-origin' });
  const json = await readJson(res);
  if (!res.ok) {
    const msg =
      (json && typeof json.error === 'string' && json.error) ||
      (res.status === 401
        ? 'Not connected yet. Tap Connect Gmail to sign in.'
        : 'Backend is not configured yet. See Settings > Accounts for the one-time setup.');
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
