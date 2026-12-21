import React from 'react';

const PATHS: Record<string, React.ReactNode> = {
  envelope: (<><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 7 8 6 8-6" /></>),
  mail: (<><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 7 8 6 8-6" /></>),
  briefcase: (<><rect x="3" y="8" width="18" height="12" rx="3" /><path d="M9 8V6a3 3 0 0 1 3-3v0a3 3 0 0 1 3 3v2" /><path d="M3 13h18" /></>),
  calendar: (<><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></>),
  clock: (<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
  bell: (<><path d="M6 16v-5a6 6 0 1 1 12 0v5l1.5 3h-15L6 16Z" /><path d="M10 21a2 2 0 0 0 4 0" /></>),
  package: (<><path d="M12 3 4 7v10l8 4 8-4V7l-8-4Z" /><path d="M4 7l8 4 8-4M12 11v10" /></>),
  box: (<><path d="M12 3 4 7v10l8 4 8-4V7l-8-4Z" /><path d="M4 7l8 4 8-4M12 11v10" /></>),
  star: (<path d="m12 4 2.4 5.3 5.8.6-4.3 3.9 1.2 5.7L12 16.7l-5.1 2.8 1.2-5.7L3.8 9.9l5.8-.6L12 4Z" />),
  'check-circle': (<><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></>),
  'circle-stop': (<><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5h5v5h-5z" /></>),
  pause: (<><circle cx="12" cy="12" r="9" /><path d="M10 9v6M14 9v6" /></>),
  warning: (<><path d="M12 4 3 20h18L12 4Z" /><path d="M12 10v4m0 3v.1" /></>),
  alert: (<><path d="M12 4 3 20h18L12 4Z" /><path d="M12 10v4m0 3v.1" /></>),
  users: (<><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" /><path d="M16 5.5a3.5 3.5 0 0 1 0 6.6M18.5 14.8c1.7.8 2.5 2.4 2.5 5.2" /></>),
  file: (<><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4" /></>),
  money: (<><circle cx="12" cy="12" r="9" /><path d="M12 7v10M15 9.5c-.6-1-1.7-1.5-3-1.5-1.7 0-3 .9-3 2.1 0 2.9 6 1.7 6 4.3 0 1.2-1.3 2.1-3 2.1-1.4 0-2.6-.6-3.2-1.6" /></>),
  truck: (<><path d="M3 6h11v10H3zM14 10h4l3 3v3h-7z" /><circle cx="7" cy="18" r="1.8" /><circle cx="17" cy="18" r="1.8" /></>),
  heart: (<path d="M12 20S3 14.7 3 8.5C3 3 9.5 2.4 12 6.9 14.5 2.4 21 3 21 8.5 21 14.7 12 20 12 20Z" />),
  spinner: (<><circle cx="12" cy="12" r="9" strokeDasharray="42 14" /><path d="M12 3a9 9 0 0 1 9 9" /></>),
  pin: (<><path d="M9 4h6l-1 6.5 3 3.5H7l3-3.5L9 4Z" /><path d="M12 14v7" /></>),
  'arrow-clockwise': (<><path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 3v5h-5" /></>),
  trash: (<><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m3 0-1 13H7L6 7m4 4v6m4-6v6" /></>),
};

export function DigestIcon({ icon, size = 20 }: { icon?: string; size?: number }) {
  const key = (icon || 'envelope').toLowerCase().trim();
  const glyph = PATHS[key] || PATHS.envelope;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#111111" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {glyph}
    </svg>
  );
}

export function ButtonGlyph({ name }: { name: 'back' | 'mail' | 'trash' }) {
  if (name === 'back') return (<svg className="button-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15.25 5.5-6.5 6.5 6.5 6.5" /></svg>);
  if (name === 'trash') return (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m3 0-1 13H7L6 7m4 4v6m4-6v6" /></svg>);
  return (<svg className="button-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 7 8 6 8-6" /></svg>);
}

export function GearIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#111111" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34 1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87 1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z" />
    </svg>
  );
}
