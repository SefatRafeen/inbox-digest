import crypto from 'node:crypto';
import {
  GMAIL_READONLY_SCOPE, REDIRECT_URI, getEnv, isConfigured, sendJson,
  setupErrorBody, stateSetCookie, requestUrl,
} from '../_lib/config.js';

export default function handler(req, res) {
  if (req.method && req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }
  if (!isConfigured()) {
    return sendJson(res, 503, setupErrorBody());
  }
  const url = requestUrl(req);
  const state = crypto.randomBytes(32).toString('base64url');
  const params = new URLSearchParams({
    client_id: getEnv('GOOGLE_CLIENT_ID'),
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: `${GMAIL_READONLY_SCOPE} openid email profile`,
    access_type: 'offline',
    prompt: 'consent',
    state,
  });
  // Optional label hint only — identity is always proven by the callback.
  const hint = (url.searchParams.get('account') || '').trim();
  if (hint.includes('@')) params.set('login_hint', hint);

  const location = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  res.writeHead(302, {
    Location: location,
    'Cache-Control': 'no-store',
    'Set-Cookie': stateSetCookie(req, state),
  });
  return res.end('');
}
