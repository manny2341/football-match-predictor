import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { BankerPick } from "@/lib/serverApi";
import { bankerPct, bankerSelection } from "@/lib/banker";

/**
 * One row naming today's Banker of the Day, linking to /banker-of-the-day.
 * Pure render, no hooks, so the client homepage can use it too.
 *
 * Search Console, 28 days to 16 Dec 2026: "banker of the day" drew 200
 * impressions at position 26 and the page sat at 21.6, while the only link to
 * it anywhere on the site was in the footer. The banker is chosen from the
 * free published picks, so showing it here gives nothing paid away.
 *
 * Renders nothing when there is no banker today: the page itself explains
 * that, and a teaser saying "no banker" would only be noise.
 */
const STATUS: Record<BankerPick["result"], string> = {
  won: "Won", lost: "Lost", void: "Void", pending: "",
};

export function BankerTeaser({ banker, className = "" }: { banker: BankerPick | null | undefined; className?: string }) {
  if (!banker) return null;
  const status = STATUS[banker.result];
  return (
    <Link
      href="/banker-of-the-day"
      className={`flex min-h-14 items-center gap-3 rounded-ds-md border border-ds-accent/40 bg-ds-accent/5 px-3 py-2 transition-colors hover:border-ds-accent hover:bg-ds-hover ${className}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-ds-xs font-bold uppercase tracking-widest text-ds-accent">
          Banker of the Day
        </span>
        <span className="block break-words text-ds-sm font-semibold leading-snug text-ink-primary">
          {bankerSelection(banker)} · {banker.home_display} vs {banker.away_display}
        </span>
      </span>
      <span className="shrink-0 text-ds-sm font-bold tabular-nums text-ink-primary">
        {status ? `${status}${banker.score ? ` ${banker.score}` : ""}` : bankerPct(banker.pick_prob)}
      </span>
      <ChevronRight size={16} aria-hidden="true" className="-ml-1 shrink-0 text-ink-tertiary" />
    </Link>
  );
}
