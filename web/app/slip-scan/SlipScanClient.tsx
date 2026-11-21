"use client";

import Link from "next/link";
import Image from "next/image";
import { Camera, Check, Gauge, ImagePlus, LoaderCircle, Pencil, RotateCcw, ScanLine, ShieldCheck, Trash2, TriangleAlert, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Input } from "@/components/ui";
import { useSession } from "@/lib/useSession";
import { decisionHref } from "@/lib/decision";
import { api, type SlipCheckLeg, type SlipCheckResult } from "@/lib/api";

interface ScannedLeg {
  league_name: string | null;
  league_code: string | null;
  kickoff: string | null;
  home: string;
  away: string;
  market: string;
  selection: string;
  odds: number | null;
  confidence: number;
}
interface ScanResult {
  bookmaker: string;
  reference: string | null;
  legs: ScannedLeg[];
  warnings: string[];
  image_retained: false;
  allowance?: { used: number; limit: number };
}

export default function SlipScanClient() {
  const { user, loading: sessionLoading } = useSession();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [check, setCheck] = useState<SlipCheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");

  const validOdds = result?.legs.filter((leg) => leg.odds != null && leg.odds > 1) ?? [];
  const totalOdds = useMemo(() => validOdds.reduce((total, leg) => total * (leg.odds ?? 1), 1), [validOdds]);
  const impliedChance = totalOdds > 1 ? 1 / totalOdds : null;

  useEffect(() => {
    if (!file) {
      setPreviewUrl("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function clearCheck() {
    setCheck(null); setCheckError("");
  }

  async function runCheck() {
    if (!result) return;
    setChecking(true); setCheckError(""); setCheck(null);
    try {
      setCheck(await api.checkSlip(result.legs.map((leg) => ({
        league_code: leg.league_code, home: leg.home, away: leg.away,
        market: leg.market, selection: leg.selection, odds: leg.odds,
      }))));
    } catch (reason) {
      setCheckError(reason instanceof Error ? reason.message : "This slip could not be checked.");
    } finally {
      setChecking(false);
    }
  }

  function chooseFile(next: File | null) {
    clearCheck();
    setResult(null); setConfirmed(false); setError("");
    if (!next) { setFile(null); return; }
    if (!["image/jpeg", "image/png", "image/webp"].includes(next.type.toLowerCase())) {
      setFile(null);
      setError("Use a JPG, PNG or WebP screenshot.");
      return;
    }
    if (next.size > 4 * 1024 * 1024) {
      setFile(null);
      setError("That screenshot is larger than 4 MB. Crop or compress it and try again.");
      return;
    }
    setFile(next);
  }

  function resetScan() {
    clearCheck();
    setFile(null); setResult(null); setConfirmed(false); setError("");
    if (inputRef.current) inputRef.current.value = "";
  }

  async function scan() {
    if (!file || !user?.email) return;
    setScanning(true); setError(""); setResult(null); setConfirmed(false);
    const form = new FormData();
    form.set("image", file);
    form.set("email", user.email);
    try {
      const response = await fetch("/api/slip-scan", { method: "POST", body: form });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || "The screenshot could not be read.");
      setResult(body as ScanResult);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The screenshot could not be read.");
    } finally {
      setScanning(false);
    }
  }

  function updateLeg(index: number, key: keyof ScannedLeg, value: string | number | null) {
    setConfirmed(false); clearCheck();
    setResult((current) => current ? {
      ...current,
      legs: current.legs.map((leg, legIndex) => legIndex === index ? { ...leg, [key]: value } : leg),
    } : current);
  }

  function removeLeg(index: number) {
    setConfirmed(false); clearCheck();
    setResult((current) => current ? { ...current, legs: current.legs.filter((_, legIndex) => legIndex !== index) } : current);
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:py-10">
      <header className="relative overflow-hidden rounded-3xl border border-ds-accent/25 bg-gradient-to-br from-ds-accent/12 via-surface-raised to-surface-hover p-5 shadow-xl sm:p-7">
        <div className="relative flex items-start gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-ds-accent text-ds-accent-fg shadow-glow-brand"><ScanLine aria-hidden="true" /></span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-hero font-extrabold leading-tight text-ink-primary">Scan your football slip</h1>
              <span className="rounded-full border border-ds-accent/30 bg-ds-accent/10 px-2.5 py-1 text-caption font-bold text-ds-accent">BETA</span>
            </div>
            <p className="mt-2 max-w-2xl text-body-sm leading-relaxed text-ink-secondary">
              Upload a clear screenshot from Bet9ja, BetKing, SportyBet, 1xBet or another bookmaker. Review every extracted leg, then see BankerAI&apos;s model chance for each one next to the bookmaker&apos;s price.
            </p>
          </div>
        </div>
      </header>

      <section className="rounded-2xl border border-outline-subtle bg-surface-raised/70 p-5 backdrop-blur-sm">
        <div className="flex items-start gap-3 rounded-xl border border-ds-accent/20 bg-ds-accent/5 p-3 text-caption leading-relaxed text-ink-secondary">
          <ShieldCheck size={18} className="shrink-0 text-ds-accent" aria-hidden="true" />
          <p><b className="text-ink-primary">Your screenshot is processed in memory and not retained.</b> A scan uses one existing Match Audit allowance. It never becomes a BankerAI pick or enters the public Track Record.</p>
        </div>

        {sessionLoading ? (
          <div className="mt-5 h-12 animate-pulse rounded-xl bg-surface-hover" role="status" aria-label="Checking account" />
        ) : !user ? (
          <div className="mt-5 text-center">
            <p className="text-body-sm text-ink-secondary">Sign in to verify your plan before a screenshot is sent for extraction.</p>
            <Link href="/login?next=/slip-scan" className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-ds-accent px-5 font-semibold text-ds-accent-fg">Sign in to scan</Link>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <ScanProgress hasFile={Boolean(file)} scanning={scanning} hasResult={Boolean(result)} />

            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              className="sr-only"
              aria-label="Choose a bet-slip screenshot"
              onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
            />

            {!file ? (
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  chooseFile(event.dataTransfer.files?.[0] ?? null);
                }}
                className="group flex min-h-56 w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-ds-border-strong bg-ds-inset px-5 py-8 text-center transition-colors hover:border-ds-accent hover:bg-ds-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
              >
                <span className="grid h-14 w-14 place-items-center rounded-2xl border border-ds-accent/30 bg-ds-accent/10 text-ds-accent transition-transform group-hover:-translate-y-0.5">
                  <ImagePlus size={25} aria-hidden="true" />
                </span>
                <span className="mt-4 text-body-sm font-bold text-ink-primary">Take a photo or choose a screenshot</span>
                <span className="mt-1 max-w-sm text-caption leading-relaxed text-ink-tertiary">Keep every team, market and decimal odd visible. On desktop, you can also drop the image here.</span>
                <span className="mt-4 rounded-xl bg-ds-accent px-4 py-2 text-caption font-bold text-ds-accent-fg">Choose image</span>
              </button>
            ) : (
              <div className="overflow-hidden rounded-2xl border border-ds-border bg-ds-inset">
                <div className="relative aspect-[16/9] max-h-[360px] w-full bg-black/70">
                  {previewUrl && <Image src={previewUrl} alt="Preview of the selected bet-slip screenshot" fill unoptimized className="object-contain" sizes="(max-width: 768px) 100vw, 768px" />}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4">
                  <div className="min-w-0">
                    <p className="truncate text-body-sm font-semibold text-ink-primary">{file.name}</p>
                    <p className="text-caption text-ink-tertiary">{(file.size / 1024 / 1024).toFixed(2)} MB · ready to scan</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" icon={RotateCcw} onClick={() => inputRef.current?.click()} disabled={scanning}>Retake or replace</Button>
                    <Button variant="ghost" icon={X} onClick={resetScan} disabled={scanning}>Remove</Button>
                  </div>
                </div>
              </div>
            )}
            <p className="text-caption text-ink-tertiary">JPG, PNG or WebP · maximum 4 MB · the image is not retained after processing.</p>
            {error && <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-body-sm text-danger">{error}</p>}
            <Button className="w-full" size="lg" icon={scanning ? LoaderCircle : Camera} disabled={!file || scanning} onClick={scan}>
              {scanning ? "Reading selections…" : "Read this slip"}
            </Button>
            {error && (
              <p className="text-center text-caption text-ink-tertiary">
                Still stuck? <Link href="/predict" className="font-semibold text-ds-accent underline underline-offset-2">Enter a match manually in Predictor</Link>.
              </p>
            )}
          </div>
        )}
      </section>

      {result && (
        <section aria-labelledby="scan-results-title" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="scan-results-title" className="text-h2 font-bold text-ink-primary">Review every leg</h2>
              <p className="text-body-sm text-ink-secondary">{result.bookmaker} · {result.legs.length} extracted {result.legs.length === 1 ? "selection" : "selections"}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {result.allowance && <span className="text-caption text-ink-tertiary">Audit allowance: {result.allowance.used}/{result.allowance.limit} used today</span>}
              <Button variant="secondary" icon={RotateCcw} onClick={resetScan}>Scan another slip</Button>
            </div>
          </div>

          {result.warnings.map((warning) => (
            <p key={warning} role="note" className="flex gap-2 rounded-xl border border-ds-warn/30 bg-ds-warn/10 p-3 text-caption text-ink-secondary">
              <TriangleAlert size={15} className="shrink-0 text-ds-warn" aria-hidden="true" />{warning}
            </p>
          ))}

          <ol className="space-y-3">
            {result.legs.map((leg, index) => (
              <li key={index} className="rounded-2xl border border-outline-subtle bg-surface-raised/70 p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-caption font-bold uppercase tracking-widest text-ink-tertiary">Selection {index + 1}</span>
                    {leg.confidence < 0.75 && <span className="rounded-full border border-ds-warn/35 bg-ds-warn/10 px-2 py-0.5 text-[11px] font-semibold text-ds-warn">Text needs careful review</span>}
                  </div>
                  <button type="button" onClick={() => removeLeg(index)} aria-label={`Remove selection ${index + 1}`} className="grid h-11 w-11 place-items-center rounded-xl text-ink-tertiary hover:bg-surface-hover hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent"><Trash2 size={16} aria-hidden="true" /></button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Home team" value={leg.home} onChange={(value) => updateLeg(index, "home", value)} />
                  <Field label="Away team" value={leg.away} onChange={(value) => updateLeg(index, "away", value)} />
                  <Field label="Market" value={leg.market} onChange={(value) => updateLeg(index, "market", value)} />
                  <Field label="Selection" value={leg.selection} onChange={(value) => updateLeg(index, "selection", value)} />
                  <label className="text-caption font-semibold text-ink-secondary">Decimal odds
                    <Input className="mt-1 tabular-nums" type="number" inputMode="decimal" min={1.01} max={10000} step={0.01} value={leg.odds ?? ""} onChange={(event) => {
                      const parsed = Number(event.target.value);
                      updateLeg(index, "odds", Number.isFinite(parsed) && parsed > 1 ? parsed : null);
                    }} />
                  </label>
                  <div className="flex items-end">
                    {leg.league_code ? (
                      <Link href={decisionHref("/predict", { league: leg.league_code, leagueName: leg.league_name ?? undefined, home: leg.home, away: leg.away, market: leg.market, selection: leg.selection, bookmakerOdds: leg.odds ?? undefined, source: "tracker" })} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-outline-strong px-4 text-body-sm font-semibold text-ink-primary hover:bg-surface-hover"><Pencil size={15} aria-hidden="true" /> Check in Predictor</Link>
                    ) : <p className="pb-2 text-caption text-ink-tertiary">League could not be matched confidently. Choose the fixture manually in Predictor.</p>}
                  </div>
                </div>
              </li>
            ))}
          </ol>

          {result.legs.length > 0 && (
            <div className="rounded-2xl border border-outline-subtle bg-surface-raised/70 p-5">
              {!confirmed ? (
                <>
                  <p className="text-body-sm text-ink-secondary">Confirm that the teams, market, selection and odds match your screenshot. BankerAI will not calculate from unconfirmed OCR text.</p>
                  <Button className="mt-4 w-full" icon={Check} disabled={validOdds.length !== result.legs.length} onClick={() => setConfirmed(true)}>Confirm extracted slip</Button>
                  {validOdds.length !== result.legs.length && <p className="mt-2 text-caption text-danger">Enter valid decimal odds for every selection first.</p>}
                </>
              ) : (
                <div aria-live="polite">
                  <div className="grid grid-cols-2 gap-3">
                    <Metric label="Combined bookmaker odds" value={totalOdds.toFixed(2)} />
                    <Metric label="Price-implied chance" value={impliedChance ? `${(impliedChance * 100).toFixed(impliedChance < 0.1 ? 1 : 0)}%` : "—"} />
                  </div>
                  <p className="mt-3 text-caption leading-relaxed text-ink-tertiary">
                    This chance is 1 ÷ combined bookmaker odds and includes the bookmaker&apos;s margin. It is not BankerAI&apos;s model estimate, a promise, or a Track Record prediction.
                  </p>
                  {!check && (
                    <>
                      <Button className="mt-4 w-full" icon={checking ? LoaderCircle : Gauge} disabled={checking} onClick={runCheck}>
                        {checking ? "Checking each leg…" : "Check with BankerAI's model"}
                      </Button>
                      <p className="mt-2 text-caption text-ink-tertiary">Each different match uses one Match Predictor analysis from today&apos;s allowance. A match you already analysed today is free.</p>
                    </>
                  )}
                  {checkError && <p role="alert" className="mt-3 rounded-xl border border-danger/30 bg-danger/10 p-3 text-body-sm text-danger">{checkError}</p>}
                </div>
              )}
            </div>
          )}

          {check && <ModelCheck check={check} />}
        </section>
      )}
    </div>
  );
}

function pct(p: number | null | undefined): string {
  if (p == null) return "—";
  return `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}%`;
}

/** How the price compares with the model, without telling anyone to bet.
 *  Three points either way is inside the model's own error. */
function priceVerdict(leg: SlipCheckLeg): { text: string; tone: string } | null {
  if (leg.edge == null) return null;
  if (leg.edge > 0.03) return { text: "Model gives it more chance than the price", tone: "text-ds-accent border-ds-accent/30 bg-ds-accent/10" };
  if (leg.edge < -0.03) return { text: "Model gives it less chance than the price", tone: "text-ds-warn border-ds-warn/35 bg-ds-warn/10" };
  return { text: "Price close to the model", tone: "text-ink-secondary border-outline-subtle bg-surface-hover" };
}

function ModelCheck({ check }: { check: SlipCheckResult }) {
  const { summary } = check;
  const weakest = summary.weakest_leg != null ? check.legs[summary.weakest_leg] : null;
  return (
    <section aria-labelledby="model-check-title" aria-live="polite" className="space-y-3 rounded-2xl border border-ds-accent/25 bg-surface-raised/80 p-5">
      <h2 id="model-check-title" className="text-h2 font-bold text-ink-primary">BankerAI model check</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <Metric
          label={summary.all_priced ? "Model chance every leg lands" : `Model chance for ${summary.priced_legs} priced ${summary.priced_legs === 1 ? "leg" : "legs"}`}
          value={pct(summary.all_priced ? summary.model_chance : summary.model_chance_priced_legs)}
        />
        <Metric label="Bookmaker price says" value={pct(summary.book_implied_chance)} />
        <Metric label="Model fair odds / yours" value={summary.model_fair_total_odds && summary.book_total_odds ? `${summary.model_fair_total_odds.toFixed(2)} / ${summary.book_total_odds.toFixed(2)}` : "—"} />
      </div>
      {!summary.all_priced && (
        <p className="text-caption leading-relaxed text-ink-secondary">
          The model priced {summary.priced_legs} of {summary.legs} legs. The others can still lose the slip, so there is no all-legs chance.
        </p>
      )}
      {summary.same_match_legs && (
        <p role="note" className="flex gap-2 rounded-xl border border-ds-warn/30 bg-ds-warn/10 p-3 text-caption text-ink-secondary">
          <TriangleAlert size={15} className="shrink-0 text-ds-warn" aria-hidden="true" />Two legs are on the same match. They rise and fall together, so the combined chance above overstates how independent they are.
        </p>
      )}
      {weakest && summary.chance_without_weakest != null && (
        <p className="text-body-sm text-ink-secondary">
          Weakest leg: <b className="text-ink-primary">{weakest.model_selection}</b> at {pct(weakest.model_prob)}. Without it the model chance is <b className="text-ink-primary">{pct(summary.chance_without_weakest)}</b>.
        </p>
      )}
      <ol className="space-y-2">
        {check.legs.map((leg) => {
          const verdict = priceVerdict(leg);
          return (
            <li key={leg.index} className="rounded-xl border border-outline-subtle bg-surface-hover/60 p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-body-sm font-semibold text-ink-primary">
                  {leg.index + 1}. {leg.fixture_home ?? leg.home} v {leg.fixture_away ?? leg.away}
                </p>
                {leg.status === "priced" && <span className="text-caption tabular-nums text-ink-tertiary">model fair odds {leg.model_fair_odds?.toFixed(2)} · yours {leg.book_odds?.toFixed(2) ?? "—"}</span>}
              </div>
              <p className="text-caption text-ink-secondary">{leg.model_selection ?? `${leg.market} · ${leg.selection}`}</p>
              {leg.status === "priced" ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-ds-accent/10 px-2 py-1 text-caption font-bold tabular-nums text-ds-accent">Model {pct(leg.model_prob)}</span>
                  <span className="rounded-lg bg-surface-raised px-2 py-1 text-caption tabular-nums text-ink-secondary">Price says {pct(leg.book_implied)}</span>
                  {verdict && <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${verdict.tone}`}>{verdict.text}</span>}
                </div>
              ) : (
                <p className="mt-2 flex gap-2 text-caption text-ink-tertiary">
                  <TriangleAlert size={14} className="mt-0.5 shrink-0 text-ds-warn" aria-hidden="true" />{leg.message ?? "Not priced."}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      <p className="text-caption leading-relaxed text-ink-tertiary">
        {check.note} The model&apos;s chances are estimates and are wrong some of the time; the record of how often is on the Track Record page. Only stake what you can afford to lose · 18+.
      </p>
    </section>
  );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="text-caption font-semibold text-ink-secondary">{label}<Input className="mt-1" value={value} maxLength={180} onChange={(event) => onChange(event.target.value)} /></label>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-outline-subtle bg-surface-hover p-3"><div className="text-caption text-ink-tertiary">{label}</div><div className="mt-1 text-h2 font-extrabold tabular-nums text-ds-accent">{value}</div></div>;
}

function ScanProgress({ hasFile, scanning, hasResult }: { hasFile: boolean; scanning: boolean; hasResult: boolean }) {
  const steps = [
    { label: "Choose image", done: hasFile, active: !hasFile },
    { label: "Read selections", done: hasResult, active: hasFile && (scanning || !hasResult) },
    { label: "Review and correct", done: false, active: hasResult },
  ];
  return (
    <ol className="grid grid-cols-3 gap-2" aria-label="Slip scan progress">
      {steps.map((step, index) => (
        <li key={step.label} aria-current={step.active ? "step" : undefined} className="min-w-0">
          <div className={`h-1.5 rounded-full ${step.done || step.active ? "bg-ds-accent" : "bg-ds-border"}`} />
          <div className={`mt-2 text-[11px] font-semibold leading-tight sm:text-caption ${step.active ? "text-ink-primary" : "text-ink-tertiary"}`}>
            {index + 1}. {step.label}
          </div>
        </li>
      ))}
    </ol>
  );
}
