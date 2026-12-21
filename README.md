# Inbox Digest

A standalone web version of the Inbox Digest widget app: urgent and important
email grouped into action cards, with a gear Settings button, an Accounts
filter, and Friends'-Birthdays-style Themes (4 Effects + 14 Colours).

Live: https://inbox-digest-wheat.vercel.app

## How sign-in works here (and why it is not the Wabi connector)

Inside Wabi, the widget reads mail through **Wabi's server-side Gmail
connector**. A Vercel web page has no connector, so this app runs its own
tiny backend with **Vercel Serverless Functions** (`/api`) using the
standard Google OAuth **code flow**:

1. After Appwrite sign-in, the app binds the signed-in user server-side
   (`POST /api/auth/bind`, signed cookie) and checks `/api/auth/status`.
   If that Google account is not connected yet, the browser automatically
   continues to `/api/auth/google` (signed-in email as a login hint),
   which redirects to Google's hosted sign-in page. There is no Connect
   button in the app, and visitors just sign in with their own Gmail.
2. You sign in at Google and approve read-only Gmail access
   (`https://www.googleapis.com/auth/gmail.readonly` only).
3. Google returns a code to `/api/auth/callback`. The server function
   exchanges it for tokens using the **client secret that lives only in
   server environment variables**, then stores the refresh token
   **AES-256-GCM encrypted** in Turso.
4. The server stores the token bound to the Appwrite user (see
   `appwrite_user_id` / `appwrite_email` on `gmail_tokens`), sets an
   httpOnly, HMAC-signed session cookie, and sends you back to the
   digest, which auto-loads via `/api/digest` — newest first, Urgent /
   Important grouped, deadlines shown where detected.

Because the refresh token lives on the server, there is **no hourly
reconnect** like the earlier browser-popup version: you reconnect only if
Google expires or revokes the grant (see the Testing-mode note below).

The earlier Google Identity Services popup flow was removed as the primary
path: it needed every visitor to paste a Client ID and re-consent roughly
every hour, because a browser can only hold a short-lived access token in
memory. Here the Client ID/secret are the app owner's server configuration,
set once in Vercel.

> **Data-less repo.** This repository contains **no email data and no
> credentials** — no subjects, senders, summaries, bodies, message ids,
> tokens, client secrets, or database credentials. It starts empty until
> *you* sign in: no accounts are connected or seeded by default.

## Appwrite sign-in (identity layer)

In addition to the Gmail backend below, the app has an **Appwrite Auth**
"Sign in with Google" layer (project `6b286af20028d3786e6d`, endpoint
`https://sgp.cloud.appwrite.io/v1`, provider `google` /
`OAuthProvider.Google`), using the OAuth2 token flow only:
`Account.createOAuth2Token`, then `Account.createSession` after redirect.
This handles **identity login**. Reading Gmail still uses the existing
backend `gmail.readonly` flow described below, made seamless: once
`account.get()` succeeds the app calls `POST /api/auth/bind` with the
Appwrite user id/email; the server seals them into a signed short-lived
cookie, the Google callback stores the encrypted refresh token bound to
that Appwrite user (`gmail_tokens.appwrite_user_id` /
`appwrite_email`), and the session cookie carries the same binding.
The Gmail address itself is never trusted from the browser — it is
proven by Google's profile response in the callback. (Without an
Appwrite API key the server cannot independently verify the Appwrite
session; the signed cookie is the binding proof.)

Routes:

- `/auth` — signed-out screen with the **Sign in with Google** button.
  If `account.get()` succeeds, it redirects to `/dashboard`.
- `/auth/success` — reads `tokenId` + `secret` from the query string,
  awaits `account.createSession(...)`, then goes to `/dashboard`.
- `/auth/failure` — shows an error and a way back to `/auth`.
- `/dashboard` — signed-in mini dashboard (name from `account.get()`,
  Sign out via `deleteSession({ sessionId: "current" })`). Without a
  session it redirects to `/auth`.

Public frontend config lives in `src/lib/appwrite.ts` (optional env
names `VITE_APPWRITE_ENDPOINT` / `VITE_APPWRITE_PROJECT_ID`, see
`.env.example`). **Never put a Google Client Secret in frontend code.**

One-time Appwrite Console steps (app owner):

1. Open the project in the Appwrite Console.
2. **Auth → Social providers**: enable **Google** (provider id `google`).
   Enter the Google **Client ID** and **Client Secret** there only —
   in the Console, never in this repo or chat.
