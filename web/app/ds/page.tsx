"use client";

/**
 * Design-system preview — Phase 2 deliverable.
 *
 * Unlinked from all navigation — reachable only by typing /ds. Touches no
 * product screen and no product data, and is trivially removable.
 */
import { useState } from "react";
import { ArrowRight, Check, Download, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardDivider } from "@/components/ui/Card";
import { Stat, StatRow, StatCell } from "@/components/ui/Stat";

const NEUTRAL = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"];

export default function DesignSystem() {
  const [lastDemo, setLastDemo] = useState("No demo action selected.");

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
              <div key={name} className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                <span className={`${cls} text-ds-fg`}>Chelsea 2–1 Arsenal</span>
                <span className="text-ds-xs text-ds-subtle sm:shrink-0 tabular-nums">{note}</span>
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
            <Button variant="primary" icon={ArrowRight} iconPosition="right" onClick={() => setLastDemo("Primary activated.")}>Primary</Button>
            <Button variant="secondary" icon={Download} onClick={() => setLastDemo("Secondary activated.")}>Secondary</Button>
            <Button variant="ghost" icon={RefreshCw} onClick={() => setLastDemo("Ghost activated.")}>Ghost</Button>
            <Button variant="danger" icon={X} onClick={() => setLastDemo("Danger activated.")}>Danger</Button>
            <Button variant="secondary" disabled>Disabled</Button>
          </div>
          <p role="status" className="mt-3 text-ds-xs text-ds-subtle">{lastDemo}</p>
          <CardDivider />
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" variant="secondary">Small</Button>
            <Button size="md" variant="secondary">Medium (44px)</Button>
            <Button size="lg" variant="secondary">Large (48px)</Button>
          </div>
        </Card>
      </section>

      {/* Stat — neutral component anatomy, never invented performance. */}
      <section>
        <h2 className="text-ds-sm font-semibold text-ds-fg mb-3">Stat</h2>
        <p className="text-ds-xs text-ds-subtle mb-3">
          Component examples use design-system quantities, not product-performance claims.
        </p>
        <StatRow>
          <StatCell>
            <Stat label="Base spacing" value={4} tone="neutral" size="lg" hint="pixels per token step" />
          </StatCell>
          <StatCell>
            <Stat label="Minimum target" value={44} tone="neutral" size="lg" hint="pixels" />
          </StatCell>
          <StatCell>
            <Stat label="Neutral steps" value={11} tone="neutral" size="lg" />
          </StatCell>
          <StatCell>
            <Stat label="Button variants" value={4} tone="neutral" size="lg" />
          </StatCell>
        </StatRow>
      </section>

      {/* Card densities */}
      <section>
        <h2 className="text-ds-sm font-semibold text-ds-fg mb-3">Card</h2>
        <div className="space-y-3">
          <Card>
            <CardHeader title="Comfortable — standalone panel" meta="component preview" />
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
