import { Account, Client, OAuthProvider } from 'appwrite';

// Appwrite identity layer (public values only — never put an OAuth client
// secret in frontend code; the Google Client ID/Secret live only in the
// Appwrite Console).
const endpoint =
  import.meta.env.VITE_APPWRITE_ENDPOINT ?? 'https://sgp.cloud.appwrite.io/v1';
const projectId =
  import.meta.env.VITE_APPWRITE_PROJECT_ID ?? '6b286af20028d3786e6d';

export const client = new Client()
  .setEndpoint(endpoint)
  .setProject(projectId);

// One startup health check so setup can be confirmed in the browser;
// fire-and-forget so a failed check never breaks the app.
client.ping().catch(() => undefined);

export const account = new Account(client);

export { OAuthProvider };

/**
 * Start Google sign-in via the Appwrite OAuth2 token flow.
 * createOAuth2Token navigates the browser to the provider; do not redirect
 * manually. On success Appwrite returns to /auth/success with tokenId and
 * secret query params, where the app creates the session.
 */
export async function signInWithGoogle() {
  const success = `${window.location.origin}/auth/success`;
  const failure = `${window.location.origin}/auth/failure`;
  await account.createOAuth2Token({
    provider: OAuthProvider.Google,
    success,
    failure,
  });
}

/** Create the session from the OAuth success redirect, then assign is caller-driven. */
export async function createSessionFromOAuthSuccess() {
  const url = new URL(window.location.href);
  const secret = url.searchParams.get('secret');
  const tokenId = url.searchParams.get('tokenId');
  if (!secret || !tokenId) {
    throw new Error('Missing OAuth credentials');
  }
  await account.createSession({ tokenId, secret });
}

/** Sign out the current Appwrite session. */
export async function signOut() {
  await account.deleteSession({ sessionId: 'current' });
}
