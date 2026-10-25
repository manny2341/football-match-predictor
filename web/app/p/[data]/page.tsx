import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { decodeVerifiedPickParam } from "@/lib/shareSignature";
import { SITE_URL } from "@/lib/site";
import { bookmakerMarketLabel, bookmakerSelectionLabel } from "@/lib/marketTerms";

interface Props {
  params: Promise<{ data: string }>;
}

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { data } = await params;
  const pick = await decodeVerifiedPickParam(data);
  // noindex on every share link, whatever it decodes to.
  //
  // The token is an arbitrary opaque string, so /p/* is an unbounded URL
  // space: every pick ever shared is a distinct crawlable page carrying one
  // fixture and a probability, which is precisely the thin, near-duplicate,
  // auto-generated content Search rates as low quality — and it would be
  // competing with /picks, the page we actually want ranked. These links
  // exist to be opened by a person in a group chat, not to be indexed.
  // `follow` is kept so link equity still reaches the real pages.
  const noindex = { robots: { index: false, follow: true } } as const;
  if (!pick) return { title: "BankerAI", ...noindex };
  const conf = Math.round(pick.p * 100);
  const title = `${pick.h} vs ${pick.a} — ${bookmakerSelectionLabel(pick.s, pick.m) || bookmakerMarketLabel(pick.m) || "value pick"}`;
  const description = `Verified BankerAI pick snapshot: ${conf}% estimated chance · fair odds ${pick.o.toFixed(2)}${pick.b != null ? ` (book ${pick.b.toFixed(2)})` : ""}.`;
  const ogImageUrl = `/p/${data}/opengraph-image`;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: `${SITE_URL}/p/${data}`,
      siteName: "BankerAI",
      images: [{ url: ogImageUrl, width: 1200, height: 630 }],
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrl],
    },
    ...noindex,
  };
}

export default async function SharedPickPage({ params }: Props) {
  const { data } = await params;
  const pick = await decodeVerifiedPickParam(data);
  if (!pick) notFound();

  const conf = Math.round(pick.p * 100);
  const pickText = bookmakerSelectionLabel(pick.s, pick.m) || bookmakerMarketLabel(pick.m) || "Value pick";
  const dateStr = pick.d
    ? new Date(pick.d).toLocaleString("en-NG", {
        dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos",
      }) + " WAT"
    : null;

  return (
    <div className="min-h-screen bg-surface-base text-ink-primary">
      <div className="max-w-2xl mx-auto px-5 py-12">
        <Link href="/" className="inline-flex min-h-11 items-center text-caption text-ds-accent font-bold tracking-widest uppercase hover:brightness-125">
          ← BankerAI
        </Link>

        <div className="mt-6 card p-6 space-y-5">
          <div className="text-caption text-ink-tertiary uppercase tracking-widest">
            {(pick.f || pick.ln) && <><span>{pick.f}</span> <span>{pick.ln}</span></>}
            {dateStr && <> <span>·</span> <span className="text-ds-accent font-semibold normal-case tracking-normal">{dateStr}</span></>}
          </div>

          <p className="inline-flex w-fit items-center rounded-full border border-ng-green/40 bg-ng-green/10 px-3 py-1 text-caption font-bold text-ds-accent">
            Verified share snapshot
          </p>

          <h1 className="font-display text-3xl md:text-4xl font-extrabold leading-tight">
            {pick.h} <span className="text-ink-tertiary text-xl">vs</span> {pick.a}
          </h1>

          <div className="flex flex-wrap items-center gap-2">
            {pick.m && (
              <span className="text-caption uppercase tracking-widest bg-surface-hover border border-outline-subtle text-ink-secondary px-2.5 py-1 rounded-full font-semibold">
                {bookmakerMarketLabel(pick.m)}
              </span>
            )}
            <span className="text-caption bg-gradient-brand text-white px-2.5 py-1 rounded-full font-bold">
              {pickText}
            </span>
            <span className="text-caption bg-gold/15 text-ds-warn border border-gold/40 px-2.5 py-1 rounded-full font-bold tabular-nums">
              @ {pick.o.toFixed(2)}
            </span>
            {pick.b != null && (
              <span className="text-caption bg-surface-hover border border-outline-subtle text-ink-secondary px-2.5 py-1 rounded-full font-semibold tabular-nums">
                Book @ {pick.b.toFixed(2)}
              </span>
            )}
          </div>

          <div className="pt-2 border-t border-outline-subtle">
            <div className="text-caption text-ink-tertiary uppercase tracking-widest font-bold mb-2">
              Estimated chance
            </div>
            <div className="flex items-baseline gap-3">
              <div className="text-5xl font-display font-extrabold text-ds-accent tabular-nums">{conf}%</div>
              <div className="text-body-sm text-ink-secondary">for this prediction—not a guarantee.</div>
            </div>
          </div>

          <Link
            href="/picks"
            className="flex min-h-12 w-full items-center justify-center text-center bg-gradient-brand text-white font-bold px-4 py-3 rounded-md hover:brightness-110 transition-all"
          >
            See today&apos;s published picks →
          </Link>

          <p className="text-caption text-ink-tertiary text-center">
            This signed snapshot matched the slate available to the sharer when the link was created.
            Check the current picks page for later changes.
          </p>
        </div>

        <p className="mt-6 text-body-sm text-ink-tertiary text-center">
          BankerAI is an informational model. Bet responsibly.
        </p>
      </div>
    </div>
  );
}
