import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { decodePickToken } from "@/lib/shareLink";

interface Props {
  params: Promise<{ data: string }>;
}

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { data } = await params;
  const pick = decodePickToken(data);
  if (!pick) return { title: "BankerAI" };
  const conf = Math.round(pick.p * 100);
  const title = `${pick.h} vs ${pick.a} — ${pick.s || pick.m || "value pick"}`;
  const description = `BankerAI model rates this pick at ${conf}% confidence · fair odds ${pick.o.toFixed(2)}${pick.b != null ? ` (book ${pick.b.toFixed(2)})` : ""}.`;
  const ogImageUrl = `/p/${data}/opengraph-image`;
  return {
    title: `${title} · BankerAI`,
    description,
    openGraph: {
      title,
      description,
      url: `https://bankerai.ng/p/${data}`,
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
  };
}

export default async function SharedPickPage({ params }: Props) {
  const { data } = await params;
  const pick = decodePickToken(data);
  if (!pick) notFound();

  const conf = Math.round(pick.p * 100);
  const pickText = pick.s || pick.m || "Value pick";
  const dateStr = pick.d
    ? new Date(pick.d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : null;

  return (
    <main className="min-h-screen bg-surface-base text-ink-primary">
      <div className="max-w-2xl mx-auto px-5 py-12">
        <Link href="/" className="text-caption text-ng-green-light font-bold tracking-widest uppercase hover:brightness-125">
          ← BankerAI
        </Link>

        <div className="mt-6 card p-6 space-y-5">
          <div className="text-caption text-ink-tertiary uppercase tracking-widest">
            <span>{pick.f}</span> <span>{pick.ln}</span>
            {dateStr && <> <span>·</span> <span className="text-ng-green-light font-semibold normal-case tracking-normal">{dateStr}</span></>}
          </div>

          <h1 className="font-display text-3xl md:text-4xl font-extrabold leading-tight">
            {pick.h} <span className="text-ink-tertiary text-xl">vs</span> {pick.a}
          </h1>

          <div className="flex flex-wrap items-center gap-2">
            {pick.m && (
              <span className="text-caption uppercase tracking-widest bg-surface-hover border border-outline-subtle text-ink-secondary px-2.5 py-1 rounded-full font-semibold">
                {pick.m}
              </span>
            )}
            <span className="text-caption bg-gradient-brand text-white px-2.5 py-1 rounded-full font-bold">
              {pickText}
            </span>
            <span className="text-caption bg-gold/15 text-gold border border-gold/40 px-2.5 py-1 rounded-full font-bold tabular-nums">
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
              Model confidence
            </div>
            <div className="flex items-baseline gap-3">
              <div className="text-5xl font-display font-extrabold text-ng-green-light tabular-nums">{conf}%</div>
              <div className="text-body-sm text-ink-secondary">against a fair-market baseline.</div>
            </div>
          </div>

          <Link
            href="/picks"
            className="block w-full text-center bg-gradient-brand text-white font-bold py-3 rounded-md hover:brightness-110 transition-all"
          >
            See all today's picks →
          </Link>
        </div>

        <p className="mt-6 text-body-sm text-ink-tertiary text-center">
          BankerAI is an informational model. Bet responsibly.
        </p>
      </div>
    </main>
  );
}
