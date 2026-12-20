import { useEffect, useState } from 'react';
import type { DigestState } from './types';

const KEY = 'inbox-digest-web-v1';

// Earlier builds seeded two removable sample accounts. Strip those exact
// persisted rows on load so a fresh or upgraded browser starts with no
// accounts. Digest items are kept; backend-connected accounts are added
// back from /api/auth/status when present.
const LEGACY_SAMPLE_ACCOUNT_IDS = new Set(['sample-personal', 'sample-university']);

export const EMPTY_STATE: DigestState = {
  messages: [],
  accounts: [],
  selectedAccountIds: [],
  uiEffect: 'default',
  themeId: 'default',
};

function loadState(): DigestState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY_STATE;
    const parsed = JSON.parse(raw) as Partial<DigestState>;
    const persistedAccounts = Array.isArray(parsed.accounts) ? parsed.accounts : [];
    const accounts = persistedAccounts.filter(
      (account) => !LEGACY_SAMPLE_ACCOUNT_IDS.has(account?.id || ''),
    );
    const accountIds = new Set(accounts.map((account) => account.id));
    const selectedAccountIds = (
      Array.isArray(parsed.selectedAccountIds) ? parsed.selectedAccountIds : []
    ).filter((id) => accountIds.has(id));
    return {
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      accounts,
      selectedAccountIds,
      uiEffect: (['default', 'current', 'cute-apple', 'samsung'].includes(String(parsed.uiEffect)) ? parsed.uiEffect : 'default') as DigestState['uiEffect'],
      themeId: (parsed.themeId as DigestState['themeId']) || 'default',
    };
  } catch {
    return EMPTY_STATE;
  }
}

export function useDigestState() {
  const [state, setState] = useState<DigestState>(loadState);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* storage full/blocked: keep in-memory state working */
    }
  }, [state]);
  return [state, setState] as const;
}
