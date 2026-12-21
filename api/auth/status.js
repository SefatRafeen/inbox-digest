import { isConfigured, missingEnv, readBind, readSession, sendJson } from '../_lib/config.js';

export default function handler(req, res) {
  if (req.method && req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }
  const configured = isConfigured();
  let connectedAccounts = [];
  let appwriteEmail = '';
  if (configured) {
    const session = readSession(req);
    connectedAccounts = session ? session.emails : [];
    appwriteEmail = (session && session.awEmail) || '';
    if (!appwriteEmail) {
      const bind = readBind(req);
      appwriteEmail = bind ? bind.email : '';
    }
  }
  return sendJson(res, 200, { configured, missing: configured ? [] : missingEnv(), connectedAccounts, appwriteEmail });
}
