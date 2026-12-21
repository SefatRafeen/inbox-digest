import React, { useEffect, useRef, useState } from 'react';
import type { Models } from 'appwrite';
import { account, createSessionFromOAuthSuccess, signInWithGoogle, signOut } from './lib/appwrite';

type User = Models.User<Models.Preferences>;

export function GoogleIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M15.7034 7.91133C14.7554 7.02509 13.4903 6.54228 12.1813 6.56212C9.78605 6.56212 7.75176 8.14611 7.02642 10.279V10.2791C6.64183 11.3968 6.64183 12.6071 7.02642 13.7249H7.02979C7.75849 15.8545 9.78941 17.4385 12.1847 17.4385C13.4211 17.4385 14.4826 17.1285 15.3053 16.5809V16.5787C16.2735 15.9504 16.9348 14.9616 17.1406 13.8439H12.1813V10.3783H20.8414C20.9494 10.9802 21 11.5952 21 12.207C21 14.9443 20.002 17.2586 18.2655 18.826L18.2673 18.8274C16.7458 20.203 14.6576 21 12.1813 21C8.70985 21 5.53527 19.082 3.97666 16.043V16.043C2.67445 13.5 2.67445 10.5039 3.97666 7.96096H3.97668L3.97666 7.96094C5.53527 4.9186 8.70985 3.00061 12.1813 3.00061C14.4619 2.97415 16.6649 3.8141 18.3247 5.34188L15.7034 7.91133Z"
        fill="#C4C6D7"
      />
    </svg>
  );
}

function AuthShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="auth-page">
      <section className="auth-card" aria-label={title}>
        <p className="auth-eyebrow">Inbox Digest</p>
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  );
}

export function AuthPage() {
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await account.get();
        if (!cancelled) window.location.replace('/dashboard');
      } catch {
        if (!cancelled) setChecking(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const onSignIn = async () => {
    setError('');
    setBusy(true);
    try {
      // Navigates the browser to Google/Appwrite; page may not return here.
      await signInWithGoogle();
    } catch {
      setBusy(false);
      setError('Could not start Google sign-in. Please try again.');
    }
  };

  if (checking) {
    return (
      <AuthShell title="Sign in">
        <p className="auth-muted" role="status">Checking your session…</p>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Welcome to Inbox Digest">
      <p className="auth-muted">Sign in to continue to your dashboard.</p>
      {error && (
        <p className="auth-error" role="alert">{error}</p>
      )}
      <button type="button" className="google-btn" onClick={onSignIn} disabled={busy}>
        <GoogleIcon />
        <span>Sign in with Google</span>
      </button>
      <p className="auth-note">
        This sign-in handles your identity. Reading your Gmail inbox still uses the
        digest&rsquo;s Connect Gmail flow on the home page.
      </p>
      <p className="auth-links">
        <a href="/">Back to Inbox Digest</a>
      </p>
    </AuthShell>
  );
}

export function AuthSuccessPage() {
  const ran = useRef(false);
  const [message, setMessage] = useState('Finishing sign-in…');

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    let cancelled = false;
    (async () => {
      try {
        // If a session already exists (e.g. double effect / refresh), go straight on.
        try {
          await account.get();
          if (!cancelled) window.location.replace('/dashboard');
          return;
        } catch {
          // No session yet — fall through to creating one from the redirect params.
        }
        await createSessionFromOAuthSuccess();
        if (!cancelled) window.location.replace('/dashboard');
      } catch {
        if (!cancelled) {
          setMessage('Sign-in could not be completed.');
          window.location.replace('/auth/failure');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <AuthShell title="Signing you in">
      <p className="auth-muted" role="status">{message}</p>
    </AuthShell>
  );
}

export function AuthFailurePage() {
  return (
    <AuthShell title="Sign-in failed">
      <p className="auth-error" role="alert">
        Something went wrong while signing in with Google. Please go back and try again.
      </p>
      <p className="auth-links">
        <a href="/auth">Back to sign-in</a>
        {' · '}
        <a href="/">Back to Inbox Digest</a>
      </p>
    </AuthShell>
  );
}

export function DashboardPage() {
  const [user, setUser] = useState<User | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const me = await account.get();
        if (!cancelled) setUser(me);
      } catch {
        if (!cancelled) window.location.replace('/auth');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const onSignOut = async () => {
    setError('');
    setSigningOut(true);
    try {
      await signOut();
      window.location.assign('/auth');
    } catch {
      setSigningOut(false);
      setError('Sign out failed. Please try again.');
    }
  };

  if (!user) {
    return (
      <AuthShell title="Dashboard">
        <p className="auth-muted" role="status">Loading your dashboard…</p>
      </AuthShell>
    );
  }

  const displayName = user.name?.trim() ? user.name : user.email;

  return (
    <AuthShell title="Dashboard">
      <p className="auth-user-name">{displayName}</p>
      {user.email && displayName !== user.email && (
        <p className="auth-muted">{user.email}</p>
      )}
      {error && (
        <p className="auth-error" role="alert">{error}</p>
      )}
      <div className="auth-actions">
        <a className="auth-primary-link" href="/">Open Inbox Digest</a>
        <button type="button" className="auth-secondary-btn" onClick={onSignOut} disabled={signingOut}>
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
      <p className="auth-note">
        You are signed in with Appwrite. To read mail, use Connect Gmail in the digest —
        that step asks Google for read-only Gmail access separately.
      </p>
    </AuthShell>
  );
}
