import { useEffect, useState } from 'react';
import type { DigestState } from './types';

const KEY = 'inbox-digest-web-v1';

// Removable sample labels only, so first open looks like the Wabi app.
// These are plain local labels — no connection, no ids from any service.
export const SAMPLE_ACCOUNTS = [
  { id: 'sample-personal', email: 'sefat.rafeen@gmail.com', label: 'Gmail · sefat.rafeen@gmail.com' },
  { id: 'sample-university', email: '2511557@iub.edu.bd', label: 'Gmail · 2511557@iub.edu.bd' },
];

export const EMPTY_STATE: DigestState = {
  messages: [],
  accounts: SAMPLE_ACCOUNTS,
  selectedAccountIds: [],
  uiEffect: 'default',
  themeId: 'default',
};

function loadState(): DigestState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY_STATE;
    const parsed = JSON.parse(raw) as Partial<DigestState>;
    return {
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      accounts: Array.isArray(parsed.accounts) && parsed.accounts.length ? parsed.accounts : SAMPLE_ACCOUNTS,
      selectedAccountIds: Array.isArray(parsed.selectedAccountIds) ? parsed.selectedAccountIds : [],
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
