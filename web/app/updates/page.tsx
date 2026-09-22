import type { Metadata } from "next";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { MarkUpdatesSeen } from "./MarkUpdatesSeen";

/**
 * Product updates — what changed, in plain language.
 *
 * Separate from /notifications on purpose. That page is channel preferences:
 * which way we may contact you. This one is content: what we shipped. Putting
 * a feed inside a settings screen would have made both harder to find.
 *
 * Server-rendered from the API rather than a committed markdown file, so
 * publishing an update does not require a deploy. Coupling "tell users what
 * changed" to "ship code" guarantees the note goes out late or not at all.
 */
export const revalidate = 300;

export const metadata: Metadata = {
  title: "Product updates",
  description:
    "What's new in BankerAI — new leagues and competitions, model changes, and fixes. Written in plain language, newest first.",
  alternates: { canonical: "/updates" },
};

interface Update {
  slug: string;
  title: string;
  summary: string;
  body: string;
  category: string;
  published_at: string;
}

const API_BASE = (process.env.NEXT_PUBLIC_API_URL
  || "https://bankerai-production.up.railway.app").trim().replace(/\/+$/, "");

/** Category chips. Deliberately few — a changelog with eleven labels is a
 *  taxonomy nobody reads. */
const CATEGORY: Record<string, { label: string; className: string }> = {
  feature:  { label: "New feature", className: "border-ds-accent/40 bg-ds-accent/10 text-ds-accent" },
  coverage: { label: "Coverage",    className: "border-ds-accent/40 bg-ds-accent/10 text-ds-accent" },
  fix:      { label: "Fix",         className: "border-ds-border bg-ds-base text-ds-muted" },
  update:   { label: "Update",      className: "border-ds-border bg-ds-base text-ds-muted" },
};

async function getUpdates(): Promise<{ updates: Update[]; reachable: boolean }> {
  try {
    const r = await fetch(`${API_BASE}/announcements`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(6000),
    });
    if (!r.ok) throw new Error(String(r.status));
    const d = await r.json();
    return { updates: (d.updates ?? []) as Update[], reachable: true };
  } catch {
    // An unreachable API must not render as "we have never shipped anything".
    return { updates: [], reachable: false };
  }
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" });
}

export default async function UpdatesPage() {
  const { updates, reachable } = await getUpdates();
  const latest = updates[0]?.published_at ?? "";

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 md:py-14">
      {/* Records the newest update this reader has seen, so the nav dot
          clears. Client-only and per-device — see MarkUpdatesSeen. */}
      <MarkUpdatesSeen latest={latest} />

      <header className="max-w-2xl">
        <h1 className="font-display text-ds-xl font-bold text-ds-fg">Product updates</h1>
        <p className="mt-3 text-ds-sm text-ds-muted leading-relaxed">
          What we&apos;ve shipped, newest first — new competitions, model changes and
          fixes. No marketing, no roadmap promises: this is the record of what
          actually changed.
        </p>
      </header>

      {!reachable && (
        <p className="mt-8 rounded-2xl border border-ds-border bg-ds-raised p-5 text-ds-sm text-ds-muted">
          Updates could not be loaded just now. This is a connection problem, not
          an empty changelog — try again in a moment.
        </p>
      )}

      {reachable && updates.length === 0 && (
        <p className="mt-8 text-ds-sm text-ds-muted">No updates published yet.</p>
      )}

      <div className="mt-8 space-y-4">
        {updates.map((u) => {
          const cat = CATEGORY[u.category] ?? CATEGORY.update;
          return (
            <article
              key={u.slug}
              id={u.slug}
              className="rounded-2xl border border-ds-border bg-ds-raised p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest ${cat.className}`}>
                  {cat.label}
                </span>
                <time dateTime={u.published_at} className="text-ds-xs text-ds-muted tabular-nums">
                  {formatDate(u.published_at)}
                </time>
              </div>

              <h2 className="mt-3 font-display text-ds-lg font-bold text-ds-fg">
                {u.title}
              </h2>
              <p className="mt-1.5 text-ds-sm text-ds-muted leading-relaxed">{u.summary}</p>

              <div className="mt-4 space-y-3 text-ds-sm leading-relaxed text-ds-fg/90
                              [&_a]:underline [&_a]:underline-offset-2
                              [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5
                              [&_strong]:font-semibold [&_code]:text-ds-accent">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{u.body}</ReactMarkdown>
              </div>
            </article>
          );
        })}
      </div>

      <p className="mt-10 text-ds-xs text-ds-muted">
        Want a nudge when something ships?{" "}
        <Link href="/notifications" className="underline underline-offset-2 hover:text-ds-fg">
          Choose how we contact you
        </Link>
        .
      </p>
    </div>
  );
}
