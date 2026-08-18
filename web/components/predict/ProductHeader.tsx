"use client";

import { useEffect, useState } from "react";
import { track } from "@vercel/analytics";
import { api } from "@/lib/api";
import { SUPPORTED_LEAGUES } from "@/lib/trackRecord";
import { useSession } from "@/lib/useSession";

/**
 * The four lines that tell a stranger what this is.
 *
 * The old marketing hero was removed so the predictor could lead, and nothing
 * replaced it — so someone arriving from Instagram met "Liga MX · Pachuca vs
 * Puebla · 91%" with no idea what BankerAI was. Leading with the product is
 * right; leading with the product and no context is not.
 *
 * This is deliberately not a hero. One heading, one line, and a strip of facts
 * that are true today rather than claims about the platform. It orients a
 * reader in a few seconds and still leaves a real prediction on screen without
 * scrolling.
 *
 * The prediction count is measured from the slate actually being served, and
 * the allowance follows the session rather than being assumed. The league
 * figure is the coverage constant the rest of the site quotes — see the note
 * at its usage for why today's live count is deliberately not used here.
 */
export function ProductHeader({ seedCount }: { seedCount?: number }) {
  const { user, loading: sessionLoading } = useSession();
  // A seeded 0 means "the server fetch came back empty", not "there are no
  // predictions today" — those are different, and only one of them is worth
  // printing. Trusting a seeded 0 put "0 predictions today" directly above a
  // rendered prediction card, because the card had come from the client
  // fallback while the header sat on the stale server answer.
  //
  // So a positive seed short-circuits the fetch and anything else re-checks.
  const seeded = seedCount && seedCount > 0 ? seedCount : null;
  const [todayCount, setTodayCount] = useState<number | null>(seeded);

  // Top of the funnel. Fires once per page load on the homepage, carrying
  // whether the visitor arrived with a session — the denominator every later
  // step is measured against.
  useEffect(() => {
    track("landing_view", { anonymous: !user });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (seeded) return;
    api
      .picks({ mode: "upcoming", n: 40 })
      .then((r) => setTodayCount(r.picks?.length ?? 0))
      .catch(() => setTodayCount(null));
  }, [seeded]);

  // Allowance wording, not a number we might get wrong. The exact remaining
  // count lives on the predictor, where it is read from the API response that
  // actually enforces it — asserting a figure here would risk contradicting it.
  const allowance = sessionLoading
    ? null
    : user
      ? "5 predictions a day on your free plan"
      : "2 free predictions, no account needed";

  const today = new Date().toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <header className="pt-2 pb-6">
      <p className="text-ds-xs font-semibold uppercase tracking-[0.14em] text-ds-muted">
        {today}
      </p>
      <h1 className="mt-2 font-display text-[30px] leading-[1.12] md:text-[38px] font-extrabold tracking-tight text-ds-fg text-balance">
        Today&apos;s AI football predictions
      </h1>
      <p className="mt-2.5 text-ds-sm md:text-ds-base text-ds-muted leading-relaxed max-w-[46ch]">
        See what the model predicts before kickoff — then try any fixture yourself.
      </p>

      <dl className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 text-ds-xs">
        {/* Total coverage, not today's availability. The live-leagues endpoint
            and the leagues list disagree — 30 and 22 respectively right now —
            and a stranger orienting themselves wants the coverage figure the
            rest of the site quotes. Today's availability is already carried by
            the prediction count beside it. */}
        <Fact label={`${SUPPORTED_LEAGUES} leagues covered`} />
        <Dot />
        <Fact
          label={
            todayCount == null
              ? "checking today's slate"
              : todayCount === 0
                ? "next fixtures loading"
                : `${todayCount} prediction${todayCount === 1 ? "" : "s"} today`
          }
        />
        {allowance && (
          <>
            <Dot />
            <Fact label={allowance} accent />
          </>
        )}
      </dl>
    </header>
  );
}

function Fact({ label, accent = false }: { label: string; accent?: boolean }) {
  return (
    <dd
      className={`m-0 font-medium tabular-nums ${accent ? "text-ds-accent" : "text-ds-muted"}`}
    >
      {label}
    </dd>
  );
}

function Dot() {
  return (
    <span className="text-ds-border-strong" aria-hidden="true">
      ·
    </span>
  );
}
