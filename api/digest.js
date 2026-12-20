import {
  decryptToken, getEnv, getStoredToken, isConfigured, readSession,
  requestUrl, sendJson, setupErrorBody,
} from './_lib/config.js';
import { fetchAccountDigest } from './_lib/gmail.js';

async function refreshAccessToken(refreshToken) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: getEnv('GOOGLE_CLIENT_ID'),
      client_secret: getEnv('GOOGLE_CLIENT_SECRET'),
    }).toString(),
  });
  let json = null;
  try { json = await res.json(); } catch { /* ignore */ }
  if (!res.ok || !json || !json.access_token) {
    const code = (json && json.error) || '';
    if (code === 'invalid_grant') {
      throw new Error('This Gmail connection expired or was revoked. Tap Reconnect for this account.');
    }
    throw new Error('Could not refresh this Gmail connection. Tap Reconnect for this account.');
  }
  return json.access_token;
}

async function digestForAccount(email) {
  const stored = await getStoredToken(email);
  if (!stored) throw new Error('No stored connection for this account. Tap Connect for this account.');
  const refreshToken = decryptToken(stored);
  const accessToken = await refreshAccessToken(refreshToken);
  return fetchAccountDigest(accessToken, email, 50);
}

export default async function handler(req, res) {
  if (req.method && req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }
  if (!isConfigured()) return sendJson(res, 503, setupErrorBody());
  const session = readSession(req);
  if (!session || !session.emails.length) {
    return sendJson(res, 401, {
      error: 'Not connected. Sign in with Gmail first.',
      configured: true,
      connectedAccounts: [],
      items: [],
      errors: {},
    });
  }

  const url = requestUrl(req);
  const requestedRaw = url.searchParams.get('accounts') || '';
  const requested = requestedRaw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const targets = requested.length
    ? session.emails.filter((e) => requested.includes(e))
    : [...session.emails];

  const items = [];
  const errors = {};
  const settled = await Promise.allSettled(targets.map((email) => digestForAccount(email)));
  settled.forEach((result, i) => {
    const email = targets[i];
    if (result.status === 'fulfilled') {
      items.push(...result.value);
    } else {
      errors[email] = result.reason instanceof Error ? result.reason.message : 'Refresh failed for this account.';
    }
  });

  return sendJson(res, 200, {
    configured: true,
    connectedAccounts: session.emails,
    items,
    errors,
  });
}
