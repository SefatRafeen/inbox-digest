import { useEffect, useState } from 'react';
import type { DigestState } from './types';

const LEGACY_KEY = 'inbox-digest-web-v1';

// State is keyed by the signed-in Appwrite user id, so each person's
// dismissals, pins, snoozes, reminders and themes stay separate on a
// shared browser. The server copy (Turso user_digest_state) mirrors this
// when the backend is configured; this localStorage copy is the fallback
// and cache. The pre-Appwrite single key is migrated on first load.
const keyFor = (userId: string) => `${LEGACY_KEY}:${userId}`;

// Earlier builds seeded two removable sample accounts. Strip those exact
// persisted rows on load so a fresh or upgraded browser starts with no
// accounts. Digest items are kept; backend-connected accounts are added
// back from /api/auth/status when present.
const LEGACY_SAMPLE_ACCOUNT_IDS = new Set(['sample-personal', 'sample-university']);

export const EMPTY_STATE: DigestState = {
  messages: [],
  accounts: [],
  selectedAccountIds: [],
  mutedSenders: [],
  uiEffect: 'default',
  themeId: 'default',
};

function sanitize(parsed: Partial<DigestState>): DigestState {
  const persistedAccounts = Array.isArray(parsed.accounts) ? parsed.accounts : [];
  const accounts = persistedAccounts.filter(
    (account) => !LEGACY_SAMPLE_ACCOUNT_IDS.has(account?.id || ''),
  );
  const accountIds = new Set(accounts.map((account) => account.id));
  const selectedAccountIds = (
    Array.isArray(parsed.selectedAccountIds) ? parsed.selectedAccountIds : []
  ).filter((id) => accountIds.has(id));
  const mutedSenders = (
    Array.isArray(parsed.mutedSenders) ? parsed.mutedSenders : []
  ).filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 200);
  return {
    messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    accounts,
    selectedAccountIds,
    mutedSenders,
    uiEffect: (['default', 'current', 'cute-apple', 'samsung'].includes(String(parsed.uiEffect)) ? parsed.uiEffect : 'default') as DigestState['uiEffect'],
    themeId: (parsed.themeId as DigestState['themeId']) || 'default',
  };
}

function loadFor(userId: string): DigestState {
  try {
    const mine = localStorage.getItem(keyFor(userId));
    if (mine) return sanitize(JSON.parse(mine) as Partial<DigestState>);
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) return sanitize(JSON.parse(legacy) as Partial<DigestState>);
    return EMPTY_STATE;
  } catch {
    return EMPTY_STATE;
  }
}

export function useDigestState(userId: string) {
  const [state, setState] = useState<DigestState>(() => loadFor(userId));
  useEffect(() => {
    try {
      localStorage.setItem(keyFor(userId), JSON.stringify(state));
    } catch {
      /* storage full/blocked: keep in-memory state working */
    }
  }, [state, userId]);
  return [state, setState] as const;
}
