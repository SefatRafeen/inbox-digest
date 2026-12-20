import { isConfigured, missingEnv, readSession, sendJson } from '../_lib/config.js';

export default function handler(req, res) {
  if (req.method && req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }
  const configured = isConfigured();
  let connectedAccounts = [];
  if (configured) {
    const session = readSession(req);
    connectedAccounts = session ? session.emails : [];
  }
  return sendJson(res, 200, { configured, missing: configured ? [] : missingEnv(), connectedAccounts });
}
