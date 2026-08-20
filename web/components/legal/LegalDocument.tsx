import Link from "next/link";

/**
 * Shared shell for the legal documents.
 *
 * Deliberately a server component with no interactivity. /privacy and /terms
 * were the two lightest routes in the app — 164 B of route JavaScript, static,
 * no hydration — and that is the right shape for text that never changes
 * between readers. A sticky table of contents with scroll-spy would have cost
 * that for documents of ~700 words, which is not a trade worth making.
 *
 * The title block exists because the old pages opened with a bare <h1> and a
 * date, and nothing told a reader which of several documents they had landed
 * on or where the others were.
 */

export interface LegalDoc {
  slug: string;
  title: string;
  /** One line under the title. Says what the document is for, in plain words. */
  summary: string;
  effective: string;
  updated: string;
}

/** Every legal document, in the order the hub lists them.
 *
 *  One array so the hub, the cross-links at the foot of each document and the
 *  sitemap cannot disagree about what exists — the failure mode being a policy
 *  that is linked from one place, missing from another, and therefore never
 *  found by the person looking for it. */
export const LEGAL_DOCS: LegalDoc[] = [
  {
    slug: "terms",
    title: "Terms of Service",
    summary: "What BankerAI is, what it is not, and the rules for using it.",
    // Left exactly as published. This reads oddly — updated three weeks before
    // it took effect — but the dates on a legal document are a statement of
    // record, not a typo to be quietly corrected in a styling change.
    effective: "15 August 2026",
    updated: "25 July 2026",
  },
  {
    slug: "privacy",
    title: "Privacy Policy",
    summary: "What we collect, who processes it, and your rights under the NDPR.",
    effective: "15 August 2026",
    updated: "17 August 2026",
  },
  {
    slug: "responsible-use",
    title: "Responsible Use",
    summary: "Predictions are probabilities, not certainties. How to keep it that way.",
    effective: "20 August 2026",
    updated: "20 August 2026",
  },
];

export function LegalDocument({
  doc,
  children,
}: {
  doc: LegalDoc;
  children: React.ReactNode;
}) {
  const others = LEGAL_DOCS.filter((d) => d.slug !== doc.slug);

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 md:py-14">
      <Link
        href="/legal"
        className="text-ds-sm text-ds-subtle hover:text-ink-primary transition-colors"
      >
        ← All legal documents
      </Link>

      <header className="mt-5 pb-6 border-b border-ds-border">
        <h1 className="font-display text-h1 font-bold text-ink-primary">{doc.title}</h1>
        <p className="mt-2 text-body-sm text-ink-secondary leading-relaxed">{doc.summary}</p>
        <p className="mt-3 text-caption text-ds-subtle">
          Effective {doc.effective} · Last updated {doc.updated}
        </p>
      </header>

      <div className="legal-prose mt-8">{children}</div>

      <footer className="mt-14 pt-6 border-t border-ds-border">
        <h2 className="font-display text-ds-sm font-semibold text-ink-primary">
          Related documents
        </h2>
        <ul className="mt-3 space-y-2">
          {others.map((d) => (
            <li key={d.slug}>
              <Link
                href={`/${d.slug}`}
                className="text-ds-sm text-ds-accent underline underline-offset-4 hover:brightness-110"
              >
                {d.title}
              </Link>
              <span className="text-ds-sm text-ds-subtle"> — {d.summary}</span>
            </li>
          ))}
        </ul>
      </footer>
    </div>
  );
}

/**
 * A numbered or named clause.
 *
 * The id is what makes a clause citable — "see the Retention section" is a
 * worse answer to a support question than a link that lands on it.
 */
export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}
