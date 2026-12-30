const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "just now", "5 min ago", "3 h ago", "yesterday", "12 Mar". */
export function formatRelativeTime(at: number | string, now: number = Date.now()): string {
  const t = typeof at === 'string' ? Date.parse(at) : at;
  const diff = Math.max(0, now - t);
  if (diff < 45_000) return 'just now';
  if (diff < HOUR) return `${Math.round(diff / MINUTE)} min ago`;
  if (diff < DAY) return `${Math.round(diff / HOUR)} h ago`;
  if (diff < 2 * DAY) return 'yesterday';
  const date = new Date(t);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/** For list rows: "Edited 5 min ago". */
export function editedLabel(at: string, now: number = Date.now()): string {
  const rel = formatRelativeTime(at, now);
  return rel === 'just now' ? 'Edited just now' : `Edited ${rel}`;
}
