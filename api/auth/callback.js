import {
  REDIRECT_URI, bindClearCookie, encryptToken, getEnv, isConfigured, readBind, readSession, readStateCookie, storageErrorCode,
  redirect, requestUrl, sessionSetCookie, stateClearCookie, upsertToken,
} from '../_lib/config.js';

async function postToken(params) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  });
  let json = null;
  try { json = await res.json(); } catch { /* ignore */ }
  if (!res.ok || !json || !json.access_token) {
    const detail = (json && (json.error_description || json.error)) || `HTTP ${res.status}`;
    const err = new Error(`Google token exchange failed: ${detail}`);
    const gErr = json && typeof json.error === 'string' ? json.error.toLowerCase() : '';
    err.googleError = /^[a-z0-9_]+$/.test(gErr) ? gErr : `http_${res.status}`;
    err.httpStatus = res.status;
    throw err;
  }
  return json;
}

async function fetchEmail(accessToken) {
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const err = new Error('Could not read the signed-in Gmail profile.');
    err.httpStatus = res.status;
    throw err;
  }
  const json = await res.json();
  const email = typeof json.emailAddress === 'string' ? json.emailAddress.trim().toLowerCase() : '';
  if (!email) {
    const err = new Error('Gmail did not return an email address.');
    err.profileCode = 'profile_no_email';
    throw err;
  }
  return email;
}

export default async function handler(req, res) {
  const fail = (code) => redirect(res, `/?gmailError=${encodeURIComponent(code)}`);
  if (!isConfigured()) return fail('backend_not_configured');

  const url = requestUrl(req);
  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  const oauthError = url.searchParams.get('error') || '';
  if (oauthError) return fail('google_error');
  if (!code || !state) return fail('missing_code');

  const expectedState = readStateCookie(req);
  let stateOk = false;
  try {
    const a = Buffer.from(state);
    const b = Buffer.from(expectedState || '');
    stateOk = a.length > 0 && a.length === b.length && a.equals(b);
  } catch { stateOk = false; }
  if (!stateOk) return fail('invalid_state');

  let tokens;
  try {
    tokens = await postToken({
      code,
      client_id: getEnv('GOOGLE_CLIENT_ID'),
      client_secret: getEnv('GOOGLE_CLIENT_SECRET'),
      redirect_uri: REDIRECT_URI,
      grant_type: 'authorization_code',
    });
  } catch (err) {
    return fail(`token_exchange_${(err && err.googleError) || 'network'}`);
  }
  if (!tokens.refresh_token) return fail('missing_refresh_token');

  let email;
  try {
    email = await fetchEmail(tokens.access_token);
  } catch (err) {
    return fail((err && err.profileCode) || `profile_http_${(err && err.httpStatus) || 'failed'}`);
  }

  try {
    const tokenEnc = encryptToken(tokens.refresh_token);
    // The signed bind cookie (set right after Appwrite sign-in) says which
    // Appwrite user this Gmail connection belongs to; the Gmail address
    // itself was just proven by Google's profile response above.
    const bind = readBind(req);
    await upsertToken(email, tokenEnc, bind);

    const existing = readSession(req);
    const emails = [...new Set([...(existing ? existing.emails : []), email])];
    const aw = bind || (existing && existing.awId ? { userId: existing.awId, email: existing.awEmail } : null);
    res.writeHead(302, {
      Location: '/?connected=1',
      'Cache-Control': 'no-store',
      'Set-Cookie': [stateClearCookie(req), bindClearCookie(req), sessionSetCookie(req, emails, aw)],
    });
    return res.end('');
  } catch (err) {
    return fail(storageErrorCode(err));
  }
}
