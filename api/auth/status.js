import { isConfigured, missingEnv, probeTokenStorage, readBind, readSession, sendJson } from '../_lib/config.js';

export default async function handler(req, res) {
  if (req.method && req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }
  const configured = isConfigured();
  let connectedAccounts = [];
  let appwriteEmail = '';
  let storageOk = false;
  let storageError = configured ? '' : 'not_configured';
  if (configured) {
    const storage = await probeTokenStorage();
    storageOk = storage.ok;
    storageError = storage.code;
    const session = readSession(req);
    connectedAccounts = session ? session.emails : [];
    appwriteEmail = (session && session.awEmail) || '';
    if (!appwriteEmail) {
      const bind = readBind(req);
      appwriteEmail = bind ? bind.email : '';
    }
  }
  return sendJson(res, 200, { configured, missing: configured ? [] : missingEnv(), connectedAccounts, appwriteEmail, storageOk, storageError });
}
