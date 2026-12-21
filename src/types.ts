export type LookupStatus = 'idle' | 'loading' | 'ready' | 'connection-needed' | 'error';
export type UiEffect = 'default' | 'current' | 'cute-apple' | 'samsung';
export type ThemeId =
  | 'default' | 'ocean' | 'sunset' | 'forest' | 'rose' | 'lavender' | 'midnight'
  | 'honey' | 'coral' | 'mint' | 'lemon' | 'grape' | 'lagoon' | 'blush';

export type EmailAccount = {
  id: string;
  email: string;
  label: string;
};

export type MessageKind = 'reply' | 'waiting' | 'deadline' | 'info';

export type AttachmentRef = {
  filename: string;
  mimeType: string;
  size: number;
};

export type Message = {
  id: string;
  kind: MessageKind;
  title?: string;
  icon?: string;
  to?: string;
  decisionSummary?: string;
  suggestions?: string[];
  dateKind?: 'deadline' | 'rsvp' | 'event';
  sender: string;
  subject: string;
  summary: string;
  body: string;
  sourceURL: string;
  receivedAt: string;
  sentAt: string;
  dueAt: string;
  timezone: string;
  priority: number;
  reason: string;
  draft: string;
  reviewed: boolean;
  removed: boolean;
  unread: boolean;
  pinned: boolean;
  /** ISO timestamp until which this item is snoozed; empty = not snoozed. */
  snoozeUntil: string;
  /** ISO timestamp of the day-before 9 AM reminder for dueAt; empty = none. */
  remindAt: string;
  attachments: AttachmentRef[];
  /** Local account id this item came from. Empty = unknown account (shows in All only). */
  sourceAccountId: string;
};

export type DigestState = {
  messages: Message[];
  accounts: EmailAccount[];
  selectedAccountIds: string[];
  /** Sender identities (email when available, else the sender string) the user muted. */
  mutedSenders: string[];
  uiEffect: UiEffect;
  themeId: ThemeId;
};
