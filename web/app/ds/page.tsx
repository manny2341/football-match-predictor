"use client";

/**
 * Design-system preview — Phase 2 deliverable.
 *
 * Unlinked from all navigation — reachable only by typing /ds. Touches no
 * product screen and no product data, and is trivially removable.
 */
import { ArrowRight, Check, Download, RefreshCw, TrendingDown, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardDivider } from "@/components/ui/Card";
import { Stat, StatRow, StatCell } from "@/components/ui/Stat";

const NEUTRAL = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"];

export default function DesignSystem() {
  return (
    <div className="max-w-4xl mx-auto px-4 py-10 space-y-10 bg-ds-bg">
      <header>
        <h1 className="text-ds-xl font-bold text-ds-fg">Design tokens</h1>
        <p className="mt-1 text-ds-sm text-ds-muted">
          Phase 2. Five type sizes, one neutral ramp, one accent, three semantics.
        </p>
      </header>

      {/* Type */}
      <section>
        <h2 className="text-ds-sm font-semibold text-ds-fg mb-3">Type scale</h2>
        <Card>
          <div className="space-y-3">
            {[
              ["ds-xl", "text-ds-xl font-bold", "30 · page title / headline figure"],
              ["ds-lg", "text-ds-lg font-semibold", "20 · section heading"],
              ["ds-base", "text-ds-base", "16 · body"],
              ["ds-sm", "text-ds-sm", "14 · dense data, secondary prose"],
              ["ds-xs", "text-ds-xs", "12 · labels, meta, table cells"],
            ].map(([name, cls, note]) => (
              <div key={name} className="flex items-baseline justify-between gap-4">
                <span className={`${cls} text-ds-fg`}>Chelsea 2–1 Arsenal</span>
                <span className="text-ds-xs text-ds-subtle shrink-0 tabular-nums">{note}</span>
              </div>
            ))}
          </div>
        </Card>
      </section>

      {/* Colour */}
      <section>
        <h2 className="text-ds-sm font-semibold text-ds-fg mb-3">Colour</h2>
        <Card>
          <div className="text-ds-xs text-ds-subtle mb-2">Neutral ramp</div>
          <div className="flex rounded-ds-md overflow-hidden border border-ds-border">
            {NEUTRAL.map((s) => (
              <div key={s} className="flex-1 h-10" style={{ background: `var(--n-${s})` }} title={`n-${s}`} />
            ))}
          </div>
          <CardDivider />
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              ["accent", "var(--accent)"],
              ["win", "var(--sem-win)"],
              ["loss", "var(--sem-loss)"],
              ["push", "var(--sem-neutral)"],
              ["warn", "var(--sem-warn)"],
            ].map(([n, v]) => (
              <div key={n}>
                <div className="h-10 rounded-ds-md border border-ds-border" style={{ background: v }} />
                <div className="mt-1 text-ds-xs text-ds-subtle">{n}</div>
              </div>
            ))}
          </div>
        </Card>
      </section>

      {/* Buttons */}
      <section>
        <h2 className="text-ds-sm font-semibold text-ds-fg mb-3">Button</h2>
        <Card>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" icon={ArrowRight} iconPosition="right">Today&apos;s picks</Button>
            <Button variant="secondary" icon={Download}>Handbook</Button>
            <Button variant="ghost" icon={RefreshCw}>Refresh</Button>
            <Button variant="danger" icon={X}>Cancel plan</Button>
            <Button variant="secondary" disabled>Disabled</Button>
          </div>
          <CardDivider />
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" variant="secondary">Small</Button>
            <Button size="md" variant="secondary">Medium (44px)</Button>
            <Button size="lg" variant="secondary">Large (48px)</Button>
          </div>
        </Card>
      </section>

      {/* Stat — the honesty rule */}
      <section>
        <h2 className="text-ds-sm font-semibold text-ds-fg mb-3">Stat</h2>
        <p className="text-ds-xs text-ds-subtle mb-3">
          A percentage cannot compile without its sample size. Real figures from the
          30-day top-5 backtest.
        </p>
        <StatRow>
          <StatCell>
            <Stat label="Win rate" unit="%" value={57.1} sample={70} tone="neutral" size="lg" />
          </StatCell>
          <StatCell>
            <Stat label="ROI / bet" unit="%" value={-3.8} sample={70} tone="loss" signed size="lg"
                  hint="flat 1u, closing price" />
          </StatCell>
          <StatCell>
            <Stat label="Profit / loss" unit="u" value={-2.64} tone="loss" signed size="lg" />
          </StatCell>
          <StatCell>
            <Stat label="Avg odds" value={1.9} tone="neutral" size="lg" />
          </StatCell>
        </StatRow>
      </section>

      {/* Card densities */}
      <section>
        <h2 className="text-ds-sm font-semibold text-ds-fg mb-3">Card</h2>
        <div className="space-y-3">
          <Card>
            <CardHeader title="Comfortable — standalone panel" icon={TrendingDown} meta="updated 4m ago" />
            <p className="text-ds-sm text-ds-muted">
              Borders separate, not shadow. Radius is 10px, not 20.
            </p>
          </Card>
          <Card density="compact">
            <div className="flex items-center justify-between gap-3">
              <span className="text-ds-sm text-ds-fg">Compact — a row in a list</span>
              <span className="inline-flex items-center gap-1 text-ds-xs text-ds-win">
                <Check size={13} strokeWidth={2.5} aria-hidden="true" /> Won
              </span>
            </div>
          </Card>
          <Card inset density="compact">
            <span className="text-ds-sm text-ds-muted">Inset — a panel inside a panel</span>
          </Card>
        </div>
      </section>
    </div>
  );
}
