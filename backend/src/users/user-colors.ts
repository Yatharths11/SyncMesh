/**
 * Collaborator palette. Muted enough to sit on both the light and dark editor
 * surfaces, distinct enough to tell two carets apart at a glance.
 */
export const COLLABORATOR_COLORS = [
  '#C2410C', // burnt orange
  '#0F766E', // deep teal
  '#7C3AED', // violet
  '#B45309', // amber
  '#BE185D', // raspberry
  '#1D4ED8', // cobalt
  '#4D7C0F', // moss
  '#9F1239', // claret
] as const;

/** Deterministic: the same user gets the same colour on every device. */
export function colorForUserId(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  }
  return COLLABORATOR_COLORS[hash % COLLABORATOR_COLORS.length];
}
