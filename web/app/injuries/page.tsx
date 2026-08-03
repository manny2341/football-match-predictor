"use client";

import { Stethoscope } from "lucide-react";

import { useEffect, useState } from "react";
import { allInjuries, injuriesUpdatedAt, type InjuryEntry } from "@/lib/playerProps";
import { SUPPORTED_LEAGUES } from "@/lib/trackRecord";

export default function InjuriesPage() {
  const [teams, setTeams] = useState<Record<string, InjuryEntry[]>>({});
  const [filter, setFilter] = useState<"all" | "out" | "doubt">("all");
  const [teamFilter, setTeamFilter] = useState<string>("all");

  const [updated, setUpdated] = useState<string | null>(null);

  useEffect(() => { allInjuries().then(setTeams); }, []);
  useEffect(() => { injuriesUpdatedAt().then(setUpdated); }, []);

  const teamNames = Object.keys(teams).sort();

  const filtered = Object.entries(teams).flatMap(([team, list]) =>
    list
      .filter((p) => {
        if (filter === "out")   return p.severity >= 2;
        if (filter === "doubt") return p.severity === 1;
        return true;
      })
      .filter((p) => teamFilter === "all" || team === teamFilter)
      .map((p) => ({ team, ...p })),
  ).sort((a, b) => {
    if (a.severity !== b.severity) return b.severity - a.severity;
    return a.team.localeCompare(b.team) || a.name.localeCompare(b.name);
  });

  const summary = Object.entries(teams).reduce(
    (acc, [_team, list]) => {
      acc.total += list.length;
      acc.out += list.filter((p) => p.severity >= 2).length;
      acc.doubt += list.filter((p) => p.severity === 1).length;
      return acc;
    },
    { total: 0, out: 0, doubt: 0 },
  );

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
      <div>
        <h1 className="text-3xl font-bold"><span className="inline-flex items-center gap-2.5"><Stethoscope size={26} strokeWidth={2} aria-hidden="true" className="text-ink-tertiary" />EPL injuries &amp; suspensions</span></h1>
        {/* Scope stated up front, not as a footnote. This feed covers 20 clubs
            of the {SUPPORTED_LEAGUES} leagues we model, so a user looking for Serie A news needs
            to know that before they start hunting, not after. */}
        <div className="mt-3 rounded-xl border border-outline-strong bg-surface-raised/50 p-3 text-body-sm text-ink-secondary">
          <b className="text-ink-primary">Premier League only.</b>{" "}
          This is the one injury feed we have — the Fantasy Premier League API, covering
          20 clubs. We have no injury data for the other 33 leagues we model, so nothing
          is shown for them rather than an empty page implying none are injured.
          {updated && (
            <span className="block mt-1 text-caption text-ink-tertiary">
              Last synced {new Date(updated).toLocaleString(undefined, {
                dateStyle: "medium", timeStyle: "short",
              })}
            </span>
          )}
        </div>
        <p className="text-ds-muted mt-2 max-w-3xl">
          Live from the Fantasy Premier League API. Refreshes several times per
          week. Model confidence on a match drops automatically when a
          team's top scorer is flagged as unavailable.
        </p>
      </div>

      <div className="grid md:grid-cols-3 gap-4">
        <Stat label="Total news items" value={summary.total} />
        <Stat label="Out / suspended"   value={summary.out}   color="text-ds-loss" />
        <Stat label="Doubtful"           value={summary.doubt} color="text-ds-warn" />
      </div>

      <div className="flex flex-wrap gap-3 items-center">
        <select aria-label="Filter by team"
          value={teamFilter}
          onChange={(e) => setTeamFilter(e.target.value)}
          className="bg-bg-dark border border-bg-border rounded-md px-3 py-2 text-sm"
        >
          <option value="all">All teams</option>
          {teamNames.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <div className="flex bg-bg-card border border-bg-border rounded overflow-hidden text-sm">
          {(["all", "out", "doubt"] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)}
              className={`px-3 py-1 ${filter === f ? "bg-ds-accent text-ds-accent-fg" : "text-ds-muted"}`}>
              {f}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 && (
        <div className="text-center text-ds-subtle py-16">
          {Object.keys(teams).length === 0
            ? "Loading injury feed…"
            : "No injuries match this filter."}
        </div>
      )}

      <div className="space-y-2">
        {filtered.map((p, i) => (
          <div key={`${p.team}-${p.name}-${i}`}
            className={`card p-3 flex flex-wrap gap-3 border-l-4 ${
              p.severity >= 2 ? "border-l-red-500"
                : p.severity === 1 ? "border-l-gold"
                : "border-l-neutral-500"
            }`}>
            <div className="w-24 shrink-0">
              <div className="text-ds-subtle text-xs">{p.team}</div>
              <div className="text-[10px] uppercase tracking-widest text-ds-subtle">{p.position}</div>
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold">{p.name}</div>
              <div className="text-ds-muted text-sm truncate">{p.news}</div>
            </div>
            <div className="text-right shrink-0">
              <div className={`font-bold text-sm ${
                p.severity >= 2 ? "text-ds-loss"
                  : p.severity === 1 ? "text-ds-warn"
                  : "text-ds-muted"
              }`}>
                {p.status_label}
              </div>
              {p.chance_of_playing !== null && (
                <div className="text-ds-subtle text-xs mt-1">
                  {p.chance_of_playing}% likely
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="text-ds-subtle text-xs text-center pt-8">
        Data source: Fantasy Premier League API. Not affiliated with the Premier
        League. Player availability is reported by FPL and can change up to kick-off.
      </div>
    </div>
  );
}

function Stat({ label, value, color = "text-ds-fg" }:
  { label: string; value: number; color?: string }) {
  return (
    <div className="card p-4">
      <div className="text-ds-subtle text-xs uppercase tracking-widest">{label}</div>
      <div className={`text-3xl font-bold mt-1 ${color}`}>{value}</div>
    </div>
  );
}
