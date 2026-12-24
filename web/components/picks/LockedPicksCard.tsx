"use client";

import Link from "next/link";
import { Lock } from "lucide-react";
import type { UpgradePreview } from "@/lib/api";
import { formatNaira, planFrom, weekPassFrom, type PricingSnapshot } from "@/lib/pricing";
import { KickoffTime } from "@/components/KickoffTime";
import { pickKickoff } from "@/lib/kickoffTime";
import { lagosDay, trackUpgradeClick } from "@/lib/upgradeCta";

/**
 * The free reader's paywall on /picks, built from what Silver is actually
 * served today (GET /picks upgrade_preview).
 *
 * It replaced "7 more picks unlocked with Silver": a number with nothing
 * behind it, shown only once all three free picks were on screen. This one
 * names the matches a member has a pick on, so the reader can see their own
 * league's game sitting behind the lock. The selection, chance and odds are
 * never sent to the browser, so they cannot be shown here or read from the
 * page source.
 */
export function LockedPicksCard({
  preview, freeLimit, pricing, email,
}: {
  preview: UpgradePreview;
  freeLimit: number;
  pricing: PricingSnapshot;
  email?: string | null;
}) {
  const silver = planFrom(pricing, "silver");
  const priced = pricing.available !== false;
  const week = weekPassFrom(pricing, "silver");
  const dayLabel = labelForDay(preview.day);
  const more = preview.slate_picks - preview.day_picks;

  return (
    <section
      aria-labelledby="locked-picks-heading"
      data-locked-picks
      className="rounded-3xl border-2 border-ng-green/40 bg-gradient-glow p-5 sm:p-6 space-y-4 animate-slide-up"
    >
      <div className="space-y-1.5 text-center">
        <p className="text-caption font-semibold uppercase tracking-widest text-ds-accent">Silver members · {dayLabel}</p>
        <h2 id="locked-picks-heading" className="font-display text-h2 font-bold leading-tight text-ink-primary">
          {preview.day_picks} picks {dayLabel === "Today" ? "today" : dayLabel === "Tomorrow" ? "tomorrow" : `on ${dayLabel}`}. Free shows {freeLimit}.
        </h2>
        {more > 0 ? (
          <p className="text-body-sm text-ink-secondary">
            Plus {more} more over the next few days.
          </p>
        ) : null}
      </div>

      {preview.matches.length > 0 ? (
        <ul className="divide-y divide-outline-subtle overflow-hidden rounded-2xl border border-outline-subtle bg-surface-raised/70" aria-label="Matches with a Silver pick">
          {preview.matches.map((m) => (
            <li key={`${m.home}-${m.away}-${m.date}`} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-body-sm font-semibold text-ink-primary">{m.home} v {m.away}</p>
                <p className="truncate text-caption text-ink-tertiary">
                  {m.league_name} · <KickoffTime {...pickKickoff(m)} show="dayTime" fallback="Upcoming" />
                </p>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-ng-green/40 bg-ng-green/10 px-2.5 py-1 text-caption font-semibold text-ds-accent">
                <Lock size={12} aria-hidden="true" />
                Silver pick
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-col items-center gap-2 pt-1">
        {week ? (
          <Link
            href="/subscribe/silver?plan=week"
            onClick={() => trackUpgradeClick({ placement: "picks_locked", plan: "week", email })}
            className="motion-press inline-flex min-h-11 items-center bg-gradient-brand text-white font-semibold px-5 py-3 rounded-xl shadow-glow-brand hover:brightness-110 transition-all"
          >
            Unlock Silver for {week.days} days · {formatNaira(week.price)}
          </Link>
        ) : null}
        <Link
          href="/subscribe/silver"
          onClick={() => trackUpgradeClick({ placement: "picks_locked", plan: "month", email })}
          className={week
            ? "inline-flex min-h-11 items-center text-body-sm font-semibold text-ds-accent hover:underline"
            : "motion-press inline-flex min-h-11 items-center bg-gradient-brand text-white font-semibold px-5 py-3 rounded-xl shadow-glow-brand hover:brightness-110 transition-all"}
        >
          {!priced
            ? "See Silver's current price →"
            : silver.discounted && silver.list_price > silver.price
              ? `${week ? "Or monthly: " : "Get Silver · "}${formatNaira(silver.price)}/mo, founding price (list ${formatNaira(silver.list_price)})${week ? " →" : ""}`
              : `${week ? "Or monthly: " : "Get Silver · "}${formatNaira(silver.price)}/mo${week ? " →" : ""}`}
        </Link>
        <p className="text-caption text-ink-tertiary text-center">
          Pay once by transfer, USSD or card, or subscribe monthly by card. 18+.
        </p>
      </div>
    </section>
  );
}

function labelForDay(day: string | null): string {
  if (!day) return "Upcoming";
  const now = new Date();
  if (day === lagosDay(now)) return "Today";
  if (day === lagosDay(new Date(now.getTime() + 86_400_000))) return "Tomorrow";
  const d = new Date(`${day}T12:00:00Z`);
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(d);
}
