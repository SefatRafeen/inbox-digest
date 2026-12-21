import {
  getUserState, isConfigured, putUserState, readBind, readJsonBody,
  readSession, sendJson, setupErrorBody,
} from './_lib/config.js';

// Per-user digest state (dismissed / pinned / snoozed / reminders /
// muted senders / manual deadlines), keyed by Appwrite user id in Turso
// (user_digest_state). The caller must prove the Appwrite user either via
// the Gmail session cookie (after connecting) or the signed bind cookie
// (right after Appwrite sign-in, before Gmail is connected).
function awIdOf(req) {
  const session = readSession(req);
  if (session && session.awId) return session.awId;
  const bind = readBind(req);
  return bind ? bind.userId : '';
}

export default async function handler(req, res) {
  if (req.method && req.method !== 'GET' && req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }
  if (!isConfigured()) return sendJson(res, 503, setupErrorBody());
  const awId = awIdOf(req);
  if (!awId) return sendJson(res, 401, { error: 'Sign in with Google first.', state: null });

  try {
    if (req.method === 'GET') {
      const raw = await getUserState(awId);
      let state = null;
      if (raw) {
        try { state = JSON.parse(raw); } catch { state = null; }
      }
      return sendJson(res, 200, { ok: true, state });
    }
    let body = {};
    try { body = await readJsonBody(req); } catch { body = {}; }
    const state = body && typeof body.state === 'object' && body.state !== null ? body.state : null;
    if (!state) return sendJson(res, 400, { error: 'Missing state.' });
    const json = JSON.stringify(state);
    if (json.length > 262144) return sendJson(res, 413, { error: 'State is too large.' });
    await putUserState(awId, json);
    return sendJson(res, 200, { ok: true });
  } catch {
    return sendJson(res, 502, { error: 'State could not be read or saved. Try again.' });
  }
}
