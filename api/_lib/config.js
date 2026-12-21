// Server-only helpers for the Inbox Digest backend (Vercel Functions).
// All secrets come from environment variables that only exist on the server.
// Nothing in this file may ever be imported by the frontend bundle.

import crypto from 'node:crypto';

export const APP_ORIGIN = 'https://inbox-digest-wheat.vercel.app';
export const REDIRECT_URI = 'https://inbox-digest-wheat.vercel.app/api/auth/callback';
export const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

export const REQUIRED_ENV = [
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'TOKEN_ENCRYPTION_KEY',
  'TURSO_DATABASE_URL',
  'TURSO_AUTH_TOKEN',
];
// SESSION_SECRET is recommended; if unset we derive a session key from
// TOKEN_ENCRYPTION_KEY, so it is not required for `configured`.

export function getEnv(name) {
  const v = process.env[name];
  return typeof v === 'string' ? v.trim() : '';
}

export function missingEnv() {
  return REQUIRED_ENV.filter((name) => !getEnv(name));
}

export function isConfigured() {
  return missingEnv().length === 0;
}

export function setupErrorBody() {
  return {
    error: 'Backend is not configured yet. Add the server environment variables in Vercel (see README).',
    configured: false,
    missing: missingEnv(),
  };
}

// ---------------------------------------------------------------- cookies

export function parseCookies(req) {
  const header = (req.headers && req.headers.cookie) || '';
  const out = {};
  for (const part of String(header).split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      const k = part.slice(0, i).trim();
      let v = part.slice(i + 1).trim();
      try { v = decodeURIComponent(v); } catch { /* keep raw */ }
      if (k) out[k] = v;
    }
  }
  return out;
}

export function isSecureRequest(req) {
  const host = String((req.headers && req.headers.host) || '');
  if (host.includes('localhost') || host.includes('127.0.0.1')) return false;
  return true;
}

export function serializeCookie(name, value, req, options = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${options.path || '/'}`);
  parts.push(`Max-Age=${options.maxAge != null ? options.maxAge : 3600}`);
  parts.push('HttpOnly');
  parts.push(`SameSite=${options.sameSite || 'Lax'}`);
  if (options.secure != null ? options.secure : isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

export function clearCookie(name, req, path = '/') {
  return serializeCookie(name, '', req, { path, maxAge: 0 });
}

// ------------------------------------------------------------- responses

export function sendJson(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(payload);
}

export function redirect(res, location, extraHeaders = {}) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...extraHeaders });
  res.end('');
}

export function requestUrl(req) {
  const host = (req.headers && req.headers.host) || 'inbox-digest-wheat.vercel.app';
  const proto = isSecureRequest(req) ? 'https' : 'http';
  return new URL(req.url || '/', `${proto}://${host}`);
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim()) {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) return {};
  try { return JSON.parse(text); } catch { return {}; }
}

// ------------------------------------------------- encryption (AES-256-GCM)

function encryptionKey() {
  const raw = getEnv('TOKEN_ENCRYPTION_KEY');
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, 'hex');
  try {
    const b = Buffer.from(raw, 'base64');
    if (b.length === 32) return b;
  } catch { /* fall through */ }
  try {
    const b = Buffer.from(raw, 'base64url');
    if (b.length === 32) return b;
  } catch { /* fall through */ }
  return crypto.createHash('sha256').update(raw).digest();
}

export function encryptToken(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: data.toString('base64'),
  });
}

export function decryptToken(stored) {
  const { iv, tag, data } = JSON.parse(String(stored));
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}

// ---------------------------------------------------------------- session

const SESSION_COOKIE = 'id_session';
const STATE_COOKIE = 'id_oauth_state';
const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

export function sessionCookieName() { return SESSION_COOKIE; }
export function stateCookieName() { return STATE_COOKIE; }

function sessionSecret() {
  const direct = getEnv('SESSION_SECRET');
  if (direct) return crypto.createHash('sha256').update(direct).digest();
  return crypto.createHash('sha256').update(`inbox-digest-session-v1:${getEnv('TOKEN_ENCRYPTION_KEY')}`).digest();
}

function signPayload(payloadB64) {
  return crypto.createHmac('sha256', sessionSecret()).update(payloadB64).digest('base64url');
}

