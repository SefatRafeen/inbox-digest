import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DigestState, EmailAccount, Message, MessageKind } from './types';
import { THEME_IDS, THEME_META } from './themes';
import { dateLabel, defaultReply, itemAccountMatches, messageTitle, normalizeMessage, priorityLabel, vibrate } from './model';
import { useDigestState } from './store';
import { ButtonGlyph, DigestIcon, GearIcon } from './icons';
import {
  disconnectBackendAccount, fetchBackendDigest, fetchBackendStatus, startBackendConnect,
  type BackendDigest,
} from './gmail';

const EFFECTS = [
  { id: 'default' as const, name: 'Default', copy: 'Inbox as it is now — structure, design and colours' },
  { id: 'current' as const, name: 'Pop and Light', copy: 'Bold colours, strong borders, playful pop' },
  { id: 'cute-apple' as const, name: 'Lightish', copy: 'Compact rounded cards, crisp type, vivid accents' },
  { id: 'samsung' as const, name: 'Darkish', copy: 'One UI: rounded cards, bottom actions, spring motion' },
];

function InboxRows({ items, open, onDismiss }: { items: Message[]; open: (id: string) => void; onDismiss?: (id: string) => void }) {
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

export default function App() {
  const [state, setState] = useDigestState();
  const [settingsView, setSettingsView] = useState<'home' | 'accounts' | 'themes' | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [undoId, setUndoId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [panel, setPanel] = useState<'add' | 'import' | null>(null);
  const [newAccountEmail, setNewAccountEmail] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  // Backend Gmail connection: tokens live only on the server (encrypted in
  // Turso). Here we keep just the configured flag + connected emails from
  // /api/auth/status, plus per-account error strings for the rows.
  const [backendConfigured, setBackendConfigured] = useState<boolean | null>(null);
  const [backendMissing, setBackendMissing] = useState<string[]>([]);
  const [connectedEmails, setConnectedEmails] = useState<string[]>([]);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncErrors, setSyncErrors] = useState<Record<string, string>>({});
  const [showGmailSetup, setShowGmailSetup] = useState(true);

  const patch = (p: Partial<DigestState>) => setState((s) => ({ ...s, ...p }));
  const setMessages = (messages: Message[]) => patch({ messages });
  const updateMessage = (id: string, p: Partial<Message>) =>
    setMessages(state.messages.map((m) => (m.id === id ? { ...m, ...p } : m)));

  const dismiss = (id: string) => {
    if (!state.messages.some((m) => m.id === id && !m.removed)) { setFeedback('Could not dismiss this email.'); setUndoId(null); return; }
    updateMessage(id, { reviewed: true });
    setUndoId(id);
    setFeedback('Moved to Dismissed.');
  };
  const undoDismiss = () => {
    if (!undoId) return;
    updateMessage(undoId, { reviewed: false });
    setUndoId(null);
    setFeedback('Restored to inbox.');
  };

  const selectedIds = state.selectedAccountIds ?? [];
  const entries = useMemo(
    () => state.messages.filter((m) => !m.removed && itemAccountMatches(m, selectedIds))
      .slice()
      .sort((a, b) => a.priority - b.priority || (b.sentAt || b.receivedAt).localeCompare(a.sentAt || a.receivedAt) || a.subject.localeCompare(b.subject)),
    [state.messages, selectedIds.join(',')],
  );
  const pending = useMemo(() => entries.filter((m) => !m.reviewed), [entries]);
  const dismissed = useMemo(() => entries.filter((m) => m.reviewed), [entries]);
  const groups = (['Urgent', 'Important'] as const)
    .map((label) => ({ label, items: pending.filter((item) => priorityLabel(item) === label) }))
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
    const account = state.accounts.find((a) => a.id === id);
    const email = (account?.email || '').trim().toLowerCase();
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
  const addAccount = () => {
    const email = newAccountEmail.trim();
    if (!email.includes('@')) return;
    vibrate(10);
    const account: EmailAccount = { id: `local-${Date.now()}`, email, label: `Gmail · ${email}` };
    patch({ accounts: [...state.accounts, account] });
    setNewAccountEmail('');
  };

  const boundIdForEmail = (email: string, base: EmailAccount[]) => {
    const lower = email.trim().toLowerCase();
    const hit = base.find((a) => (a.email || '').trim().toLowerCase() === lower);
    if (hit) return hit.id;
    return `gmail-${lower.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`;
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
            ? { ...normalized, reviewed: old.reviewed, removed: old.removed, draft: old.draft || normalized.draft, decisionSummary: old.decisionSummary || normalized.decisionSummary, suggestions: old.suggestions?.length ? old.suggestions : normalized.suggestions }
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

  const loadBackendDigest = async () => {
    setSyncingAll(true);
    try {
      const payload = await fetchBackendDigest();
      applyDigestPayload(payload);
      const count = payload.items.length;
      setFeedback(`Gmail loaded — ${count} recent item${count === 1 ? '' : 's'}.`);
      return payload;
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : 'Refresh failed. Tap Connect Gmail again.');
      return null;
    } finally {
      setSyncingAll(false);
    }
  };

  const beginConnect = (account?: EmailAccount) => {
    vibrate(8);
    if (backendConfigured === false) {
      setShowGmailSetup(true);
      setSettingsView('accounts');
      setFeedback('Gmail backend is not configured yet — finish the one-time setup in Settings > Accounts, then tap Connect.');
      return;
    }
    startBackendConnect(account?.email);
  };

  const refreshAll = async () => {
    if (backendConfigured === false) {
      setShowGmailSetup(true);
      setSettingsView('accounts');
      setFeedback('Gmail backend is not configured yet — see Settings > Accounts for the one-time setup.');
      return;
    }
    if (!connectedEmails.length) {
      setFeedback('No Gmail is connected yet. Tap Connect Gmail first.');
      return;
    }
    vibrate(8);
    await loadBackendDigest();
  };

  const hasLiveConnection = connectedEmails.length > 0;
  const connectPrimary = () => beginConnect();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const status = await fetchBackendStatus();
        if (cancelled) return;
        setBackendConfigured(status.configured);
        setBackendMissing(status.missing || []);
        setConnectedEmails(status.connectedAccounts || []);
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
        }
        const params = new URLSearchParams(window.location.search);
        const connected = params.get('connected');
        const authError = params.get('auth_error');
        if (authError) {
          const messages: Record<string, string> = {
            backend_not_configured: 'Gmail backend is not configured yet — see Settings > Accounts for the one-time setup.',
            invalid_state: 'Sign-in expired before finishing. Tap Connect Gmail again.',
            missing_refresh_token: 'Google did not return a long-lived connection. Tap Connect Gmail again and allow access.',
            google_error: 'Google sign-in was cancelled or denied. Tap Connect Gmail to try again.',
            connect_failed: 'Gmail connection failed. Tap Connect Gmail again.',
            missing_code: 'Google sign-in did not finish. Tap Connect Gmail again.',
          };
          setFeedback(messages[authError] || 'Gmail connection failed. Tap Connect Gmail again.');
        }
        if (connected || status.connectedAccounts.length) {
          await loadBackendDigest();
        }
        if (cancelled) return;
        if ((connected || authError) && window.history.replaceState) {
          window.history.replaceState(null, '', window.location.pathname);
        }
      } catch {
        if (!cancelled) setBackendConfigured(false);
      }
    })();
    return () => { cancelled = true; };
    // Runs once on mount; helpers read the latest state through functional updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const allVisibleCount = state.messages.filter((m) => !m.removed).length;
  const filteredOut = allVisibleCount - entries.length;
  const phase: 'results' | 'clear' | 'filtered' | 'empty' = pending.length
    ? 'results'
    : filteredOut > 0
      ? 'filtered'
      : entries.length > 0
        ? 'clear'
        : 'empty';

  const statusCopy = {
    clear: { title: 'All clear', copy: 'Nothing in your recent inbox needs your attention.' },
    filtered: { title: 'No emails from selected accounts', copy: 'Nothing from the selected email accounts is in your digest right now.' },
    empty: { title: 'Connect your Gmail', copy: 'Sign in with Google and your recent important mail will load here, grouped Urgent / Important and sorted by time. Read-only Gmail access; the connection token stays encrypted on the server.' },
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
              <div className="add-import-bar">
                <button type="button" className="mini-pill" disabled={syncingAll} onClick={() => connectPrimary()}>
                  {syncingAll ? 'Loading…' : hasLiveConnection ? 'Connect another Gmail' : 'Connect Gmail'}
                </button>
                <button type="button" className="mini-pill alt" disabled={syncingAll} onClick={() => { vibrate(8); void refreshAll(); }}>Refresh</button>
              </div>
              <div className="secondary-links">
                <button type="button" className="text-link" onClick={() => { vibrate(6); setPanel('add'); }}>Add item manually</button>
                <span aria-hidden="true">·</span>
                <button type="button" className="text-link" onClick={() => { vibrate(6); setPanel('import'); }}>Import JSON</button>
              </div>
            </header>

            {phase !== 'results' && (
              <section className="empty-inbox" data-phase={phase}>
                <div role="status">
                  {phase === 'empty' && <span className="empty-envelope" aria-hidden="true" />}
                  <h2>{statusCopy[phase].title}</h2>
                  <p>{statusCopy[phase].copy}</p>
                  {phase === 'empty' && (
                    <>
                      <div className="empty-actions">
                        <button type="button" className="mini-pill" disabled={syncingAll} onClick={() => connectPrimary()}>
                          {syncingAll ? 'Loading…' : 'Connect Gmail'}
                        </button>
                      </div>
                      <div className="secondary-links centered">
                        <button type="button" className="text-link" onClick={() => setPanel('add')}>Add item manually</button>
                        <span aria-hidden="true">·</span>
                        <button type="button" className="text-link" onClick={() => setPanel('import')}>Import JSON</button>
                      </div>
                    </>
                  )}
                </div>
              </section>
            )}

            {groups.map(({ label, items }) => (
              <section key={label} aria-label={label} className="digest-group">
                <h2><span className="priority-tag" data-priority={label}>{label}</span><span className="group-count">{items.length}</span></h2>
                <InboxRows items={items} open={openDetail} onDismiss={dismiss} />
              </section>
            ))}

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
            pendingCount={pending.length}
            statusText={phase === 'empty' ? 'Connect Gmail to start' : phase === 'filtered' ? 'No emails here' : null}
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
                      <button
                        type="button"
                        className="account-connect"
                        disabled={syncingAll}
                        onClick={() => beginConnect(a)}
                        aria-label={`${connectedEmails.some((e) => e.toLowerCase() === (a.email || '').trim().toLowerCase()) ? 'Reconnect' : 'Connect'} ${a.email || a.label} with Gmail`}
                      >
                        {connectedEmails.some((e) => e.toLowerCase() === (a.email || '').trim().toLowerCase()) ? 'Reconnect' : 'Connect'}
                      </button>
                      <button type="button" className="account-remove" aria-label={`Remove ${a.email || a.label}`} title="Remove this local account label" onClick={() => removeAccount(a.id)}>×</button>
                    </div>
                  );
                })}
              </div>
              {state.accounts.length === 0 && <p className="accounts-note">No email accounts are added yet. Add one below, or stay on All.</p>}
              {state.accounts.map((a) => {
                const isConnected = connectedEmails.some((e) => e.toLowerCase() === (a.email || '').trim().toLowerCase());
                const err = syncErrors[a.id];
                if (!isConnected && !err) return null;
                return (
                  <p key={a.id} className={`sync-status${err ? ' is-error' : ''}`} role="status">
                    {a.email || a.label}: {err || 'Connected — tap Refresh in the digest to reload. Reconnect only if Google asks.'}
                  </p>
                );
              })}
              <p className="accounts-note">Selecting one or more emails shows only those accounts&apos; items — hidden, not deleted. Unchecking the last selected email returns to All. Items with no source account show in All only. Tap Connect on a row and Google’s sign-in page opens; after you approve read-only access, the digest reloads with that Gmail’s recent mail.</p>
              <div className="gmail-setup">
                <div className="gmail-setup-head">
                  <strong>Gmail connection{backendConfigured === false ? ' (one-time setup)' : ''}</strong>
                  {backendConfigured === false && (
                    <button type="button" className="text-link" onClick={() => setShowGmailSetup((v) => !v)} aria-expanded={showGmailSetup}>
                      {showGmailSetup ? 'Hide steps' : 'Show steps'}
                    </button>
                  )}
                </div>
                {backendConfigured === false && showGmailSetup && (
                  <div className="gmail-setup-body">
                    <p>The server backend is not configured yet, so Connect cannot reach Google. This is a one-time owner setup (about 10 minutes, free). Secret values go <strong>only</strong> into the Vercel dashboard — never into chat or this repo:</p>
                    <ol>
                      <li><strong>Turso token store:</strong> create a free database at <a href="https://turso.tech" target="_blank" rel="noreferrer">turso.tech</a>, then copy its URL and create an auth token for it.</li>
                      <li><a href="https://console.cloud.google.com/apis/library/gmail.googleapis.com" target="_blank" rel="noreferrer">Enable the Gmail API</a> in Google Cloud, then set the OAuth consent screen to External with scope <code>gmail.readonly</code>. If it stays in Testing mode, add your Gmail addresses as test users.</li>
                      <li>Credentials → Create OAuth client ID → Web application. Authorized JavaScript origin: <code>https://inbox-digest-wheat.vercel.app</code>. Authorized redirect URI: <code>https://inbox-digest-wheat.vercel.app/api/auth/callback</code>.</li>
                      <li>Generate two server keys on your own machine, for example with <code>openssl rand -hex 32</code> twice: one for <code>TOKEN_ENCRYPTION_KEY</code>, one for <code>SESSION_SECRET</code>.</li>
                      <li>In Vercel: Project → Settings → Environment Variables → Production. Add <code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code>, <code>TOKEN_ENCRYPTION_KEY</code>, <code>SESSION_SECRET</code>, <code>TURSO_DATABASE_URL</code> and <code>TURSO_AUTH_TOKEN</code>, then redeploy.</li>
                    </ol>
                    {backendMissing.length > 0 && (
                      <p>Still missing on the server: {backendMissing.map((name) => <code key={name}>{name}</code>).reduce((acc: React.ReactNode, el, idx) => (idx === 0 ? el : <>{acc}, {el}</>), null)}.</p>
                    )}
                  </div>
                )}
                {backendConfigured === true && (
                  <p className="gmail-setup-note">Backend configured. Tap Connect on an account row (or Connect Gmail) — Google’s sign-in page opens, and after you approve read-only access the digest loads automatically.</p>
                )}
                {backendConfigured === null && (
                  <p className="gmail-setup-note">Checking the Gmail backend…</p>
                )}
                <small className="gmail-setup-note">How it works: Google’s hosted sign-in page → the server exchanges the code for a refresh token → the token is stored encrypted (AES-256-GCM) in Turso → mail loads with that token, so there is no hourly reconnect. Removing an account deletes its stored token. If the Google consent app stays in Testing mode, Google expires refresh tokens after 7 days, so reconnect about once a week; publishing the consent screen avoids that. A work/school Workspace mail may be blocked by organisation policy; personal Gmail works.</small>
              </div>
              <div className="add-account-row">
                <input type="email" value={newAccountEmail} onChange={(e) => setNewAccountEmail(e.target.value)} placeholder="you@example.com" aria-label="New account email" />
                <button type="button" className="mini-pill" onClick={addAccount}>Add account</button>
              </div>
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

      {panel && (
        <AddImportPanel
          mode={panel}
          accounts={state.accounts}
          defaultAccountId={selectedIds[0] || state.accounts[0]?.id || ''}
          onClose={() => setPanel(null)}
          onAdd={(msg) => { setMessages([...state.messages, msg]); vibrate([10, 40, 10]); setPanel(null); setFeedback('Added to inbox.'); }}
          onImport={(msgs) => {
            const existing = new Set(state.messages.map((m) => m.id));
            const fresh = msgs.filter((m) => !existing.has(m.id));
            setMessages([...state.messages, ...fresh]);
            vibrate([10, 40, 10]);
            setPanel(null);
            setFeedback(`Imported ${fresh.length} item${fresh.length === 1 ? '' : 's'}.`);
          }}
          onExport={() => exportJson(state)}
          onClearAll={() => { setMessages([]); setDetailId(null); }}
          confirmClear={confirmClear}
          setConfirmClear={setConfirmClear}
        />
      )}
    </main>
  );
}

