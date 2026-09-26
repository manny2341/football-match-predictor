import type { Metadata } from "next";
import Link from "next/link";
import { LEGAL_DOCS } from "@/components/legal/LegalDocument";
import { SUPPORT_EMAIL, supportMailto } from "@/lib/site";

/**
 * Index of the legal documents.
 *
 * Exists because there are now three of them and the footer only had room for
 * two. Reads from LEGAL_DOCS, so adding a document here, in the cross-links at
 * the foot of each page, and in the sitemap is one edit rather than four that
 * can drift apart.
 */
export const metadata: Metadata = {
  title: "Legal",
  description:
    "BankerAI's terms of service, privacy policy and responsible-use guidance in one place.",
  alternates: { canonical: "/legal" },
};

export default function LegalIndexPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-10 md:py-14">
      <header className="pb-6 border-b border-ds-border">
        <h1 className="font-display text-h1 font-bold text-ink-primary">Legal</h1>
        <p className="mt-2 max-w-xl text-body-sm text-ink-secondary leading-relaxed">
          The three documents that govern your use of BankerAI. Operated by
          999&nbsp;E.EMPIRE&nbsp;LIMITED (RC&nbsp;7102897), Nigeria.
        </p>
      </header>

      <ul className="mt-8 space-y-3">
        {LEGAL_DOCS.map((d) => (
          <li key={d.slug}>
            <Link
              href={`/${d.slug}`}
              className="card card-interactive block p-5 hover:border-ds-accent"
            >
              <h2 className="font-display text-h2 font-bold text-ink-primary">{d.title}</h2>
              <p className="mt-1.5 text-body-sm text-ink-secondary leading-relaxed">
                {d.summary}
              </p>
              <p className="mt-3 text-caption text-ds-subtle">
                Effective {d.effective} · Last updated {d.updated}
              </p>
            </Link>
          </li>
        ))}
      </ul>

      <p className="mt-8 text-ds-sm text-ds-subtle">
        Questions about any of these?{" "}
        <a
          href={supportMailto()}
          className="inline-flex min-h-11 items-center text-ds-accent underline underline-offset-4"
        >
          {SUPPORT_EMAIL}
        </a>
      </p>
    </div>
  );
}