export function makeSessionValue(emails, aw) {
  const payload = { emails: [...new Set(emails.map((e) => String(e).toLowerCase()))], exp: Date.now() + SESSION_MAX_AGE * 1000 };
  if (aw && aw.userId) {
    payload.awId = String(aw.userId);
    payload.awEmail = String(aw.email || '').toLowerCase();
  }
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${payloadB64}.${signPayload(payloadB64)}`;
}

export function readSession(req) {
  try {
    const raw = parseCookies(req)[SESSION_COOKIE];
    if (!raw) return null;
    const dot = raw.lastIndexOf('.');
    if (dot <= 0) return null;
    const payloadB64 = raw.slice(0, dot);
    const sig = raw.slice(dot + 1);
    const expected = signPayload(payloadB64);
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!payload || typeof payload.exp !== 'number' || payload.exp <= Date.now()) return null;
    const emails = Array.isArray(payload.emails) ? payload.emails.filter((e) => typeof e === 'string') : [];
    return { emails, exp: payload.exp, awId: typeof payload.awId === 'string' ? payload.awId : '', awEmail: typeof payload.awEmail === 'string' ? payload.awEmail : '' };
  } catch {
    return null;
  }
}

export function sessionSetCookie(req, emails, aw) {
  return serializeCookie(SESSION_COOKIE, makeSessionValue(emails, aw), req, { path: '/', maxAge: SESSION_MAX_AGE });
}

export function sessionClearCookie(req) {
  return clearCookie(SESSION_COOKIE, req, '/');
}

export function stateSetCookie(req, state) {
  return serializeCookie(STATE_COOKIE, state, req, { path: '/api/auth', maxAge: 1800, sameSite: 'Lax' });
}

export function stateClearCookie(req) {
  return clearCookie(STATE_COOKIE, req, '/api/auth');
}

export function readStateCookie(req) {
  return parseCookies(req)[STATE_COOKIE] || '';
}

const BIND_COOKIE = 'id_aw_bind';
const BIND_MAX_AGE = 1800; // 30 minutes: safely longer than a slow Google consent

export function makeBindValue(userId, email) {
  const payload = {
    userId: String(userId),
    email: String(email || '').toLowerCase(),
    exp: Date.now() + BIND_MAX_AGE * 1000,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${payloadB64}.${signPayload(payloadB64)}`;
}

export function readBind(req) {
  try {
    const raw = parseCookies(req)[BIND_COOKIE];
    if (!raw) return null;
    const dot = raw.lastIndexOf('.');
    if (dot <= 0) return null;
    const payloadB64 = raw.slice(0, dot);
    const sig = raw.slice(dot + 1);
    const expected = signPayload(payloadB64);
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!payload || typeof payload.exp !== 'number' || payload.exp <= Date.now()) return null;
    if (typeof payload.userId !== 'string' || !payload.userId) return null;
    return { userId: payload.userId, email: typeof payload.email === 'string' ? payload.email : '' };
  } catch {
    return null;
  }
}

export function bindSetCookie(req, userId, email) {
  return serializeCookie(BIND_COOKIE, makeBindValue(userId, email), req, { path: '/api/auth', maxAge: BIND_MAX_AGE });
}

export function bindClearCookie(req) {
  return clearCookie(BIND_COOKIE, req, '/api/auth');
}

// ------------------------------------------------------------------- Turso

function tursoEndpoint() {
  const raw = getEnv('TURSO_DATABASE_URL');
  const withProto = raw.startsWith('libsql://') ? `https://${raw.slice('libsql://'.length)}` : raw;
  const u = new URL(withProto);
  if (!u.pathname.endsWith('/v2/pipeline')) u.pathname = '/v2/pipeline';
  u.search = '';
  return u.toString();
}

async function tursoPipeline(requests) {
  const res = await fetch(tursoEndpoint(), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${getEnv('TURSO_AUTH_TOKEN')}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ requests }),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  if (!res.ok) {
    const detail = json && typeof json.error === 'string' ? json.error : '';
    const err = new Error(`Token store request failed (${res.status})${detail ? `: ${detail}` : ''}.`);
    err.httpStatus = res.status;
    throw err;
  }
  const results = Array.isArray(json?.results) ? json.results : [];
  for (const r of results) {
    if (r.type === 'error') {
      const code = r.error && typeof r.error.code === 'string' ? r.error.code : '';
      const message = r.error && typeof r.error.message === 'string' ? r.error.message : '';
      const err = new Error(`Token store request failed${code ? ` (${code})` : ''}${message ? `: ${message}` : ''}.`);
      err.storeCode = code;
      throw err;
    }
  }
  return results;
}

function stmt(sql, args = []) {
  return {
    type: 'execute',
    stmt: {
      sql,
      args: args.map((v) => (v == null ? { type: 'null' } : { type: 'text', value: String(v) })),
    },
  };
}

