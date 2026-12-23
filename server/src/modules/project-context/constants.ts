import type { UnusableReason } from '@devdigest/shared';

/** A longer document is listed and opened as "too large", without its text. */
export const MAX_DOCUMENT_CHARS = 50_000;

export const MAX_ATTACHMENTS = 20;

/** For save errors and the run log; the client translates the reason codes itself. */
export const REASON_TEXT: Record<UnusableReason, string> = {
  not_found: 'not found in the repository',
  too_large: 'longer than 50,000 characters',
  outside_folders: 'outside the search folders',
  link_or_outside: 'a link or a path that leads outside the repository',
  not_cloned: 'the repository has no local clone',
};
