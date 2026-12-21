import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DigestState, EmailAccount, Message } from './types';
import { THEME_IDS, THEME_META } from './themes';
import { dateLabel, defaultReply, itemAccountMatches, messageTitle, normalizeMessage, priorityLabel, senderIdentity, vibrate } from './model';
import { useDigestState } from './store';
import { ButtonGlyph, DigestIcon, GearIcon } from './icons';
import { account } from './lib/appwrite';
import {
  bindAppwriteUser, connectUrlFor, disconnectBackendAccount, fetchBackendDigest, fetchBackendStatus,
  fetchUserState, saveUserState,
  type BackendDigest, type UserDigestStateBlob,
} from './gmail';

const EFFECTS = [
  { id: 'default' as const, name: 'Default', copy: 'Inbox as it is now — structure, design and colours' },
  { id: 'current' as const, name: 'Pop and Light', copy: 'Bold colours, strong borders, playful pop' },
  { id: 'cute-apple' as const, name: 'Lightish', copy: 'Compact rounded cards, crisp type, vivid accents' },
  { id: 'samsung' as const, name: 'Darkish', copy: 'One UI: rounded cards, bottom actions, spring motion' },
];

const GMAIL_REDIRECT_FLAG = 'inbox-digest-gmail-redirect';

function snoozeISO(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(9, 0, 0, 0);
  return d.toISOString();
}

/** Day-before 9 AM local time for a due date (date-only or ISO). */
function remindISOFor(dueAt: string) {
  const base = dueAt.length === 10 ? new Date(`${dueAt}T12:00:00`) : new Date(dueAt);
  if (Number.isNaN(base.getTime())) return '';
  const d = new Date(base);
  d.setDate(d.getDate() - 1);
  d.setHours(9, 0, 0, 0);
  return d.toISOString();
}

function isSnoozedNow(item: Message, nowMs: number) {
  if (!item.snoozeUntil) return false;
  const until = Date.parse(item.snoozeUntil);
  return Number.isFinite(until) && until > nowMs;
}