// Map any Turso failure to a short, non-secret stage code for the UI.
export function storageErrorCode(err) {
  const code = String((err && err.storeCode) || '');
  const msg = String((err && err.message) || '');
  const hay = `${code} ${msg}`.toLowerCase();
  if (code === 'SQLITE_READONLY' || hay.includes('readonly') || hay.includes('read-only') || hay.includes('read only')) {
    return 'storage_readonly';
  }
  const status = err && typeof err.httpStatus === 'number' ? err.httpStatus : 0;
  if (status === 401 || hay.includes('401') || hay.includes('unauthor') || hay.includes('authenticate')) return 'storage_auth';
  if (status === 403 || hay.includes('403') || hay.includes('forbidden')) return 'storage_forbidden';
  if (status === 404 || hay.includes('404') || hay.includes('not found')) return 'storage_not_found';
  if (status === 400 || hay.includes('400') || hay.includes('malformed')) return 'storage_bad_request';
  return 'storage_failed';
}

// Cheap storage health check for /api/auth/status: table DDL proves the
// token can write (a read-only token fails CREATE with SQLITE_READONLY),
// and a parameterized SELECT proves auth/DB pairing + arg encoding.
export async function probeTokenStorage() {
  try {
    await ensureTokenTable();
    await tursoPipeline([stmt('SELECT ?', ['1']), { type: 'close' }]);
    return { ok: true, code: '' };
  } catch (err) {
    return { ok: false, code: storageErrorCode(err) };
  }
}

let tableReady = false;

export async function ensureTokenTable() {
  if (tableReady) return;
  await tursoPipeline([
    stmt('CREATE TABLE IF NOT EXISTS gmail_tokens(email TEXT PRIMARY KEY, token_enc TEXT, updated_at TEXT)'),
    { type: 'close' },
  ]);
  // Bind each stored Gmail token to the Appwrite user who connected it.
  // Older databases were created without these columns; add them once.
  for (const sql of [
    'ALTER TABLE gmail_tokens ADD COLUMN appwrite_user_id TEXT',
    'ALTER TABLE gmail_tokens ADD COLUMN appwrite_email TEXT',
  ]) {
    try {
      await tursoPipeline([stmt(sql), { type: 'close' }]);
    } catch { /* column already exists */ }
  }
  tableReady = true;
}

export async function upsertToken(email, tokenEnc, aw) {
  await ensureTokenTable();
  const now = new Date().toISOString();
  const awId = aw && aw.userId ? String(aw.userId) : '';
  const awEmail = aw && aw.email ? String(aw.email).toLowerCase() : '';
  await tursoPipeline([
    stmt(
      'INSERT INTO gmail_tokens(email, token_enc, updated_at, appwrite_user_id, appwrite_email) VALUES(?, ?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET token_enc=excluded.token_enc, updated_at=excluded.updated_at, appwrite_user_id=excluded.appwrite_user_id, appwrite_email=excluded.appwrite_email',
      [email, tokenEnc, now, awId, awEmail],
    ),
    { type: 'close' },
  ]);
}

export async function getStoredToken(email) {
  await ensureTokenTable();
  const results = await tursoPipeline([
    stmt('SELECT token_enc FROM gmail_tokens WHERE email = ?', [email]),
    { type: 'close' },
  ]);
  const rows = results[0]?.response?.result?.rows || [];
  const v = rows[0]?.[0]?.value;
  return typeof v === 'string' && v ? v : null;
}

export async function deleteStoredToken(email) {
  await ensureTokenTable();
  await tursoPipeline([
    stmt('DELETE FROM gmail_tokens WHERE email = ?', [email]),
    { type: 'close' },
  ]);
}

// ------------------------------------------------- per-user digest state

let stateTableReady = false;

export async function ensureStateTable() {
  if (stateTableReady) return;
  await tursoPipeline([
    stmt('CREATE TABLE IF NOT EXISTS user_digest_state(appwrite_user_id TEXT PRIMARY KEY, state_json TEXT, updated_at TEXT)'),
    { type: 'close' },
  ]);
  stateTableReady = true;
}

export async function getUserState(awId) {
  await ensureStateTable();
  const results = await tursoPipeline([
    stmt('SELECT state_json FROM user_digest_state WHERE appwrite_user_id = ?', [awId]),
    { type: 'close' },
  ]);
  const rows = results[0]?.response?.result?.rows || [];
  const v = rows[0]?.[0]?.value;
  return typeof v === 'string' && v ? v : null;
}

export async function putUserState(awId, json) {
  await ensureStateTable();
  const now = new Date().toISOString();
  await tursoPipeline([
    stmt(
      'INSERT INTO user_digest_state(appwrite_user_id, state_json, updated_at) VALUES(?, ?, ?) ON CONFLICT(appwrite_user_id) DO UPDATE SET state_json=excluded.state_json, updated_at=excluded.updated_at',
      [awId, json, now],
    ),
    { type: 'close' },
  ]);
}
