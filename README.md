# Inbox Digest

A standalone web version of the Inbox Digest widget app: urgent and important
email grouped into action cards, with a gear Settings button, an Accounts
filter, and Friends'-Birthdays-style Themes (4 Effects + 14 Colours).

Live: https://inbox-digest-wheat.vercel.app

## Why the Wabi widget and this web page connect differently

Inside Wabi, the widget reads your mail through **Wabi's server-side Gmail
connector** (the accounts you connected in Wabi). A static web page on Vercel
has no connector and no server, so this web version connects to Gmail
**directly from your browser** using Google Identity Services — you sign in
with Google in the page itself, and the digest loads. That is also why the
first version only offered JSON import: with no backend and no sign-in, a
static page could not see any mailbox. JSON import / manual add are still
available as small secondary options, but **Connect Gmail is the main flow**.

> **Data-less repo.** This repository contains **no email data** — no subjects,
> senders, summaries, bodies, message ids, tokens, or credentials from any
> mailbox. It starts empty until *you* sign in. The two email addresses shown
> on first open (`sefat.rafeen@gmail.com`, `2511557@iub.edu.bd`) are removable
> local sample labels only, so the Accounts list looks the same at first open.

## One-time Gmail setup (about 5 minutes, free)

Google requires every browser app to bring its own OAuth **Client ID** (a
public identifier — there is **no client secret** in this flow, and **never
commit one**). Do this once:

1. Go to [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
   and create or select a project.
2. **APIs & Services → Enable APIs and services →** enable the **Gmail API**.
3. **OAuth consent screen:** External, app name **Inbox Digest**, scope
   `https://www.googleapis.com/auth/gmail.readonly`. If the app stays in
   *Testing* mode, add your own email address(es) as **test users**.
4. **Credentials → Create credentials → OAuth client ID → Web application.**
   Under **Authorized JavaScript origins** add:
   - `https://inbox-digest-wheat.vercel.app`
   - `http://localhost:5173` (for local dev)
5. Copy the Client ID (ends in `.apps.googleusercontent.com`) and paste it in
   this app: **Settings (gear) → Accounts → Gmail connection setup → Save
   Client ID**. It is stored only in your browser's `localStorage`.
   (Or set `VITE_GOOGLE_CLIENT_ID` as a Vercel env var at build time — see
   `.env.example`.)
6. Tap **Connect** on each account row (or **Connect Gmail** at the top),
   sign in with Google, allow the read-only scope. Your recent mail loads
   automatically, grouped **Urgent / Important**, newest first.
   Repeat for a second account with **Connect another Gmail**.

Notes:

- Access tokens live **in memory only** and expire after about an hour.
  After that, tap **Reconnect** on the account row (or **Refresh** shows the
  reconnect prompt). No token is ever saved to disk, localStorage, logs, or
  this repo.
- A personal Gmail account works. A university/work **Workspace** account
  (e.g. an `@iub.edu.bd` address) may be blocked by your organisation's OAuth
  policy — Google will show that error plainly in the popup; that is Google
  policy, not an app bug.
- Attachments are not handled in this version: bodies are shown as plain
  text, and **Open in Gmail** takes you to the original message.

## Privacy

- Scope is `gmail.readonly` only. The app cannot send, delete, or label mail.
- No backend, no server storage, no analytics. Fetching, classification, and
  dismissing all happen locally in your browser; digest state (including
  dismissals and reviewed flags) persists in `localStorage`
  (`inbox-digest-web-v1`), and the Client ID pasted by you in
  `inbox-digest-google-client-id`. Exported JSON contains digest items and
  settings only — never tokens or the Client ID.
- Removing an account row revokes its in-memory token (best effort) and its
  items stop matching that account filter.

## How mail is grouped (local heuristics, no AI)

For each connected account the app fetches recent inbox mail
(`in:inbox newer_than:14d`, up to 50, newest first), then classifies locally
in `src/gmail.ts`, mirroring the Wabi widget's kinds and buckets:

- **Urgent** (priority 1): deadline-language subjects/snippet (deadline, due,
  expires, submit by…) that are unread / important / under 72h old; urgent
  wording + unread; or unread + Important/Starred and under 48h old.
- **Important** (everything else shown): Gmail `IMPORTANT`/`STARRED` labels
  and priority signals raise the card; kinds are `deadline` (date language),
  `waiting` (reminder/follow-up wording), `reply` (any other unread), and
  `info` (updates/newsletters — category labels or a List-Unsubscribe header).
- Promotions/Social category mail is skipped unless starred, so the digest
  stays about mail needing attention.

Within each group, cards sort newest first. The **Accounts** filter works
exactly like the widget: **All** by default; selecting one or more emails
shows only those accounts' items (hidden, not deleted); unchecking the last
selected returns to All; items with unknown source show in All only. Fetched
items are bound to the *real* signed-in email (from Gmail `getProfile`), so
the filter is truthful even if you signed in a different mailbox than a
sample label suggests.

## Features

- **Digest list** — Urgent / Important groups with counts, swipe either way
  (pointer drag) to dismiss, Undo, collapsible **Dismissed** section, and
  **Refresh** to reload with the current sign-in.
- **Email detail** — priority tag, summary, original email (from / to / date /
  subject / account / plain-text body), **Open in Gmail** link, delete, and a
  sticky reply panel with editable copy-ready drafts.
- **Settings (gear)** — **Accounts above Themes**, exactly like the widget.
  Themes → Effects (Default, Pop and Light, Lightish, Darkish) and Colours
  (the 14 Friends' Birthdays colour themes) apply to list, tile, and detail.
- **Compact tile** — side preview of the square widget tile on wide screens.
- **Local import/export** — manual add, JSON import/export, clear-all. State
  persists in `localStorage`. Springy presses + `navigator.vibrate` taps
  where supported, echoing the native widget haptics.

## Run locally

```bash
pnpm install
pnpm dev        # http://localhost:5173
```

For local Gmail sign-in, add `http://localhost:5173` as an authorized
JavaScript origin on your OAuth client (step 4 above), then paste the Client
ID in Settings → Accounts.

## Build & deploy

```bash
pnpm run build  # type-check + Vite build to dist/
```

Deploy on Vercel: import this repository, framework **Vite**, build command
`pnpm run build`, output directory `dist` (also set in `vercel.json`).
Optionally set env var `VITE_GOOGLE_CLIENT_ID` before deploying so visitors
do not need to paste one; otherwise each user pastes their own in
Settings → Accounts. Pushing to `main` redeploys automatically when the
Vercel project is connected to this repo.

## JSON format (import/export)

Import accepts an array of items, a single item, or an object with a
`messages` array. Each item: `id`, `kind` (`reply | waiting | deadline |
info`), `sender`, `subject`, `summary`, `body`, `reason`, `priority`
(1 = Urgent, anything else = Important), `sourceAccountId` (matches an
account id in Settings → Accounts; omit for unknown/All-only), `sourceURL`.

## Project structure

```
src/
  App.tsx      # digest list, detail view, settings, Gmail connect/refresh, add/import
  gmail.ts     # browser-only Google Identity Services + Gmail API fetch + local heuristics
  styles.css   # retro board + effect/colour themes (widget parity)
  themes.ts    # 14 colour themes + meta
  model.ts     # titles, priority, dates, filtering, item normalization
  store.ts     # localStorage state + removable sample account labels
  icons.tsx    # inline SVG icons (no icon dependency)
  types.ts     # message/account/effect/theme types
```

Built with React + Vite + TypeScript. MIT licensed.

## Future option (not built)

Always-on background sync would need a small backend (e.g. Vercel Functions
with a refresh-token store) so mail refreshes without an open tab. The
browser-only version here deliberately avoids storing any credential:
sign in, read, and reconnect when the hour-long token expires.