function exportJson(state: DigestState) {
  const blob = new Blob([JSON.stringify({ messages: state.messages, accounts: state.accounts, selectedAccountIds: state.selectedAccountIds, uiEffect: state.uiEffect, themeId: state.themeId }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'inbox-digest-export.json';
  a.click();
  URL.revokeObjectURL(url);
}

function DetailView({ item, accountEmail, rootClass, onBack, onUpdate, onDelete }: {
  item: Message;
  accountEmail?: string;
  rootClass: string;
  onBack: () => void;
  onUpdate: (p: Partial<Message>) => void;
  onDelete: () => void;
}) {
  const [draft, setDraft] = useState(item.draft || '');
  const [chosen, setChosen] = useState<string | null>(null);
  const [copied, setCopied] = useState('');
  const replies = item.suggestions?.length ? item.suggestions.slice(0, 3) : [defaultReply[item.kind]];
  const date = item.sentAt || item.receivedAt;
  const contextText = [
    `Subject: ${item.subject || '(No subject)'}`,
    `From: ${item.sender || 'Unavailable'}`,
    item.decisionSummary || item.summary ? `Summary: ${item.decisionSummary || item.summary}` : '',
  ].filter(Boolean).join('\n');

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

function AddImportPanel({
  mode, accounts, defaultAccountId, onClose, onAdd, onImport, onExport, onClearAll, confirmClear, setConfirmClear,
}: {
  mode: 'add' | 'import';
  accounts: EmailAccount[];
  defaultAccountId: string;
  onClose: () => void;
  onAdd: (m: Message) => void;
  onImport: (m: Message[]) => void;
  onExport: () => void;
  onClearAll: () => void;
  confirmClear: boolean;
  setConfirmClear: (v: boolean) => void;
}) {
  const [tab, setTab] = useState<'add' | 'import'>(mode);
  const [form, setForm] = useState({
    title: '', sender: '', subject: '', kind: 'reply' as MessageKind, priority: '5',
    reason: '', summary: '', body: '', sourceURL: '', dueAt: '', sourceAccountId: defaultAccountId,
  });
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState('');
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submitAdd = () => {
    const msg = normalizeMessage({
      id: `local-${Date.now()}`,
      kind: form.kind,
      title: form.title || undefined,
      sender: form.sender,
      subject: form.subject || form.title,
      summary: form.summary,
      body: form.body,
      reason: form.reason,
      sourceURL: form.sourceURL,
      dueAt: form.dueAt || '',
      priority: Number(form.priority) || 5,
      sentAt: new Date().toISOString(),
      receivedAt: new Date().toISOString(),
      sourceAccountId: form.sourceAccountId,
      icon: form.kind === 'deadline' ? 'calendar' : form.kind === 'waiting' ? 'clock' : 'envelope',
    });
    if (!msg) { setImportError('Sender or subject is required.'); return; }
    vibrate(10);
    onAdd(msg);
  };

  const submitImport = () => {
    try {
      const parsed = JSON.parse(importText) as unknown;
      const rows: unknown[] = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { messages?: unknown }).messages)
          ? (parsed as { messages: unknown[] }).messages
          : parsed && typeof parsed === 'object'
            ? [parsed]
            : [];
      const msgs = rows.map((r) => normalizeMessage(r, defaultAccountId)).filter((m): m is Message => !!m);
      if (!msgs.length) { setImportError('No valid items found. Each item needs at least a sender or a subject.'); return; }
      onImport(msgs);
    } catch {
      setImportError('That is not valid JSON. Paste an array of items, or a file exported from this app.');
    }
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setImportText(await file.text());
    setImportError('');
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="settings-wrap" role="dialog" aria-modal="true" aria-label={tab === 'add' ? 'Add item' : 'Import JSON'}>
        <div className="form-header">
          <div className="settings-title-row"><h2>{tab === 'add' ? 'Add item' : 'Import JSON'}</h2></div>
          <button type="button" className="close-button" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="panel-tabs" role="tablist" aria-label="Add or import">
          <button type="button" role="tab" aria-selected={tab === 'add'} className={tab === 'add' ? 'is-active' : ''} onClick={() => setTab('add')}>Add item</button>
          <button type="button" role="tab" aria-selected={tab === 'import'} className={tab === 'import' ? 'is-active' : ''} onClick={() => setTab('import')}>Import JSON</button>
        </div>

        {tab === 'add' ? (
          <form className="add-form" onSubmit={(e) => { e.preventDefault(); submitAdd(); }}>
            <label>Action title<input value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Reply about the meeting notes" /></label>
            <label>Sender<input value={form.sender} onChange={(e) => set('sender', e.target.value)} placeholder="Name or email" /></label>
            <label>Subject<input value={form.subject} onChange={(e) => set('subject', e.target.value)} placeholder="Original subject (optional)" /></label>
            <div className="form-row">
              <label>Kind
                <select value={form.kind} onChange={(e) => set('kind', e.target.value)}>
                  <option value="reply">Needs reply</option>
                  <option value="waiting">Follow up</option>
                  <option value="deadline">Date / deadline</option>
                  <option value="info">Good to know</option>
                </select>
              </label>
              <label>Priority
                <select value={form.priority} onChange={(e) => set('priority', e.target.value)}>
                  <option value="1">Urgent</option>
                  <option value="5">Important</option>
                </select>
              </label>
            </div>
            <label>Next step / reason<input value={form.reason} onChange={(e) => set('reason', e.target.value)} placeholder="One-line next step or deadline" /></label>
            <label>Summary<textarea value={form.summary} onChange={(e) => set('summary', e.target.value)} rows={3} placeholder="Short preview shown in the email detail" /></label>
            <label>Original email body<textarea value={form.body} onChange={(e) => set('body', e.target.value)} rows={5} placeholder="Paste the email text (optional)" /></label>
            <div className="form-row">
              <label>Due date<input type="date" value={form.dueAt} onChange={(e) => set('dueAt', e.target.value)} /></label>
              <label>Source account
                <select value={form.sourceAccountId} onChange={(e) => set('sourceAccountId', e.target.value)}>
                  <option value="">Unknown account</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.email || a.label}</option>)}
                </select>
              </label>
            </div>
            <label>Mail link (https, optional)<input value={form.sourceURL} onChange={(e) => set('sourceURL', e.target.value)} placeholder="https://…" /></label>
            {importError && <p className="form-error" role="alert">{importError}</p>}
            <button type="submit" className="mini-pill form-submit">Add to inbox</button>
          </form>
        ) : (
          <div className="add-form">
            <p className="accounts-note">Paste a JSON array of digest items (same fields as an export), or load an exported .json file. Items keep their sourceAccountId when present; otherwise they use the first/selected account. Everything stays in this browser.</p>
            <label>JSON<input type="file" accept=".json,application/json" onChange={(e) => void readFile(e.target.files?.[0])} /></label>
            <label>Or paste JSON<textarea value={importText} onChange={(e) => { setImportText(e.target.value); setImportError(''); }} rows={8} placeholder={'[{"sender":"…","subject":"…","summary":"…","priority":1}]'} /></label>
            {importError && <p className="form-error" role="alert">{importError}</p>}
            <button type="button" className="mini-pill form-submit" onClick={submitImport}>Import items</button>
            <div className="panel-tools">
              <button type="button" className="mini-pill alt" onClick={onExport}>Export my digest JSON</button>
              <button
                type="button"
                className="mini-pill danger"
                onClick={() => { if (confirmClear) { onClearAll(); setConfirmClear(false); onClose(); } else { setConfirmClear(true); window.setTimeout(() => setConfirmClear(false), 3000); } }}
              >
                {confirmClear ? 'Tap again to clear all' : 'Clear all items'}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