3. Add a **Web platform** for `https://inbox-digest-wheat.vercel.app`
   (plus `http://localhost:5173` for local dev). The success/failure
   URLs are built from `window.location.origin`, so they must match a
   registered platform hostname.

## One-time backend setup (app owner, about 10 minutes, free)

Until this is done, `/api/auth/status` reports `configured: false` and the
app shows a plain not-set-up message naming the missing settings.

### 1. Turso (encrypted token store)

1. Create a free database at [turso.tech](https://turso.tech).
2. Copy its URL: `turso db show <db-name>` → the `libsql://…` value.
3. Create a token: `turso db tokens create <db-name>`.
4. The backend creates the table itself on first use:
   `gmail_tokens(email TEXT PRIMARY KEY, token_enc TEXT, updated_at TEXT)`.

### 2. Google Cloud OAuth client

1. Create/select a project and [enable the Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com).
2. OAuth consent screen: **External**, app name **Inbox Digest**, scope
   `https://www.googleapis.com/auth/gmail.readonly`. While in Testing
   mode, add your own Gmail address(es) as test users.
3. Credentials → Create OAuth client ID → **Web application**:
   - Authorized JavaScript origin: `https://inbox-digest-wheat.vercel.app`
   - Authorized redirect URI: `https://inbox-digest-wheat.vercel.app/api/auth/callback`
4. Copy the Client ID and Client Secret.

### 3. Server keys + Vercel environment variables

Generate two keys on your own machine (for example `openssl rand -hex 32`
twice). Then in **Vercel → Project → Settings → Environment Variables →
Production**, add exactly these names with your real values:

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `TOKEN_ENCRYPTION_KEY` (32-byte hex/base64, from step above)
- `SESSION_SECRET` (from step above; if unset, a session key is derived
  from `TOKEN_ENCRYPTION_KEY`)
- `TURSO_DATABASE_URL`
- `TURSO_AUTH_TOKEN`

Redeploy after adding them. **Paste values only into the Vercel dashboard —
never into chat, code, or commits.** Afterwards, sign in with Google in
the app: on first sign-in it automatically continues to Google's
read-only approval and then loads the digest. There is no Connect
button to find — signing in is the whole flow.

### Testing-mode caveat

While the Google consent screen stays in **Testing** mode, Google expires
refresh tokens after 7 days, so you reconnect about once a week. Publishing
the consent screen avoids that; Google may then require verification for
the sensitive `gmail.readonly` scope. A university/work **Workspace**
account may also be blocked by your organisation's OAuth policy — personal
Gmail works.

### Sharing the public link

If you share this app's link with other people, a Google consent screen
left in **Testing** mode only allows listed test users to authorize. To
let any visitor connect their own Gmail, publish the consent screen to
production. Until Google's sensitive-scope verification is complete,
visitors may see Google's unverified-app warning.

## Security notes

- Read-only scope only: the app cannot send, delete, or label mail.
- Client secret, encryption key, session secret, and Turso credentials are
  server environment variables only; none of them ship in the frontend
  bundle.
- Refresh tokens are encrypted at rest (AES-256-GCM) in Turso, one row per
  connected email. The browser holds only an httpOnly, HMAC-signed session
  cookie listing connected emails — never a token.
- The digest only ever serves accounts that are in your session **and**
  have a stored token **and** (when requested) match the requested list.
- Removing an account in Settings calls `/api/auth/disconnect`, which
  deletes its stored token and reissues the session cookie.
- Per-user digest state (dismissed, pinned, snoozed, reminders, manual
  deadlines, muted senders) is saved server-side in Turso
  (`user_digest_state`, keyed by Appwrite user id) via `/api/state` when
  the backend is configured, with a per-user browser copy
  (`inbox-digest-web-v1:<appwrite-user-id>`) as fallback/cache. Themes and
  account labels live in that per-user browser copy.

## How mail is grouped (server heuristics, no AI)

For each connected account the backend fetches recent inbox mail
(`in:inbox newer_than:14d`, up to 50 per account, newest first), then
classifies in `api/_lib/gmail.js`, mirroring the Wabi widget's kinds:

- **Urgent** (priority 1): deadline-language subjects/snippet (deadline,
  due, expires, submit by…) that are unread / important / under 72h old;
  urgent wording + unread; or unread + Important/Starred and under 48h old.
- **Important** (everything else shown): Gmail `IMPORTANT`/`STARRED`
  labels and priority signals raise the card; kinds are `deadline` (date
  language), `waiting` (reminder/follow-up wording), `reply` (any other
  unread), and `info` (updates/newsletters — category labels or a
  List-Unsubscribe header).
- Promotions/Social category mail is skipped unless starred.

Within each group, cards sort newest first. The **Accounts** filter works
exactly like the widget: **All** by default; selecting one or more emails
shows only those accounts' items (hidden, not deleted); unchecking the last
selected returns to All; items with unknown source show in All only.

## Features

- **Digest list** — Pinned section first, then Urgent / Important groups
  with counts, swipe either way (pointer drag) to dismiss, Undo,
  collapsible **Dismissed** section, **Snoozed** section with *Bring back
  now*, and **Refresh** to reload from the server.
- **Search + Unread only** — filter by sender/subject/text and unread
  state, working together with the Accounts filter.
- **Item actions** — Pin, Snooze (Tomorrow / In 2 days / Next week, then
  auto-return), day-before *Remind* chip on deadline cards, and Mute
  sender (managed under Settings → Accounts → Muted senders, with unmute).
- **Email detail** — priority tag, summary, original email (from / to / date /
  subject / account / plain-text body), due date, **Open in Gmail** link,
  attachment list with a PDF *Make deadline* date picker, delete, and a
  sticky reply panel with editable copy-ready drafts.
- **Settings (gear)** — **Accounts above Themes**, exactly like the widget.
  Themes → Effects (Default, Pop and Light, Lightish, Darkish) and Colours
  (the 14 Friends' Birthdays colour themes) apply to list, tile, and detail.
- **Compact tile** — side preview of the square widget tile on wide screens.
- Springy presses + `navigator.vibrate` taps where supported, echoing
  the native haptics. Reminders are in-app only (chip + saved state),
  like the widget — no phone push.

## API routes

- `GET /api/auth/google` — start sign-in (state cookie → Google redirect).
- `GET /api/auth/callback` — exchange code, store encrypted refresh token,
  set session cookie, redirect to `/?connected=1`.
- `GET /api/auth/status` — `{ configured, missing, connectedAccounts }`
  for the current session. Never leaks secret values (names only).
- `GET /api/digest?accounts=<comma emails>` — session required; returns
  `{ items, connectedAccounts, errors }` with per-account errors isolated.
- `POST /api/auth/disconnect` `{ email }` — session required; deletes the
  stored token for that email.
- `POST /api/auth/bind` `{ userId, email }` — right after Appwrite
  sign-in; sets the signed cookie binding the Gmail flow to this
  Appwrite user.
- `GET|POST /api/state` — per-user digest state in Turso
  (`user_digest_state`), gated by the session or bind cookie.

If any required server variable is missing, `status` reports
`configured: false` and the auth/digest routes return a clear setup error
instead of crashing.

## Run locally

```bash
pnpm install
pnpm dev        # http://localhost:5173 (frontend only; /api needs the server env)
```

The backend functions run on Vercel. For local API testing, mirror the
env names from `.env.example` into your shell/Vercel dev environment and
use a matching OAuth redirect URI for localhost if you test sign-in locally.

## Build & deploy

```bash
pnpm run build  # type-check + Vite build to dist/
```

Deploy on Vercel: import this repository, framework **Vite**, build command
`pnpm run build`, output directory `dist` (also set in `vercel.json`).
The `/api` folder deploys as serverless functions automatically. Pushing to
`main` redeploys when the Vercel project is connected to this repo.

## Project structure

```
api/
  auth/google.js       # start OAuth (state cookie -> Google redirect)
  auth/callback.js     # code exchange, encrypted token store, session cookie
  auth/status.js       # configured flag + connected emails for the session
  auth/disconnect.js   # delete a stored token, reissue session
  auth/bind.js         # signed cookie binding Gmail flow to Appwrite user
  state.js             # per-user digest state in Turso (dismiss/pin/snooze/…)
  digest.js            # refresh + Gmail fetch per session account
  _lib/config.js       # server env, cookies, AES-GCM, Turso HTTP API
  _lib/gmail.js        # Gmail fetch + Urgent/Important classification
src/
  App.tsx      # digest list/detail/settings; auto Gmail flow after sign-in
  gmail.ts     # backend client: bind, status, digest, state, disconnect
  styles.css   # retro board + effect/colour themes (widget parity)
  themes.ts    # 14 colour themes + meta
  model.ts     # titles, priority, dates, filtering, item normalization
  store.ts     # per-user localStorage state, keyed by Appwrite user id
  icons.tsx    # inline SVG icons (no icon dependency)
  types.ts     # message/account/effect/theme types
```

Built with React + Vite + TypeScript. MIT licensed.
