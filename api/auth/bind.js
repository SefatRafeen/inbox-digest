import {
  bindSetCookie, isConfigured, readJsonBody, sendJson, setupErrorBody,
} from '../_lib/config.js';

// Bind the Gmail connection flow to the signed-in Appwrite user.
//
// The browser calls this right after Appwrite `account.get()` succeeds,
// with that user's id + email. The server answers with a short-lived
// signed cookie; the Google OAuth callback reads it and stores the
// encrypted refresh token bound to this Appwrite user
// (gmail_tokens.appwrite_user_id / appwrite_email), and the session
// cookie carries the same binding. The Gmail address itself is never
// trusted from here — it is proven by Google's profile in the callback.
//
// Note: without an Appwrite API key the server cannot independently
// verify the Appwrite session, so identity comes from the browser's
// Appwrite session (account.get()) sealed into the signed cookie —
// tampering with the id/email needs this server's signing secret.
export default async function handler(req, res) {
  if (req.method && req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }
  if (!isConfigured()) return sendJson(res, 503, setupErrorBody());

  let body = {};
  try { body = await readJsonBody(req); } catch { body = {}; }
  const userId = String((body && body.userId) || '').trim();
  const email = String((body && body.email) || '').trim().toLowerCase();
  if (!userId || userId.length > 128 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return sendJson(res, 400, { error: 'Invalid signed-in user.' });
  }
  return sendJson(res, 200, { ok: true, appwriteEmail: email }, { 'Set-Cookie': bindSetCookie(req, userId, email) });
}
