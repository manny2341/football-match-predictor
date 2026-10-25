"use client";

import { useMemo, useState } from "react";
import { Download, Search, X } from "lucide-react";
import { HANDBOOK, HANDBOOK_GROUPS, type HandbookSection } from "@/lib/handbook";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

/**
 * The handbook, searchable.
 *
 * The PDF stays — people want something to keep — but a PDF cannot be searched
 * from inside the product, cannot be linked to a specific answer, and is
 * invisible to screen readers and search engines. This page is the same
 * material as real HTML, and the download sits alongside it.
 *
 * Search matches title, body and a keyword list, so typing "acca", "parlay" or
 * "vig" finds the right section even though none of those words appear in the
 * prose that answers them.
 */
function highlight(text: string, q: string) {
  if (!q) return text;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i === -1) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark className="bg-ds-accent/25 text-ds-fg rounded-ds-sm px-0.5">
        {text.slice(i, i + q.length)}
      </mark>
      {text.slice(i + q.length)}
    </>
  );
}

function matches(s: HandbookSection, q: string) {
  const hay = [s.title, s.group, ...s.keywords, ...s.body].join(" ").toLowerCase();
  return hay.includes(q.toLowerCase());
}

export default function HandbookPage() {
  const [q, setQ] = useState("");
  const query = q.trim();

  const results = useMemo(
    () => (query ? HANDBOOK.filter((s) => matches(s, query)) : HANDBOOK),
    [query],
  );

  const grouped = useMemo(() => {
    return HANDBOOK_GROUPS.map((g) => ({
      group: g,
      items: results.filter((s) => s.group === g),
    })).filter((g) => g.items.length > 0);
  }, [results]);

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-6">
      <header>
        <h1 className="text-ds-xl font-bold text-ds-fg">Handbook</h1>
        <p className="mt-1 text-ds-sm text-ds-muted">
          How the model works, what it can&apos;t do, and how to read what it gives you.
        </p>
      </header>

      {/* Search */}
      <div className="relative">
        <Search
          size={16}
          strokeWidth={2}
          aria-hidden="true"
          className="absolute left-3 top-1/2 -translate-y-1/2 text-ds-subtle pointer-events-none"
        />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search the handbook — try “acca”, “edge”, “injuries”"
          aria-label="Search the handbook"
          className="w-full min-h-[44px] rounded-ds-md border border-ds-border bg-ds-inset pl-9 pr-12 text-ds-sm text-ds-fg placeholder:text-ds-subtle focus:border-ds-accent transition-colors duration-ds"
        />
        {q && (
          <button
            type="button"
            onClick={() => setQ("")}
            aria-label="Clear search"
            className="absolute right-0 top-1/2 -translate-y-1/2 w-11 h-11 grid place-items-center rounded-ds-sm text-ds-subtle hover:text-ds-fg hover:bg-ds-hover transition-colors duration-ds"
          >
            <X size={15} strokeWidth={2} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Result count is announced, so a screen-reader user knows the list
          changed after typing rather than being left in silence. */}
      <p className="text-ds-xs text-ds-subtle" role="status" aria-live="polite">
        {query
          ? `${results.length} section${results.length === 1 ? "" : "s"} match “${query}”`
          : `${HANDBOOK.length} sections`}
      </p>

      {results.length === 0 ? (
        <Card>
          <p className="text-ds-sm text-ds-muted">
            Nothing matches “{query}”. The handbook covers how predictions are made, what
            the model uses, how to read estimated chance and published performance, and what it can&apos;t do.
          </p>
        </Card>
      ) : (
        grouped.map(({ group, items }) => (
          <section key={group} className="space-y-3">
            <h2 className="text-ds-xs font-semibold uppercase tracking-wide text-ds-subtle">
              {group}
            </h2>
            {items.map((s) => (
              <Card key={s.id} as="article">
                <h3 id={s.id} className="text-ds-lg font-semibold text-ds-fg scroll-mt-20">
                  {highlight(s.title, query)}
                </h3>
                <div className="mt-2 space-y-2">
                  {s.body.map((p, i) => (
                    <p key={i} className="text-ds-sm text-ds-muted leading-relaxed">
                      {highlight(p, query)}
                    </p>
                  ))}
                </div>
              </Card>
            ))}
          </section>
        ))
      )}

      <Card density="compact">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-ds-sm text-ds-muted">
            Prefer something to keep? The same material as a PDF.
          </p>
          <a href="/bankerai-handbook.pdf" target="_blank" rel="noopener noreferrer">
            <Button variant="secondary" icon={Download}>Download PDF</Button>
          </a>
        </div>
      </Card>
    </div>
  );
}
