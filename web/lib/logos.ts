/**
 * Team logo helper. No club crests: `TeamLogo` shows a coloured initial.
 */

/**
 * DISABLED — returns null for every team, so `TeamLogo` renders its initials
 * tile instead.
 *
 * This used to hotlink crests from another site. Two problems, either one
 * sufficient on its own:
 *
 *  1. No licence: it was an undocumented path, not an agreed feed.
 *  2. Club crests are registered trademarks regardless of who hosts the image.
 *
 * BankerAI charges ₦1,500–₦10,000/month, which makes this commercial use of
 * third-party marks with no agreement — a materially different position from
 * editorial use. The initials fallback already existed and costs nothing.
 */
export function logoUrl(_teamName: string): string | null {
  return null;
}

// Deterministic accent colour based on team name (used for fallback tiles).
const PALETTE = [
  "#3B82F6", "#EF4444", "#10B981", "#F59E0B", "#8B5CF6",
  "#EC4899", "#14B8A6", "#F97316", "#6366F1", "#84CC16",
];
export function teamAccent(teamName: string): string {
  let h = 0;
  for (let i = 0; i < teamName.length; i++) h = (h * 31 + teamName.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function teamInitials(teamName: string): string {
  const parts = teamName.split(/\s+/);
  if (parts.length === 1) return teamName.slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
