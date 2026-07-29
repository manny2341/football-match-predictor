"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Newspaper, RefreshCw } from "lucide-react";
import { Card } from "@/components/ui/Card";

/**
 * Football news — headlines only.
 *
 * We link out; we do not republish. Each row is a headline, when it was
 * published, who published it, and a link to their article. No standfirst, no
 * summary, no image — the API deliberately never sends them, so this page
 * could not display article text even if a future edit tried to.
 *
 * Every headline leaves the site. That is the point: the publisher keeps the
 * reader and the revenue, and we are a referrer rather than a rehost.
 */
interface NewsItem {
  title: string;
  url: string;
  source: string;
  published: string | null;
}

function ago(iso: string | null): string {
  if (!iso) return "";
  const mins = (Date.now() - new Date(iso).getTime()) / 60000;
  if (mins < 1) return "just now";
  if (mins < 60) return `${Math.round(mins)}m ago`;
  const hrs = mins / 60;
  if (hrs < 24) return `${Math.round(hrs)}h ago`;
  const days = Math.round(hrs / 24);
  return days === 1 ? "yesterday" : `${days}d ago`;
}

const SOURCE_TONE: Record<string, string> = {
  "BBC Sport": "text-ds-info",
  "The Guardian": "text-ds-accent",
};

const API = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";

export default function NewsPage() {
  const [items, setItems] = useState<NewsItem[] | null>(null);
  const [sources, setSources] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<string>("all");

  useEffect(() => {
    fetch(`${API}/news?limit=60`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => { setItems(d.items || []); setSources(d.sources || []); })
      .catch(() => setFailed(true));
  }, []);

  const shown = items?.filter((i) => filter === "all" || i.source === filter) ?? [];

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-5">
      <header>
        <h1 className="text-ds-xl font-bold text-ds-fg">Football news</h1>
        <p className="mt-1 text-ds-sm text-ds-muted">
          Headlines from the football press. Every story opens on the
          publisher&apos;s own site.
        </p>
      </header>

      {sources.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by source">
          {["all", ...sources].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setFilter(s)}
              aria-pressed={filter === s}
              className={`min-h-[36px] px-3 rounded-ds-full border text-ds-xs font-medium transition-colors duration-ds ${
                filter === s
                  ? "bg-ds-hover border-ds-border-strong text-ds-fg"
                  : "border-ds-border text-ds-muted hover:text-ds-fg hover:bg-ds-hover"
              }`}
            >
              {s === "all" ? "All sources" : s}
            </button>
          ))}
        </div>
      )}

      {failed ? (
        <Card>
          <p className="text-ds-sm text-ds-muted">
            Couldn&apos;t reach the news feed just now. Nothing is cached locally, so
            rather than show you stale headlines this page stays empty until it
            reconnects.
          </p>
        </Card>
      ) : items === null ? (
        <div className="space-y-2" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-16 rounded-ds-lg bg-ds-hover animate-pulse" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <Card>
          <p className="text-ds-sm text-ds-muted">No headlines from this source right now.</p>
        </Card>
      ) : (
        <ul className="divide-y divide-ds-border border border-ds-border rounded-ds-lg overflow-hidden">
          {shown.map((it) => (
            <li key={it.url}>
              <a
                href={it.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex items-start gap-3 p-4 min-h-[56px] bg-ds-raised hover:bg-ds-hover transition-colors duration-ds"
              >
                <Newspaper
                  size={15}
                  strokeWidth={2}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-ds-subtle"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-ds-sm text-ds-fg leading-snug">
                    {it.title}
                  </span>
                  <span className="mt-1 flex items-center gap-2 text-ds-xs text-ds-subtle">
                    <span className={`font-medium ${SOURCE_TONE[it.source] ?? "text-ds-muted"}`}>
                      {it.source}
                    </span>
                    {it.published && (
                      <>
                        <span aria-hidden="true">·</span>
                        <time dateTime={it.published} className="tabular-nums">
                          {ago(it.published)}
                        </time>
                      </>
                    )}
                  </span>
                </span>
                {/* Announced, because "opens on another site" is information a
                    screen-reader user needs before activating the link. */}
                <ExternalLink
                  size={14}
                  strokeWidth={2}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-ds-subtle group-hover:text-ds-fg transition-colors duration-ds"
                />
                <span className="sr-only">(opens {it.source} in a new tab)</span>
              </a>
            </li>
          ))}
        </ul>
      )}

      <Card density="compact">
        <p className="text-ds-xs text-ds-subtle leading-relaxed">
          <b className="text-ds-muted">About these headlines.</b> BankerAI shows the
          headline, the time and the publisher, then sends you to their article. We do
          not reproduce any part of the story, and we are not affiliated with, endorsed
          by, or a source of this reporting. All rights remain with the publisher.
          {items && (
            <span className="mt-1 flex items-center gap-1.5">
              <RefreshCw size={11} strokeWidth={2} aria-hidden="true" />
              Refreshed at most every 10 minutes.
            </span>
          )}
        </p>
      </Card>
    </div>
  );
}
