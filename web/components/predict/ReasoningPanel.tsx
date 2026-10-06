"use client";

import { Activity, History, TrendingUp, Info } from "lucide-react";
import type { TeamForm, H2H, Prediction } from "@/lib/api";
import type { EloPair } from "@/lib/elo";
import { Card, CardHeader } from "@/components/ui/Card";
import { SUPPORTED_LEAGUES } from "@/lib/trackRecord";

/**
 * Why the model leans the way it does — and nothing more.
 *
 * Built ONLY from fields the Phase 0 audit confirmed are live: /team/form,
 * /h2h, and the exported Elo ratings. There is no xG row, no possession row,
 * no injuries row, no expected-XI row, because none of those exist as real
 * data for most leagues. The panel is deliberately allowed to be short.
 *
 * Every line states the number it rests on. "Good recent form" is an opinion;
 * "8 points from the last 5, 9 scored and 4 conceded" is a fact the reader can
 * check. Rows whose data is missing are omitted, never padded, and if nothing
 * is available the panel says so rather than rendering an empty shell.
 */
function pts(r: { W: number; D: number; L: number }) {
  return r.W * 3 + r.D;
}

function Row({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof Activity;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex gap-3 py-3 border-b border-ds-border last:border-0">
      <Icon size={15} strokeWidth={2} className="mt-0.5 shrink-0 text-ds-subtle" aria-hidden="true" />
      <div className="min-w-0">
        <div className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">{label}</div>
        <div className="mt-0.5 text-ds-sm text-ds-fg leading-relaxed">{children}</div>
      </div>
    </li>
  );
}

export function ReasoningPanel({
  homeName,
  awayName,
  homeForm,
  awayForm,
  h2h,
  elo,
  loading,
  eloOnly = false,
  modelKind,
}: {
  homeName: string;
  awayName: string;
  homeForm: TeamForm | null;
  awayForm: TeamForm | null;
  h2h: H2H | null;
  elo: EloPair | null;
  loading: boolean;
  /** Elo-only fixture: the prediction is strength-based rather than Poisson. */
  eloOnly?: boolean;
  modelKind?: Prediction["model_kind"];
}) {
  const rows: React.ReactNode[] = [];

  if (homeForm && awayForm) {
    rows.push(
      <Row key="form" icon={Activity} label="Recent form">
        <b>{homeName}</b> have {pts(homeForm.record)} points from their last{" "}
        {homeForm.last_n} ({homeForm.record.W}W {homeForm.record.D}D {homeForm.record.L}L),
        scoring {homeForm.goals_for} and conceding {homeForm.goals_against}.{" "}
        <b>{awayName}</b> have {pts(awayForm.record)} from {awayForm.last_n} (
        {awayForm.record.W}W {awayForm.record.D}D {awayForm.record.L}L),{" "}
        {awayForm.goals_for} scored and {awayForm.goals_against} conceded.
      </Row>,
    );
  }

  if (elo) {
    const stronger = elo.diff >= 0 ? homeName : awayName;
    rows.push(
      <Row key="elo" icon={TrendingUp} label="Team strength (Elo)">
        <b>{homeName}</b> {Math.round(elo.home)} vs <b>{awayName}</b> {Math.round(elo.away)} — a{" "}
        {Math.abs(Math.round(elo.diff))}-point edge to <b>{stronger}</b>.
      </Row>,
    );
  }

  if (h2h && h2h.total > 0) {
    rows.push(
      <Row key="h2h" icon={History} label="Head-to-head">
        {h2h.total} previous meeting{h2h.total === 1 ? "" : "s"}: {h2h.home_team_wins} to{" "}
        <b>{homeName}</b>, {h2h.away_team_wins} to <b>{awayName}</b>, {h2h.draws} drawn.
        Averaging {h2h.avg_goals.toFixed(1)} goals a game, with both teams scoring in{" "}
        {h2h.btts_pct.toFixed(0)}%.
      </Row>,
    );
  }

  return (
    <Card as="section">
      <CardHeader
        title="What this is based on"
        icon={Info}
        meta={loading ? "loading…" : `${rows.length} input${rows.length === 1 ? "" : "s"}`}
        headingLevel="h2"
      />
      {loading ? (
        <div className="space-y-2" aria-hidden="true">
          <div className="h-4 bg-ds-hover rounded-ds-sm animate-pulse" />
          <div className="h-4 w-4/5 bg-ds-hover rounded-ds-sm animate-pulse" />
        </div>
      ) : rows.length === 0 ? (
        <p className="text-ds-sm text-ds-muted">
          {modelKind === "international_elo" ? (
            <>
              This fixture is priced from the teams&apos; national-team Elo ratings
              in a separate international pool. Club ratings, league form and
              club strength offsets are not used; no additional form or
              head-to-head input is available for this fixture.
            </>
          ) : (
            <>
              No form, head-to-head or rating data is available for this fixture,
              so there is nothing to show here. The probabilities above still
              come from the model.
            </>
          )}
        </p>
      ) : (
        <>
          <ul className="-my-1">{rows}</ul>
          {!elo && (
            <p className="mt-3 text-ds-xs text-ds-subtle">
              {modelKind === "international_elo" ? (
                <>
                  This fixture is priced from the teams&apos; national-team Elo
                  ratings in a separate international pool. Club ratings,
                  league form and club strength offsets are not used.
                </>
              ) : eloOnly ? (
                // The published Elo table covers 12 domestic leagues and this
                // is not one — but saying "no strength rating is shown" here
                // is the opposite of the truth. A European tie is priced on
                // nothing BUT strength: each club's domestic rating, adjusted
                // for how strong its league is, then compared.
                <>
                  This tie is priced on team strength: each club&apos;s rating from
                  its own league, adjusted for how strong that league is, then
                  compared. The published Elo table covers domestic leagues only,
                  so the raw numbers are not shown here.
                </>
              ) : (
                <>
                  Elo ratings are published for 12 of our {SUPPORTED_LEAGUES} leagues. This league is not
                  one of them, so no strength rating is shown.
                </>
              )}
            </p>
          )}
        </>
      )}
    </Card>
  );
}
