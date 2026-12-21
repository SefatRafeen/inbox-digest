import {
  deleteStoredToken, isConfigured, readJsonBody, readSession, sendJson,
  sessionClearCookie, sessionSetCookie, setupErrorBody,
} from '../_lib/config.js';

export default async function handler(req, res) {
  if (req.method && req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }
  if (!isConfigured()) return sendJson(res, 503, setupErrorBody());
  const session = readSession(req);
  if (!session) return sendJson(res, 401, { error: 'Not connected. Sign in with Gmail first.', connectedAccounts: [] });

  let body = {};
  try { body = await readJsonBody(req); } catch { body = {}; }
  const email = String((body && body.email) || '').trim().toLowerCase();
  if (!email || !session.emails.includes(email)) {
    return sendJson(res, 403, { error: 'That account is not connected in this session.', connectedAccounts: session.emails });
  }
  try {
    await deleteStoredToken(email);
  } catch {
    return sendJson(res, 502, { error: 'Could not remove the stored token. Try again.', connectedAccounts: session.emails });
  }
  const remaining = session.emails.filter((e) => e !== email);
  const setCookie = remaining.length ? sessionSetCookie(req, remaining, { userId: session.awId, email: session.awEmail }) : sessionClearCookie(req);
  return sendJson(res, 200, { ok: true, connectedAccounts: remaining }, { 'Set-Cookie': setCookie });
}
