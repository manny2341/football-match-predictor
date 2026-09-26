"use client";

import { Stethoscope } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { Pagination } from "@/components/ui/Pagination";
import { FilterChips, Select } from "@/components/ui/Select";
import { injuryFeed, type InjuriesFile, type InjuryEntry } from "@/lib/playerProps";

const PAGE_SIZE = 25;

export default function InjuriesPage() {
  const [feed, setFeed] = useState<InjuriesFile | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [filter, setFilter] = useState<"all" | "out" | "doubt">("all");
  const [teamFilter, setTeamFilter] = useState("all");
  const [page, setPage] = useState(1);

  const load = useCallback(async (force = false) => {
    setState("loading");
    try {
      const next = await injuryFeed(force);
      setFeed(next);
      setTeamFilter((current) => current === "all" || next.teams[current] ? current : "all");
      setState("ready");
    } catch {
      setFeed(null);
      setState("error");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [filter, teamFilter]);

  const teams = feed?.teams || {};
  const teamNames = Object.keys(teams).filter((team) => teams[team].length > 0).sort();
  const teamOptions = [
    { value: "all", label: "All teams" },
    ...teamNames.map((team) => ({
      value: team,
      label: team,
      hint: String(teams[team].length),
    })),
  ];

  const filtered = Object.entries(teams).flatMap(([team, list]) =>
    list
      .filter((player) => {
        if (filter === "out") return player.severity >= 2;
        if (filter === "doubt") return player.severity === 1;
        return true;
      })
      .filter(() => teamFilter === "all" || team === teamFilter)
      .map((player) => ({ team, ...player })),
  ).sort((a, b) => {
    if (a.severity !== b.severity) return b.severity - a.severity;
    return a.team.localeCompare(b.team) || a.name.localeCompare(b.name);
  });

  const summary = Object.values(teams).reduce(
    (acc, list) => {
      acc.total += list.length;
      acc.out += list.filter((player) => player.severity >= 2).length;
      acc.doubt += list.filter((player) => player.severity === 1).length;
      return acc;
    },
    { total: 0, out: 0, doubt: 0 },
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const updatedLabel = useMemo(() => {
    if (!feed?.updated) return null;
    const date = new Date(feed.updated);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  }, [feed?.updated]);

  const clearFilters = () => {
    setFilter("all");
    setTeamFilter("all");
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
      <header>
        <h1 className="text-3xl font-bold">
          <span className="inline-flex items-center gap-2.5">
            <Stethoscope size={26} strokeWidth={2} aria-hidden="true" className="text-ink-tertiary" />
            EPL injuries &amp; suspensions
          </span>
        </h1>
        <div className="mt-3 rounded-ds-md border border-ds-border-strong bg-ds-raised/50 p-4 text-body-sm text-ink-secondary">
          <b className="text-ink-primary">Premier League only.</b>{" "}
          Fantasy Premier League is the only player-availability feed connected
          to BankerAI. Other supported leagues are not shown rather than being
          presented as injury-free.
          {updatedLabel && (
            <span className="block mt-1 text-caption text-ink-tertiary">
              Last synced {updatedLabel}
            </span>
          )}
        </div>
        <p className="text-ds-muted mt-2 max-w-3xl">
          The live FPL feed is preferred and cached for up to six hours. This
          page is context for your own review; it does not automatically adjust
          the main match-result probability.
        </p>
        {feed?.stale && (
          <p role="status" className="mt-3 rounded-ds-md border border-ds-warn/40 bg-ds-warn/10 px-4 py-3 text-ds-sm text-ds-warn">
            {feed.fallback
              ? "The live feed could not be reached, so this is the bundled fallback snapshot. Check the sync time before relying on it."
              : "The source could not refresh, so the last successful live response is shown."}
          </p>
        )}
      </header>

      <div className="grid md:grid-cols-3 gap-4" aria-label="Availability summary">
        <Stat label="Total news items" value={state === "ready" ? summary.total : "—"} />
        <Stat label="Out or suspended" value={state === "ready" ? summary.out : "—"} color="text-ds-loss" />
        <Stat label="Doubtful" value={state === "ready" ? summary.doubt : "—"} color="text-ds-warn" />
      </div>

      {state === "ready" && summary.total > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <Select
            value={teamFilter}
            options={teamOptions}
            onChange={setTeamFilter}
            label="Team"
            className="w-full sm:w-72"
          />
          <FilterChips
            value={filter}
            options={[
              { value: "all", label: "All news" },
              { value: "out", label: "Out" },
              { value: "doubt", label: "Doubtful" },
            ]}
            onChange={setFilter}
            label="Status"
          />
        </div>
      )}

      {state === "loading" && (
        <div role="status" className="card p-10 text-center text-ds-muted animate-pulse">
          Loading player availability…
        </div>
      )}

      {state === "error" && (
        <EmptyState
          kind="injuries"
          title="Player availability is unavailable"
          subtitle="Neither the live FPL feed nor the bundled fallback could be loaded. Your picks are still available."
          ctaLabel="Try again"
          ctaOnClick={() => void load(true)}
        />
      )}

      {state === "ready" && summary.total === 0 && (
        <EmptyState
          kind="injuries"
          title="No unavailable players reported"
          subtitle="The feed loaded successfully and currently contains no injury or suspension reports. Availability can change before kickoff."
        />
      )}

      {state === "ready" && summary.total > 0 && filtered.length === 0 && (
        <EmptyState
          kind="injuries"
          title="No reports match these filters"
          subtitle="Try another team or include every availability status."
          ctaLabel="Clear filters"
          ctaOnClick={clearFilters}
        />
      )}

      {visible.length > 0 && (
        <ul className="space-y-2" aria-label="Player availability reports">
          {visible.map((player, index) => (
            <li
              key={`${player.team}-${player.name}-${index}`}
              className={`card p-4 flex flex-wrap gap-3 border-l-4 ${
                player.severity >= 2 ? "border-l-red-500"
                  : player.severity === 1 ? "border-l-gold"
                  : "border-l-neutral-500"
              }`}
            >
              <div className="w-28 shrink-0">
                <div className="text-ds-subtle text-xs">{player.team}</div>
                <div className="text-[10px] uppercase tracking-widest text-ds-subtle">{player.position}</div>
              </div>
              <div className="flex-1 min-w-[12rem]">
                <div className="font-semibold">{player.name}</div>
                <div className="text-ds-muted text-sm leading-relaxed break-words">{player.news || "No further details supplied."}</div>
              </div>
              <div className="text-right shrink-0 ml-auto">
                <div className={`font-bold text-sm ${
                  player.severity >= 2 ? "text-ds-loss"
                    : player.severity === 1 ? "text-ds-warn"
                    : "text-ds-muted"
                }`}>
                  {player.status_label}
                </div>
                {player.chance_of_playing !== null && (
                  <div className="text-ds-subtle text-xs mt-1">
                    {player.chance_of_playing}% chance of playing
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Pagination
        page={page}
        totalPages={totalPages}
        onChange={setPage}
        totalItems={filtered.length}
        pageSize={PAGE_SIZE}
        itemNoun="reports"
      />

      <footer className="text-ds-subtle text-xs text-center pt-8">
        Data source: Fantasy Premier League API. Not affiliated with the Premier
        League. Player availability is reported by FPL and can change up to kickoff.
      </footer>
    </div>
  );
}

function Stat({ label, value, color = "text-ds-fg" }: {
  label: string;
  value: number | string;
  color?: string;
}) {
  return (
    <div className="card p-4">
      <div className="text-ds-subtle text-xs uppercase tracking-widest">{label}</div>
      <div className={`text-3xl font-bold mt-1 tabular-nums ${color}`}>{value}</div>
    </div>
  );
}