function InboxRows({ items, open, onDismiss, onToggleRemind, onBringBack }: {
  items: Message[];
  open: (id: string) => void;
  onDismiss?: (id: string) => void;
  onToggleRemind?: (id: string) => void;
  onBringBack?: (id: string) => void;
}) {
  const swipeStart = useRef<{ x: number; y: number; pointerId: number; id: string } | null>(null);
  const suppressClickUntil = useRef(0);
  const [drag, setDrag] = useState<{ id: string; x: number } | null>(null);
  const startSwipe = (event: React.PointerEvent<HTMLButtonElement>, id: string) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    swipeStart.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId, id };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveSwipe = (event: React.PointerEvent<HTMLButtonElement>, id: string) => {
    const start = swipeStart.current;
    if (!start || start.id !== id || start.pointerId !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) setDrag({ id, x: Math.max(-88, Math.min(88, dx)) });
  };
  const finishSwipe = (event: React.PointerEvent<HTMLButtonElement>, id: string) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start || start.id !== id || start.pointerId !== event.pointerId) { setDrag(null); return; }
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) suppressClickUntil.current = Date.now() + 500;
    if (onDismiss && Math.abs(dx) >= 64 && Math.abs(dx) > Math.abs(dy) * 1.2) { vibrate([12, 40, 12]); onDismiss(id); }
    setDrag(null);
  };
  return (
    <ul className="inbox-list">
      {items.map((item, i) => {
        const title = messageTitle(item);
        const subtitle = (item.reason || '').trim() || (item.summary || '').trim();
        const showChips = !!onBringBack || (!!onToggleRemind && !!item.dueAt);
        return (
          <li key={item.id} style={{ animationDelay: `${Math.min(i, 10) * 35}ms` }}>
            <div className="row-wrap" data-dragging={drag?.id === item.id} style={{ transform: `translateX(${drag?.id === item.id ? drag.x : 0}px)` }}>
              <button
                className="row" type="button"
                onPointerDown={(e) => startSwipe(e, item.id)}
                onPointerMove={(e) => moveSwipe(e, item.id)}
                onPointerUp={(e) => finishSwipe(e, item.id)}
                onPointerCancel={() => { swipeStart.current = null; setDrag(null); }}
                onClick={(e) => { if (Date.now() < suppressClickUntil.current) { e.preventDefault(); return; } vibrate(6); open(item.id); }}
              >
                <span className="row-icon" aria-hidden="true"><DigestIcon icon={item.icon} size={20} /></span>
                <span className="row-copy">
                  <span className="row-title" title={title}>{title}</span>
                  {subtitle && subtitle !== title && <span className="row-subtitle" title={subtitle}>{subtitle}</span>}
                </span>
              </button>
              {showChips && (
                <div className="row-chips">
                  {onBringBack && (
                    <button type="button" className="row-chip" onClick={() => { vibrate(8); onBringBack(item.id); }}>
                      Bring back now
                    </button>
                  )}
                  {onToggleRemind && item.dueAt && (
                    <button
                      type="button"
                      className={`row-chip${item.remindAt ? ' is-set' : ''}`}
                      aria-pressed={!!item.remindAt}
                      onClick={() => { vibrate(8); onToggleRemind(item.id); }}
                    >
                      {item.remindAt ? `Remind set · ${dateLabel(item.remindAt, item.timezone)}` : 'Remind day before'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function CompactTile({ pendingCount, statusText }: { pendingCount: number; statusText: string | null }) {
  return (
    <section className="compact" aria-label="Inbox digest preview">
      <div className="compact-board">
        <strong className="tile-title">Inbox</strong>
        {statusText ? (
          <div className="tile-status" role="status"><span>{statusText}</span></div>
        ) : (
          <dl className="tile-counts" aria-label={`${pendingCount} emails need attention`}>
            <div><dt>need attention</dt><dd>{pendingCount}</dd></div>
          </dl>
        )}
      </div>
    </section>
  );
}

type SignedInUser = { id: string; email: string };

function Digest({ user }: { user: SignedInUser }) {
  const [state, setState] = useDigestState(user.id);
  const [settingsView, setSettingsView] = useState<'home' | 'accounts' | 'themes' | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [undoId, setUndoId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [query, setQuery] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  // Backend Gmail connection: tokens live only on the server (encrypted in
  // Turso). Here we keep just the configured flag + connected emails from
  // /api/auth/status, plus per-account error strings for the rows.
  const [booting, setBooting] = useState(true);
  const [backendConfigured, setBackendConfigured] = useState<boolean | null>(null);
  const [backendMissing, setBackendMissing] = useState<string[]>([]);
  const [connectedEmails, setConnectedEmails] = useState<string[]>([]);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncErrors, setSyncErrors] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState('');
  const [showRetry, setShowRetry] = useState(false);
  const serverStateReady = useRef(false);
  const serverBlob = useRef<UserDigestStateBlob | null>(null);

  const patch = (p: Partial<DigestState>) => setState((s) => ({ ...s, ...p }));
  const setMessages = (messages: Message[]) => patch({ messages });
  const updateMessage = (id: string, p: Partial<Message>) =>
    setMessages(state.messages.map((m) => (m.id === id ? { ...m, ...p } : m)));

  const dismiss = (id: string) => {
    if (!state.messages.some((m) => m.id === id && !m.removed)) { setFeedback('Could not dismiss this email.'); setUndoId(null); return; }
    updateMessage(id, { reviewed: true, snoozeUntil: '' });
    setUndoId(id);
    setFeedback('Moved to Dismissed.');
  };
  const undoDismiss = () => {
    if (!undoId) return;
    updateMessage(undoId, { reviewed: false });
    setUndoId(null);
    setFeedback('Restored to inbox.');
  };

  const togglePin = (id: string) => {
    const item = state.messages.find((m) => m.id === id);
    if (!item) return;
    vibrate(8);
    updateMessage(id, { pinned: !item.pinned });
    setFeedback(item.pinned ? 'Unpinned.' : 'Pinned to the top.');
  };
  const snoozeItem = (id: string, untilISO: string) => {
    vibrate(8);
    updateMessage(id, { snoozeUntil: untilISO, reviewed: false });
    setFeedback('Snoozed. It will come back on its own.');
  };
  const bringBack = (id: string) => {
    vibrate(8);
    updateMessage(id, { snoozeUntil: '', reviewed: false });
    setFeedback('Back in your inbox.');
  };
  const toggleRemind = (id: string) => {
    const item = state.messages.find((m) => m.id === id);
    if (!item || !item.dueAt) return;
    vibrate(8);
    if (item.remindAt) {
      updateMessage(id, { remindAt: '' });
      setFeedback('Reminder cleared.');
    } else {
      updateMessage(id, { remindAt: remindISOFor(item.dueAt) });
      setFeedback('Reminder set for the day before, 9 AM.');
    }
  };
  const muteSender = (item: Message) => {
    const identity = senderIdentity(item.sender);
    vibrate([8, 30, 8]);
    if (!state.mutedSenders.some((s) => s.toLowerCase() === identity.label.toLowerCase())) {
      patch({ mutedSenders: [...state.mutedSenders, identity.label] });
    }
    setFeedback(`Muted ${identity.label}. Unmute any time in Settings > Accounts.`);
  };
  const unmuteSender = (label: string) => {
    vibrate(8);
    patch({ mutedSenders: state.mutedSenders.filter((s) => s !== label) });
    setFeedback(`Unmuted ${label}.`);
  };

  const selectedIds = state.selectedAccountIds ?? [];
  const mutedKeys = useMemo(
    () => new Set(state.mutedSenders.map((s) => s.toLowerCase())),
    [state.mutedSenders],
  );
  const entries = useMemo(
    () => state.messages.filter((m) => !m.removed && itemAccountMatches(m, selectedIds))
      .slice()
      .sort((a, b) => a.priority - b.priority || (b.sentAt || b.receivedAt).localeCompare(a.sentAt || a.receivedAt) || a.subject.localeCompare(b.subject)),
    [state.messages, selectedIds.join(',')],
  );
  const visibleEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((m) => {
      if (mutedKeys.has(senderIdentity(m.sender).key) || mutedKeys.has(senderIdentity(m.sender).label.toLowerCase())) return false;
      if (unreadOnly && !m.unread) return false;
      if (q) {
        const hay = `${m.subject} ${m.sender} ${m.summary} ${m.reason} ${m.body}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, mutedKeys, query, unreadOnly]);

  const nowMs = Date.now();
  const pendingAll = useMemo(() => visibleEntries.filter((m) => !m.reviewed), [visibleEntries]);
  const snoozedItems = useMemo(() => pendingAll.filter((m) => isSnoozedNow(m, nowMs)), [pendingAll, nowMs]);
  const activePending = useMemo(
    () => pendingAll.filter((m) => !isSnoozedNow(m, nowMs)),
    [pendingAll, nowMs],
  );
  const pinnedItems = useMemo(() => activePending.filter((m) => m.pinned), [activePending]);
  const unpinnedPending = useMemo(() => activePending.filter((m) => !m.pinned), [activePending]);
  const dismissed = useMemo(() => visibleEntries.filter((m) => m.reviewed), [visibleEntries]);
  const groups = (['Urgent', 'Important'] as const)
    .map((label) => ({ label, items: unpinnedPending.filter((item) => priorityLabel(item) === label) }))
    .filter((g) => g.items.length > 0);

  const accountSummary = selectedIds.length === 0
    ? 'All'
    : selectedIds.length === 1
      ? (state.accounts.find((a) => a.id === selectedIds[0])?.email || '1 selected')
      : `${selectedIds.length} selected`;

  const headingLabel = selectedIds.length === 0
    ? state.accounts.map((a) => a.label || a.email).join(' + ')
    : state.accounts.filter((a) => selectedIds.includes(a.id)).map((a) => a.label || a.email).join(' + ');

  const toggleAccount = (id: string) => {
    vibrate(8);
    if (!selectedIds.length) { patch({ selectedAccountIds: [id] }); return; }
    const next = selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id];
    patch({ selectedAccountIds: next });
  };
  const accountCount = (id: string) => state.messages.filter((m) => !m.removed && m.sourceAccountId === id).length;

  const removeAccount = (id: string) => {
    vibrate([8, 30, 8]);
    const accountRow = state.accounts.find((a) => a.id === id);
    const email = (accountRow?.email || '').trim().toLowerCase();
    const wasConnected = !!email && connectedEmails.some((e) => e.toLowerCase() === email);
    if (wasConnected && email) {
      // Best-effort: delete the encrypted token server-side, then forget locally.
      void disconnectBackendAccount(email)
        .then((remaining) => setConnectedEmails(remaining.length ? remaining : (prev) => prev.filter((e) => e.toLowerCase() !== email)))
        .catch(() => setConnectedEmails((prev) => prev.filter((e) => e.toLowerCase() !== email)));
    }
    setSyncErrors((prev) => { const next = { ...prev }; delete next[id]; return next; });
    patch({
      accounts: state.accounts.filter((a) => a.id !== id),
      selectedAccountIds: selectedIds.filter((x) => x !== id),
      messages: wasConnected
        ? state.messages.filter((m) => !(m.sourceAccountId === id && m.id.startsWith('gmail-')))
        : state.messages,
    });
  };

  const boundIdForEmail = (email: string, base: EmailAccount[]) => {
    const lower = email.trim().toLowerCase();
    const hit = base.find((a) => (a.email || '').trim().toLowerCase() === lower);
    if (hit) return hit.id;
    return `gmail-${lower.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`;
  };

  const applyServerBlob = (blob: UserDigestStateBlob | null) => {
    if (!blob) return;
    const dismissedSet = new Set(Array.isArray(blob.dismissedIds) ? blob.dismissedIds : []);
    const pinnedSet = new Set(Array.isArray(blob.pinnedIds) ? blob.pinnedIds : []);
    const snoozed = blob.snoozed && typeof blob.snoozed === 'object' ? blob.snoozed : {};
    const reminded = blob.reminded && typeof blob.reminded === 'object' ? blob.reminded : {};
    const dueOverrides = blob.dueOverrides && typeof blob.dueOverrides === 'object' ? blob.dueOverrides : {};
    setState((prev) => ({
      ...prev,
      messages: prev.messages.map((m) => ({
        ...m,
        reviewed: dismissedSet.has(m.id),
        pinned: pinnedSet.has(m.id),
        snoozeUntil: typeof snoozed[m.id] === 'string' ? snoozed[m.id] : '',
        remindAt: typeof reminded[m.id] === 'string' ? reminded[m.id] : '',
        dueAt: typeof dueOverrides[m.id] === 'string' && dueOverrides[m.id] ? dueOverrides[m.id] : m.dueAt,
      })),
      mutedSenders: Array.isArray(blob.mutedSenders)
        ? blob.mutedSenders.filter((s): s is string => typeof s === 'string')
        : prev.mutedSenders,
    }));
  };

  const applyDigestPayload = (payload: BackendDigest) => {
    const errorsById: Record<string, string> = {};
    for (const [email, msg] of Object.entries(payload.errors || {})) {
      errorsById[boundIdForEmail(email, state.accounts)] = msg;
    }
    setSyncErrors(errorsById);
    setConnectedEmails(payload.connectedAccounts || []);
    setState((prev) => {
      let accounts = [...prev.accounts];
      for (const rawEmail of [...(payload.connectedAccounts || []), ...payload.items.map((it) => it.accountEmail)]) {
        const email = (rawEmail || '').trim().toLowerCase();
        if (!email) continue;
        const id = boundIdForEmail(email, accounts);
        if (!accounts.some((a) => a.id === id)) {
          accounts = [...accounts, { id, email, label: `Gmail · ${email}` }];
        }
      }
      const localById = new Map(prev.messages.map((m) => [m.id, m]));
      const merged = payload.items
        .map((rawItem) => {
          const boundId = boundIdForEmail(rawItem.accountEmail, accounts);
          const normalized = normalizeMessage({ ...rawItem, sourceAccountId: boundId }, boundId);
          if (!normalized) return null;
          const old = localById.get(normalized.id);
          return old
            ? {
                ...normalized,
                reviewed: old.reviewed,
                removed: old.removed,
                pinned: old.pinned,
                snoozeUntil: old.snoozeUntil,
                remindAt: old.remindAt,
                dueAt: old.dueAt || normalized.dueAt,
                draft: old.draft || normalized.draft,
                decisionSummary: old.decisionSummary || normalized.decisionSummary,
                suggestions: old.suggestions?.length ? old.suggestions : normalized.suggestions,
              }
            : normalized;
        })
        .filter((m): m is Message => !!m);
      const fetchedIds = new Set(merged.map((m) => m.id));
      const okBoundIds = new Set(
        (payload.connectedAccounts || [])
          .filter((e) => !(payload.errors || {})[e])
          .map((e) => boundIdForEmail(e, accounts)),
      );
      const kept = prev.messages.filter(
        (m) => !(okBoundIds.has(m.sourceAccountId) && m.id.startsWith('gmail-') && !fetchedIds.has(m.id)),
      );
      const keptIds = new Set(kept.map((m) => m.id));
      return { ...prev, accounts, messages: [...kept, ...merged.filter((m) => !keptIds.has(m.id))] };
    });
  };

  const loadBackendDigest = async (announce = true) => {
    setSyncingAll(true);
    try {
      const payload = await fetchBackendDigest();
      applyDigestPayload(payload);
      if (serverBlob.current) applyServerBlob(serverBlob.current);
      const count = payload.items.length;
      if (announce) setFeedback(`Gmail loaded — ${count} recent item${count === 1 ? '' : 's'}.`);
      return payload;
    } catch (e) {
      if (announce) setFeedback(e instanceof Error ? e.message : 'Refresh failed. Please try again.');
      return null;
    } finally {
      setSyncingAll(false);
    }
  };

  // Retry must re-seed the short-lived Appwrite bind cookie first — a plain
  // link straight to Google can arrive at the callback with an expired bind.
  const retryGmailSignIn = async () => {
    vibrate(8);
    try { sessionStorage.removeItem(GMAIL_REDIRECT_FLAG); } catch { /* ignore */ }
    await bindAppwriteUser(user.id, user.email);
    window.location.href = connectUrlFor(user.email);
  };

  const refreshAll = async () => {
    if (backendConfigured === false) {
      setLoadError('');
      setFeedback('The mail service is not set up yet.');
      return;
    }
    vibrate(8);
    await loadBackendDigest();
  };

  // Boot flow: bind this Appwrite user server-side, then either load the
  // already-connected Gmail, or continue straight into Google's read-only
  // sign-in for the signed-in account — no manual step in between.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const params = new URLSearchParams(window.location.search);
      const authError = params.get('auth_error') || params.get('gmailError') || '';
      const cleanParams = () => {
        if ((params.get('connected') || authError) && window.history.replaceState) {
          window.history.replaceState(null, '', window.location.pathname);
        }
      };
      try {
        await bindAppwriteUser(user.id, user.email);
        const status = await fetchBackendStatus();
        if (cancelled) return;
        setBackendConfigured(status.configured);
        setBackendMissing(status.missing || []);
        setConnectedEmails(status.connectedAccounts || []);

        if (!status.configured) {
          cleanParams();
          setBooting(false);
          serverStateReady.current = true;
          return;
        }

        if (status.storageOk === false) {
          setLoadError(`Mail storage check failed (${status.storageError || 'storage_failed'}). Please try again after the server settings are checked.`);
          setShowRetry(true);
          cleanParams();
          setBooting(false);
          serverStateReady.current = true;
          return;
        }

        if (status.connectedAccounts.length) {
          setState((prev) => {
            let accounts = [...prev.accounts];
            for (const rawEmail of status.connectedAccounts) {
              const email = rawEmail.trim().toLowerCase();
              if (!email) continue;
              const id = boundIdForEmail(email, accounts);
              if (!accounts.some((a) => a.id === id)) {
                accounts = [...accounts, { id, email, label: `Gmail · ${email}` }];
              }
            }
            return accounts.length === prev.accounts.length ? prev : { ...prev, accounts };
          });
          try { sessionStorage.removeItem(GMAIL_REDIRECT_FLAG); } catch { /* ignore */ }
          serverBlob.current = await fetchUserState();
          if (cancelled) return;
          await loadBackendDigest(false);
          if (cancelled) return;
          cleanParams();
          setBooting(false);
          serverStateReady.current = true;
          return;
        }

        if (authError) {
          const messages: Record<string, string> = {
            backend_not_configured: 'The mail service is not set up yet.',
            invalid_state: 'Sign-in expired before finishing. Please try again.',
            missing_refresh_token: 'Google did not return a long-lived connection. Please try again and allow access.',
            google_error: 'Google sign-in was cancelled or denied.',
            connect_failed: 'Gmail connection failed. Please try again.',
            missing_code: 'Google sign-in did not finish. Please try again.',
          };
          let loadMessage = messages[authError] || '';
          if (!loadMessage) {
            if (authError.startsWith('token_exchange')) {
              loadMessage = `Google could not finish the Gmail connection (${authError}). Please try again.`;
            } else if (authError.startsWith('profile')) {
              loadMessage = `Reading your Gmail profile failed (${authError}). Please try again.`;
            } else if (authError.startsWith('storage')) {
              loadMessage = `Saving your Gmail connection failed (${authError}). Please try again.`;
            } else {
              loadMessage = 'Gmail sign-in did not finish. Please try again.';
            }
          }
          setLoadError(loadMessage);
          setShowRetry(true);
          cleanParams();
          setBooting(false);
          serverStateReady.current = true;
          return;
        }

        // Not connected yet: continue into Google's hosted sign-in once,
        // automatically. The flag stops a cancel loop corrupting the page;
        // after a cancel the callback lands back here with auth_error set.
        let alreadyTried = false;
        try { alreadyTried = sessionStorage.getItem(GMAIL_REDIRECT_FLAG) === '1'; } catch { alreadyTried = false; }
        if (!alreadyTried) {
          try { sessionStorage.setItem(GMAIL_REDIRECT_FLAG, '1'); } catch { /* ignore */ }
          window.location.href = connectUrlFor(user.email);
          return;
        }
        setLoadError('Gmail sign-in did not finish. Please try again.');
        setShowRetry(true);
        setBooting(false);
        serverStateReady.current = true;
      } catch {
        if (cancelled) return;
        setBackendConfigured(false);
        setLoadError('Could not reach the mail service. Please try Refresh again.');
        cleanParams();
        setBooting(false);
        serverStateReady.current = true;
      }
    })();
    return () => { cancelled = true; };
    // Runs once on mount for this signed-in user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mirror per-user state (dismissals, pins, snoozes, reminders, manual
  // deadlines, muted senders) to the server copy in Turso, debounced.
  // Before that first server read finishes we never write, so a stale
  // local snapshot cannot overwrite the server copy.
  useEffect(() => {
    if (!serverStateReady.current) return;
    const dismissedIds: string[] = [];
    const pinnedIds: string[] = [];
    const snoozed: Record<string, string> = {};
    const reminded: Record<string, string> = {};
    const dueOverrides: Record<string, string> = {};
    for (const m of state.messages) {
      if (m.reviewed) dismissedIds.push(m.id);
      if (m.pinned) pinnedIds.push(m.id);
      if (m.snoozeUntil) snoozed[m.id] = m.snoozeUntil;
      if (m.remindAt) reminded[m.id] = m.remindAt;
      if (m.dueAt) dueOverrides[m.id] = m.dueAt;
    }
    const blob: UserDigestStateBlob = {
      v: 1, dismissedIds, pinnedIds, snoozed, reminded, dueOverrides,
      mutedSenders: state.mutedSenders,
    };
    const timer = window.setTimeout(() => { void saveUserState(blob); }, 600);
    return () => window.clearTimeout(timer);
  }, [state.messages, state.mutedSenders]);

  const allVisibleCount = state.messages.filter((m) => !m.removed).length;
  const filteredOut = allVisibleCount - entries.length;
  const searching = query.trim().length > 0 || unreadOnly;
  const hasResults = activePending.length > 0 || snoozedItems.length > 0;
  const phase: 'results' | 'clear' | 'filtered' | 'search' | 'empty' = hasResults
    ? 'results'
    : searching
      ? 'search'
      : filteredOut > 0
        ? 'filtered'
        : entries.length > 0
          ? 'clear'
          : 'empty';

  const statusCopy = {
    clear: { title: 'All clear', copy: 'Nothing in your recent inbox needs your attention.' },
    filtered: { title: 'No emails from selected accounts', copy: 'Nothing from the selected email accounts is in your digest right now.' },
    search: { title: 'No emails match', copy: 'Nothing matches your search. Clear the search or Unread only to see everything.' },
    empty: { title: 'All clear', copy: 'Nothing in your recent inbox needs your attention.' },
  } as const;

  const openDetail = (id: string) => setDetailId(id);
  const detailItem = detailId ? state.messages.find((m) => m.id === detailId && !m.removed) : null;

  const rootClass = `app-root effect-${state.uiEffect} theme-${state.themeId}`;

  if (detailItem) {
    return (
      <DetailView
        item={detailItem}
        accountEmail={state.accounts.find((a) => a.id === detailItem.sourceAccountId)?.email || ''}
        rootClass={rootClass}
        onBack={() => setDetailId(null)}
        onUpdate={(p) => updateMessage(detailItem.id, p)}
        onDelete={() => { updateMessage(detailItem.id, { removed: true }); setDetailId(null); }}
        onTogglePin={() => togglePin(detailItem.id)}
        onSnooze={(until) => snoozeItem(detailItem.id, until)}
        onBringBack={() => bringBack(detailItem.id)}
        onToggleRemind={() => toggleRemind(detailItem.id)}
        onMute={() => muteSender(detailItem)}
      />
    );
  }

  return (
    <main className={rootClass}>
      <div className="web-layout">
        <section className="page index" aria-label="Inbox digest">
          <div className="inbox-board">
            <header className="index-heading">
              {headingLabel && <small>{headingLabel}</small>}
              <button type="button" className="settings-btn" aria-label="Settings" onClick={() => { vibrate(8); setSettingsView('home'); }}>
                <GearIcon />
              </button>
              <h1>Inbox digest</h1>
              <p className="swipe-hint">Swipe either way to dismiss.</p>
              <div className="search-row">
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search sender, subject or text…"
                  aria-label="Search digest"
                />
                <button
                  type="button"
                  className={`chip-toggle${unreadOnly ? ' is-on' : ''}`}
                  aria-pressed={unreadOnly}
                  onClick={() => { vibrate(8); setUnreadOnly((v) => !v); }}
                >
                  Unread only
                </button>
              </div>
              <div className="add-import-bar">
                <button type="button" className="mini-pill alt" disabled={syncingAll || booting} onClick={() => { vibrate(8); void refreshAll(); }}>
                  {syncingAll ? 'Loading…' : 'Refresh'}
                </button>
              </div>
            </header>

            {booting && (
              <section className="empty-inbox" data-phase="loading">
                <div role="status">
                  <span className="empty-envelope" aria-hidden="true" />
                  <h2>Loading your inbox…</h2>
                  <p>Reading your signed-in account&rsquo;s recent mail.</p>
                </div>
              </section>
            )}

            {!booting && backendConfigured === false && (
              <section className="empty-inbox" data-phase="not-configured">
                <div role="alert">
                  <h2>Mail service is not set up yet</h2>
                  <p>
                    {loadError || 'This inbox cannot load mail yet.'}
                    {backendMissing.length > 0 && (
                      <> Missing server settings: {backendMissing.join(', ')}.</>
                    )}
                  </p>
                  {showRetry && (
                    <div className="empty-actions">
                      <button type="button" className="mini-pill" onClick={() => { void retryGmailSignIn(); }}>Try Gmail sign-in again</button>
                    </div>
                  )}
                </div>
              </section>
            )}

            {!booting && backendConfigured !== false && loadError && (
              <section className="empty-inbox" data-phase="error">
                <div role="alert">
                  <h2>Couldn&rsquo;t load your inbox</h2>
                  <p>{loadError}</p>
                  {showRetry && (
                    <div className="empty-actions">
                      <button type="button" className="mini-pill" onClick={() => { void retryGmailSignIn(); }}>Try Gmail sign-in again</button>
                    </div>
                  )}
                </div>
              </section>
            )}

            {!booting && phase !== 'results' && backendConfigured !== false && !loadError && (
              <section className="empty-inbox" data-phase={phase}>
                <div role="status">
                  {phase === 'empty' && <span className="empty-envelope" aria-hidden="true" />}
                  <h2>{statusCopy[phase].title}</h2>
                  <p>{statusCopy[phase].copy}</p>
                </div>
              </section>
            )}

            {pinnedItems.length > 0 && (
              <section aria-label="Pinned" className="digest-group">
                <h2><span className="priority-tag" data-priority="Pinned">Pinned</span><span className="group-count">{pinnedItems.length}</span></h2>
                <InboxRows items={pinnedItems} open={openDetail} onDismiss={dismiss} onToggleRemind={toggleRemind} />
              </section>
            )}

            {groups.map(({ label, items }) => (
              <section key={label} aria-label={label} className="digest-group">
                <h2><span className="priority-tag" data-priority={label}>{label}</span><span className="group-count">{items.length}</span></h2>
                <InboxRows items={items} open={openDetail} onDismiss={dismiss} onToggleRemind={toggleRemind} />
              </section>
            ))}

            {snoozedItems.length > 0 && (
              <section aria-label="Snoozed" className="digest-group">
                <h2><span className="priority-tag" data-priority="Snoozed">Snoozed</span><span className="group-count">{snoozedItems.length}</span></h2>
                <InboxRows items={snoozedItems} open={openDetail} onBringBack={bringBack} />
              </section>
            )}

            {dismissed.length > 0 && (
              <details className="archive"><summary>Dismissed <span>{dismissed.length}</span></summary>
                <InboxRows items={dismissed} open={openDetail} />
              </details>
            )}

            {feedback && (
              <div className="dismiss-feedback" role="status" aria-live="polite">
                <span>{feedback}</span>
                {undoId && <button type="button" onClick={() => { vibrate(8); undoDismiss(); }}>Undo</button>}
              </div>
            )}
          </div>
        </section>

        <aside className="side-preview" aria-label="Compact tile preview">
          <CompactTile
            pendingCount={activePending.length}
            statusText={booting ? 'Loading…' : phase === 'filtered' ? 'No emails here' : phase === 'search' ? 'No match' : null}
          />
          <p className="side-note">
            Compact tile preview — the same live count as the digest, with the same theme.
            On the phone widget this is the square tile; here the full digest is the main view.
          </p>
        </aside>
      </div>

      {settingsView && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setSettingsView(null); }}>
          {settingsView === 'home' && (
            <section className="settings-wrap" role="dialog" aria-modal="true" aria-label="Settings">
              <div className="form-header"><h2>Settings</h2><button type="button" className="close-button" aria-label="Close settings" onClick={() => setSettingsView(null)}>×</button></div>
              <div className="settings-options">
                <button type="button" className="settings-option" onClick={() => { vibrate(8); setSettingsView('accounts'); }}><span>Accounts</span><span className="settings-option-meta">{accountSummary}</span><span aria-hidden="true">›</span></button>
                <button type="button" className="settings-option" onClick={() => { vibrate(8); setSettingsView('themes'); }}><span>Themes</span><span aria-hidden="true">›</span></button>
              </div>
            </section>
          )}

          {settingsView === 'accounts' && (
            <section className="settings-wrap" role="dialog" aria-modal="true" aria-label="Accounts">
              <div className="form-header">
                <div className="settings-title-row"><button type="button" className="back-btn" aria-label="Back to Settings" onClick={() => setSettingsView('home')}>‹</button><h2>Accounts</h2></div>
                <button type="button" className="close-button" aria-label="Close settings" onClick={() => setSettingsView(null)}>×</button>
              </div>
              <div className="account-list">
                <button type="button" className={`account-row ${selectedIds.length === 0 ? 'is-selected' : ''}`} aria-pressed={selectedIds.length === 0} onClick={() => { vibrate(8); patch({ selectedAccountIds: [] }); }}>
                  <span className="account-check" aria-hidden="true">{selectedIds.length === 0 ? '✓' : ''}</span>
                  <span className="account-copy"><span className="account-name">All</span><small>Every added email account</small></span>
                  <span className="account-count">{allVisibleCount}</span>
                </button>
                {state.accounts.map((a) => {
                  const checked = selectedIds.includes(a.id);
                  return (
                    <div key={a.id} className={`account-row ${checked ? 'is-selected' : ''}`}>
                      <button type="button" className="account-main" aria-pressed={checked} onClick={() => toggleAccount(a.id)}>
                        <span className="account-check" aria-hidden="true">{checked ? '✓' : ''}</span>
                        <span className="account-copy"><span className="account-name">{a.email || a.label}</span>{!a.email && <small>Connected account</small>}</span>
                        <span className="account-count">{accountCount(a.id)}</span>
                      </button>
                      <button type="button" className="account-remove" aria-label={`Remove ${a.email || a.label} and disconnect its Gmail`} title="Remove account and disconnect Gmail" onClick={() => removeAccount(a.id)}>×</button>
                    </div>
                  );
                })}
              </div>
              {state.accounts.length === 0 && <p className="accounts-note">No email accounts are connected yet.</p>}
              {state.accounts.map((a) => {
                const isConnected = connectedEmails.some((e) => e.toLowerCase() === (a.email || '').trim().toLowerCase());
                const err = syncErrors[a.id];
                if (!isConnected && !err) return null;
                return (
                  <p key={a.id} className={`sync-status${err ? ' is-error' : ''}`} role="status">
                    {a.email || a.label}: {err || 'Connected.'}
                  </p>
                );
              })}
              <p className="accounts-note">Selecting one or more emails shows only those accounts&apos; items — hidden, not deleted. Unchecking the last selected email returns to All. Items with no source account show in All only.</p>

              <h3 className="theme-section-title">Muted senders</h3>
              {state.mutedSenders.length === 0 ? (
                <p className="accounts-note">No muted senders. Open an email and tap Mute sender to hide that sender here.</p>
              ) : (
                <div className="muted-list">
                  {state.mutedSenders.map((label) => (
                    <div key={label} className="muted-row">
                      <span title={label}>{label}</span>
                      <button type="button" className="mini-pill alt muted-unmute" onClick={() => unmuteSender(label)} aria-label={`Unmute ${label}`}>Unmute</button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {settingsView === 'themes' && (
            <section className="settings-wrap" role="dialog" aria-modal="true" aria-label="Themes">
              <div className="form-header">
                <div className="settings-title-row"><button type="button" className="back-btn" aria-label="Back to Settings" onClick={() => setSettingsView('home')}>‹</button><h2>Themes</h2></div>
                <button type="button" className="close-button" aria-label="Close settings" onClick={() => setSettingsView(null)}>×</button>
              </div>
              <h3 className="theme-section-title">Effects</h3>
              <div className="effect-cards">
                {EFFECTS.map((fx) => (
                  <button key={fx.id} type="button" className={`effect-card ${state.uiEffect === fx.id ? 'is-selected' : ''}`} aria-pressed={state.uiEffect === fx.id} onClick={() => { vibrate(8); patch({ uiEffect: fx.id }); }}>
                    <span className="effect-name">{fx.name}</span><small>{fx.copy}</small>
                  </button>
                ))}
              </div>
              <h3 className="theme-section-title">Colours</h3>
              <div className="theme-grid">
                {THEME_IDS.map((id) => {
                  const meta = THEME_META[id];
                  return (
                    <button key={id} type="button" className={`theme-card ${state.themeId === id ? 'is-selected' : ''}`} aria-pressed={state.themeId === id} onClick={() => { vibrate(8); patch({ themeId: id }); }}>
                      <span className="theme-name">{meta.name}</span>
                      <span className="theme-swatches">{meta.colors.map((c) => <i key={c} style={{ background: c }} />)}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </main>
  );
}

function DetailView({ item, accountEmail, rootClass, onBack, onUpdate, onDelete, onTogglePin, onSnooze, onBringBack, onToggleRemind, onMute }: {
  item: Message;
  accountEmail?: string;
  rootClass: string;
  onBack: () => void;
  onUpdate: (p: Partial<Message>) => void;
  onDelete: () => void;
  onTogglePin: () => void;
  onSnooze: (untilISO: string) => void;
  onBringBack: () => void;
  onToggleRemind: () => void;
  onMute: () => void;
}) {
  const [draft, setDraft] = useState(item.draft || '');
  const [chosen, setChosen] = useState<string | null>(null);
  const [copied, setCopied] = useState('');
  const [pdfDate, setPdfDate] = useState(item.dueAt && item.dueAt.length === 10 ? item.dueAt : '');
  const [pdfMsg, setPdfMsg] = useState('');
  const replies = item.suggestions?.length ? item.suggestions.slice(0, 3) : [defaultReply[item.kind]];
  const date = item.sentAt || item.receivedAt;
  const contextText = [
    `Subject: ${item.subject || '(No subject)'}`,
    `From: ${item.sender || 'Unavailable'}`,
    item.decisionSummary || item.summary ? `Summary: ${item.decisionSummary || item.summary}` : '',
  ].filter(Boolean).join('\n');
  const snoozed = isSnoozedNow(item, Date.now());
  const hasPdf = (item.attachments || []).some(
    (a) => a.mimeType === 'application/pdf' || /\.pdf$/i.test(a.filename),
  );

  const chooseReply = (label: string) => {
    vibrate(10);
    setChosen(label);
    setCopied('');
    const firstName = (item.sender || '').trim().split(/\s+/)[0] || 'there';
    const generated = [
      `Hi ${firstName},`,
      '',
      label === defaultReply[item.kind] ? 'Thanks for your email — I am writing to follow up on this.' : `${label}.`,
      item.subject ? `Regarding: ${item.subject}` : '',
      '',
      'Thanks again,',
      '',
    ].filter((line, i, arr) => line !== '' || arr[i - 1] !== '').join('\n');
    setDraft(generated);
    onUpdate({ draft: generated });
  };

  const copyText = async (text: string, done: string) => {
    vibrate(8);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(done);
    } catch {
      setCopied('Copy failed — select the text manually.');
    }
  };

  const makePdfDeadline = () => {
    vibrate(10);
    if (!pdfDate) { setPdfMsg('Pick a date first.'); return; }
    onUpdate({ dueAt: pdfDate, kind: 'deadline', remindAt: '' });
    setPdfMsg(`Deadline set for ${dateLabel(pdfDate, item.timezone, true)}.`);
  };

  return (
    <main className={`page detail ${rootClass.split(' ').slice(1).join(' ')}`}>
      <button className="back" type="button" aria-label="Back to inbox digest" onClick={() => { vibrate(8); onBack(); }}>
        <ButtonGlyph name="back" />
      </button>
      <button className="delete-item" type="button" aria-label={`Delete ${messageTitle(item)} from digest`} title="Delete from digest" onClick={() => { vibrate([10, 30, 10]); onDelete(); }}>
        <ButtonGlyph name="trash" />
      </button>
      <div className="email-scroll" role="region" aria-labelledby="email-title" tabIndex={0}>
        <article className="email-reading">
          <span className="priority-tag" data-priority={priorityLabel(item)}>{priorityLabel(item)}</span>
          <h1 id="email-title">{messageTitle(item)}</h1>
          <p className="decision-summary">{item.decisionSummary || item.summary || item.reason || item.subject}</p>

          <div className="detail-actions" role="group" aria-label="Item actions">
            <button type="button" className={`mini-pill alt${item.pinned ? ' is-set' : ''}`} aria-pressed={item.pinned} onClick={() => { vibrate(8); onTogglePin(); }}>
              {item.pinned ? 'Pinned — tap to unpin' : 'Pin'}
            </button>
            {item.dueAt && (
              <button type="button" className={`mini-pill alt${item.remindAt ? ' is-set' : ''}`} aria-pressed={!!item.remindAt} onClick={() => { vibrate(8); onToggleRemind(); }}>
                {item.remindAt ? `Remind set · ${dateLabel(item.remindAt, item.timezone)}` : 'Remind day before'}
              </button>
            )}
            <button type="button" className="mini-pill alt" onClick={() => { vibrate([8, 30, 8]); onMute(); onBack(); }}>
              Mute sender
            </button>
          </div>
          {!item.reviewed && (
            <div className="detail-actions" role="group" aria-label="Snooze">
              <span className="action-label">Snooze:</span>
              <button type="button" className="mini-pill alt" onClick={() => { onSnooze(snoozeISO(1)); onBack(); }}>Tomorrow</button>
              <button type="button" className="mini-pill alt" onClick={() => { onSnooze(snoozeISO(2)); onBack(); }}>In 2 days</button>
              <button type="button" className="mini-pill alt" onClick={() => { onSnooze(snoozeISO(7)); onBack(); }}>Next week</button>
            </div>
          )}
          {snoozed && (
            <p className="due-line" role="status">
              Snoozed until {dateLabel(item.snoozeUntil, item.timezone, true)}. Back in your inbox then, or{' '}
              <button type="button" className="text-link" onClick={() => { vibrate(8); onBringBack(); }}>Bring back now</button>
            </p>
          )}
          {item.dueAt && (
            <p className="due-line">Due {dateLabel(item.dueAt, item.timezone, true)}</p>
          )}

          <section className="original-copy" aria-labelledby="original-title">
            <h2 id="original-title" className="mail-heading"><ButtonGlyph name="mail" />Original email</h2>
            <dl className="mail-fields">
              <div><dt>from:</dt><dd>{item.sender || 'Unavailable'}</dd></div>
              <div><dt>to:</dt><dd>{item.to || 'Unavailable'}</dd></div>
              <div><dt>date:</dt><dd>{date ? <time dateTime={date}>{dateLabel(date, item.timezone, true)}</time> : 'Unavailable'}</dd></div>
              <div><dt>subject:</dt><dd>{item.subject || '(No subject)'}</dd></div>
              <div><dt>account:</dt><dd>{accountEmail || 'Unknown account'}</dd></div>
            </dl>
            <p>{item.body || 'The original email text is unavailable here.'}</p>
            {item.sourceURL && /^https:\/\//i.test(item.sourceURL) && (
              <a href={item.sourceURL} target="_blank" rel="noreferrer">{item.sourceURL.includes('mail.google.com') ? 'Open in Gmail' : 'Open in mail'}</a>
            )}
          </section>

          {(item.attachments || []).length > 0 && (
            <section className="original-copy attachments" aria-labelledby="attachments-title">
              <h2 id="attachments-title" className="mail-heading"><ButtonGlyph name="mail" />Attachments</h2>
              <ul className="attach-list">
                {item.attachments.map((a, i) => (
                  <li key={`${a.filename}-${i}`}>
                    <span>{a.filename}</span>
                    <small>{a.mimeType}{a.size ? ` · ${(a.size / 1024).toFixed(0)} KB` : ''}</small>
                  </li>
                ))}
              </ul>
              {hasPdf && (
                <div className="pdf-deadline">
                  <label>
                    Deadline from the PDF
                    <input type="date" value={pdfDate} onChange={(e) => { setPdfDate(e.target.value); setPdfMsg(''); }} aria-label="Deadline date from PDF attachment" />
                  </label>
                  <button type="button" className="mini-pill alt" onClick={makePdfDeadline}>Make deadline</button>
                  {pdfMsg && <small role="status">{pdfMsg}</small>}
                </div>
              )}
            </section>
          )}
        </article>

        <footer className="action-panel">
          {!item.reviewed && (
            <>
              <div className="reply-options" role="group" aria-label="Reply options">
                {replies.map((label, index) => (
                  <button key={label} type="button" className={chosen === label ? 'is-chosen' : ''} onClick={() => chooseReply(label)}>
                    <span className="action-number">{index + 1}</span><span>{label}</span>
                  </button>
                ))}
              </div>
              {chosen && (
                <div className="draft-box">
                  <label htmlFor="draft-text">Draft — edit, then copy</label>
                  <textarea id="draft-text" value={draft} rows={6} onChange={(e) => { setDraft(e.target.value); onUpdate({ draft: e.target.value }); }} />
                  <button type="button" className="mini-pill" onClick={() => copyText(draft, 'Draft copied.')}>Copy draft</button>
                  {copied && <small role="status">{copied}</small>}
                </div>
              )}
            </>
          )}
          <div className="decision-footer">
            <button type="button" onClick={() => { vibrate(10); onUpdate({ reviewed: !item.reviewed }); onBack(); }}>
              {item.reviewed ? 'Restore' : 'Dismiss'}
            </button>
            <button type="button" onClick={() => copyText(contextText, 'Copied — paste it in your chat.')}>
              Discuss in chat
            </button>
          </div>
          {copied && !chosen && <small role="status" className="panel-note">{copied}</small>}
        </footer>
      </div>
    </main>
  );
}

export default function App() {
  const [user, setUser] = useState<SignedInUser | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const me = await account.get();
        if (cancelled) return;
        setUser({ id: me.$id, email: (me.email || '').toLowerCase() });
        setChecking(false);
      } catch {
        if (!cancelled) window.location.replace('/auth');
      }
    })();
    return () => { cancelled = true; };
  }, []);

  if (checking || !user) {
    return (
      <main className="app-root effect-default theme-default">
        <div className="web-layout">
          <section className="page index" aria-label="Inbox digest">
            <div className="inbox-board">
              <section className="empty-inbox" data-phase="loading">
                <div role="status">
                  <span className="empty-envelope" aria-hidden="true" />
                  <h2>Loading your inbox…</h2>
                  <p>Checking your sign-in.</p>
                </div>
              </section>
            </div>
          </section>
        </div>
      </main>
    );
  }

  return <Digest key={user.id} user={user} />;
}
