# Inbox Digest

A standalone web version of the Inbox Digest widget app: urgent and important
email grouped into action cards, with a gear Settings button, an Accounts
filter, and Friends'-Birthdays-style Themes (4 Effects + 14 Colours).

> **Data-less by design.** This repo contains **no email data** — no subjects,
> senders, summaries, bodies, message ids, or account credentials from the
> original app. It starts empty. The two email addresses shown on first open
> (`sefat.rafeen@gmail.com`, `2511557@iub.edu.bd`) are removable local sample
> labels only, so the Accounts list looks the same at first open. Remove or
> replace them freely — they are plain local entries, not connections.

> **Honest scope.** This web app replicates the Wabi widget's UI and behavior
> (list, detail, dismiss/restore, Accounts filtering, Themes, compact tile,
> springy presses + `navigator.vibrate` taps where supported). Live Gmail
> sync is **Wabi-side only** — the widget scans connected mailboxes inside
> Wabi. Here you add items yourself (manual add or JSON import), and
> everything is stored in your browser's `localStorage`. Nothing leaves the
> browser; there is no backend.

## Live demo

- Live: _coming soon — will be filled in after the first Vercel deploy_

## Features

- **Digest list** — Urgent / Important groups with counts, cream cards with
  yellow icon tiles, swipe either way (pointer drag) to dismiss, Undo toast,
  and a collapsible **Dismissed** section (restore from the email detail).
- **Email detail** — priority tag, decision summary, original email
  (from / to / date / subject / body), "Open in mail" link when present,
  delete-from-digest, and a sticky action panel.
- **Reply suggestions** — tap a suggestion to generate an editable local
  draft, then copy it. "Discuss in chat" copies the email context for pasting
  into your chat.
- **Settings (gear button)** — popup with **Accounts above Themes**, exactly
  like the widget.
  - **Accounts:** `All` is selected by default (every added account).
    Selecting one or more emails shows only those accounts' items — hidden,
    not deleted; unchecking the last selected email returns to All. Items
    with unknown source account show in All only. Add/remove local account
    labels here.
  - **Themes → Effects:** Default, Pop and Light, Lightish, Darkish.
    Default keeps the original look; a chosen colour recolours surfaces only.
  - **Themes → Colours:** the 14 Friends' Birthdays colour themes
    (Current, Ocean Breeze, Sunset Sorbet, Forest Mint, Rose Petal,
    Lavender Dream, Midnight Neon, Honey Gold, Coral Peach, Mint Sky,
    Lemon Sorbet, Grape Soda, Teal Lagoon, Blush Pink), applied to the list,
    the compact tile, and the detail view. The title/count always stay
    readable (never white-on-light).
- **Compact tile** — on wide screens a side preview shows the square widget
  tile (live "need attention" count) with the same theme.
- **Local import/export** — `+ Add item` (manual form), `Import JSON`
  (paste or pick a `.json` file), `Export my digest JSON`, and a two-tap
  "Clear all items". State persists in `localStorage`
  (key: `inbox-digest-web-v1`).

## Screenshots

Run the app locally and screenshot the empty first-open state to compare
with the widget: orange sunburst page, mint board, cream heading card with
the yellow gear button, "Inbox digest / Swipe either way to dismiss.",
and the empty-envelope state. (No screenshots of real email are included in
this repo, keeping it data-less.)

## Run locally

```bash
pnpm install
pnpm dev        # http://localhost:5173
```

## Build & deploy

```bash
pnpm run build  # type-check + Vite build to dist/
```

Deploy on Vercel: import this repository, framework **Vite**, build command
`pnpm run build`, output directory `dist` (also set in `vercel.json`).

## JSON format (import/export)

An export file looks like this — import accepts an array of items, a single
item, or an object with a `messages` array:

```json
{
  "messages": [
    {
      "id": "local-1",
      "kind": "reply",
      "title": "Action title shown on the card",
      "icon": "envelope",
      "sender": "Sender name",
      "subject": "Original subject",
      "summary": "Short preview",
      "reason": "One-line next step",
      "body": "Original email text",
      "priority": 1,
      "sourceAccountId": "sample-personal"
    }
  ]
}
```

`kind` is `reply | waiting | deadline | info`; `priority` 1 = Urgent,
anything else = Important. `sourceAccountId` matches an account id in
Settings → Accounts; omit it for "unknown account" (All-only).

## Project structure

```
src/
  App.tsx      # digest list, detail view, settings, add/import panels
  styles.css   # retro board + effect/colour themes (widget parity)
  themes.ts    # 14 colour themes + meta
  model.ts     # titles, priority, dates, filtering, item normalization
  store.ts     # localStorage state + removable sample account labels
  icons.tsx    # inline SVG icons (no icon dependency)
  types.ts     # message/account/effect/theme types
```

Built with React + Vite + TypeScript. MIT licensed.
