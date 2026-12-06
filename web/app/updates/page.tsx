import type { Metadata } from "next";
import Link from "next/link";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { MarkUpdatesSeen } from "./MarkUpdatesSeen";
import { RetryUpdates } from "./RetryUpdates";
import { serverRenderHeaders } from "@/lib/serverAuth";

/**
 * Product updates — what changed, in plain language.
 *
 * Separate from /notifications on purpose. That page explains which contact
 * channels actually exist. This one is content: what we shipped.
 *
 * Server-rendered from the API rather than a committed markdown file, so
 * publishing an update does not require a deploy. Coupling "tell users what
 * changed" to "ship code" guarantees the note goes out late or not at all.
 */
// Render the shell per request so an API outage is not cached as the page for
// five minutes. The successful announcements fetch below still has a 5-minute
// data cache.
export const dynamic = "force-dynamic";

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
      headers: serverRenderHeaders(),
      // The API already owns the five-minute public cache. Avoid a second
      // frontend cache so a failed request can be retried immediately.
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    if (!r.ok) throw new Error(String(r.status));
    const data = await r.json();
    return { updates: normaliseUpdates(data?.updates), reachable: true };
  } catch {
    // An unreachable API must not render as "we have never shipped anything".
    return { updates: [], reachable: false };
  }
}

function normaliseUpdates(value: unknown): Update[] {
  if (!Array.isArray(value)) return [];
  const updates: Update[] = [];
  const seen = new Set<string>();
  for (const raw of value.slice(0, 30)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    if (
      typeof item.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.slug)
      || typeof item.title !== "string" || !item.title.trim()
      || typeof item.summary !== "string"
      || typeof item.body !== "string"
      || typeof item.category !== "string"
      || typeof item.published_at !== "string"
      || Number.isNaN(new Date(item.published_at).getTime())
      || seen.has(item.slug)
    ) continue;
    seen.add(item.slug);
    updates.push({
      slug: item.slug,
      title: item.title.trim().slice(0, 140),
      summary: item.summary.trim().slice(0, 300),
      body: item.body.slice(0, 8000),
      category: item.category,
      published_at: item.published_at,
    });
  }
  return updates;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" });
}

const MARKDOWN_COMPONENTS: Components = {
  // Update authors can use Markdown headings without creating a second H1 or
  // breaking the page outline.
  h1: ({ children }) => <h3 className="font-display text-ds-base font-bold">{children}</h3>,
  h2: ({ children }) => <h3 className="font-display text-ds-base font-bold">{children}</h3>,
  h3: ({ children }) => <h3 className="font-display text-ds-base font-bold">{children}</h3>,
  h4: ({ children }) => <h4 className="font-display text-ds-sm font-bold">{children}</h4>,
  a: ({ href = "", children }) => {
    const allowed = href.startsWith("/") || href.startsWith("#")
      || /^https?:\/\//i.test(href) || href.startsWith("mailto:");
    const external = /^https?:\/\//i.test(href);
    return (
      <a
        href={allowed ? href : "#"}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener noreferrer" : undefined}
      >
        {children}
      </a>
    );
  },
  // Remote images in release notes would double as tracking pixels. Keep the
  // author's useful alt text without loading an unreviewed asset.
  img: ({ alt }) => <span className="text-ds-muted">[Image omitted{alt ? `: ${alt}` : ""}]</span>,
  table: ({ children }) => (
    <div className="overflow-x-auto rounded-ds-sm border border-ds-border">
      <table className="min-w-full">{children}</table>
    </div>
  ),
};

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
        <div role="alert" className="mt-8 rounded-2xl border border-ds-border bg-ds-raised p-5">
          <p className="text-ds-sm text-ds-muted">
            Updates could not be loaded just now. This is a connection problem,
            not an empty changelog.
          </p>
          <RetryUpdates />
        </div>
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
              <p className="mt-2 text-ds-sm text-ds-muted leading-relaxed">{u.summary}</p>

              <div className="mt-4 space-y-3 text-ds-sm leading-relaxed text-ds-fg/90
                              [&_a]:underline [&_a]:underline-offset-2
                              [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-2
                              [&_strong]:font-semibold [&_code]:text-ds-accent
                              [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:rounded-ds-sm [&_pre]:bg-ds-base [&_pre]:p-3">
                <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
                  {u.body}
                </ReactMarkdown>
              </div>
            </article>
          );
        })}
      </div>

      <p className="mt-10 text-ds-xs text-ds-muted">
        Looking for contact and notification options?{" "}
        <Link href="/notifications" className="underline underline-offset-2 hover:text-ds-fg">
          See channel availability
        </Link>
        .
      </p>
    </div>
  );
}
