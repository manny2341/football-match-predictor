"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { fixturePageSlug } from "@/lib/fixtureSlug";
import type { ApiFixture } from "@/lib/serverApi";

const PAGE_SIZE = 40;

export function PredictionsIndexClient({ fixtures }: { fixtures: ApiFixture[] }) {
  const [league, setLeague] = useState("all");
  const [page, setPage] = useState(1);

  const leagues = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const fixture of fixtures) {
      const key = fixture.league || "other";
      const current = counts.get(key);
      counts.set(key, {
        label: fixture.league_name || fixture.league || "Other",
        count: (current?.count || 0) + 1,
      });
    }
    return [...counts.entries()].sort((a, b) => a[1].label.localeCompare(b[1].label));
  }, [fixtures]);

  const filtered = league === "all"
    ? fixtures
    : fixtures.filter((fixture) => (fixture.league || "other") === league);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  useEffect(() => { setPage(1); }, [league]);

  const grouped = useMemo(() => {
    const map = new Map<string, ApiFixture[]>();
    for (const fixture of visible) {
      const label = fixture.league_name || fixture.league || "Other";
      if (!map.has(label)) map.set(label, []);
      map.get(label)!.push(fixture);
    }
    return [...map.entries()];
  }, [visible]);

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <Select
          value={league}
          options={[
            { value: "all", label: "All competitions", hint: String(fixtures.length) },
            ...leagues.map(([value, item]) => ({ value, label: item.label, hint: String(item.count) })),
          ]}
          onChange={setLeague}
          label="Competition"
          className="w-full sm:w-80"
        />
        <p className="text-ds-xs text-ds-muted" role="status">
          {filtered.length} fixture{filtered.length === 1 ? "" : "s"}
        </p>
      </div>

      {grouped.map(([label, list]) => (
        <section key={label} className="space-y-3">
          <h2 className="font-semibold text-ink-primary flex flex-wrap items-center gap-2">
            <span aria-hidden="true">{list[0].flag}</span>
            {label}
            <span className="text-caption text-ink-tertiary font-normal">
              {list.length} on this page
            </span>
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {list.map((fixture) => (
              <li key={`${fixture.league}-${fixture.home}-${fixture.away}-${fixture.date}`}>
                <Link
                  href={`/predictions/${fixturePageSlug(fixture)}`}
                  className="card flex min-h-16 flex-col justify-center px-4 py-3 hover:border-ng-green transition-colors"
                >
                  <span className="text-body-sm font-semibold text-ink-primary">
                    {fixture.home_display || fixture.home} vs {fixture.away_display || fixture.away}
                  </span>
                  <span className="text-caption text-ink-tertiary tabular-nums">
                    {formatKickoff(fixture.date)}
                    {fixture.predictable === false ? " · Preview only" : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <Pagination
        page={page}
        totalPages={totalPages}
        onChange={setPage}
        totalItems={filtered.length}
        pageSize={PAGE_SIZE}
        itemNoun="fixtures"
      />
    </div>
  );
}

function formatKickoff(value: string | null): string {
  if (!value) return "Date to be confirmed";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date to be confirmed";
  return date.toLocaleString("en-NG", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });
}
