import Link from "next/link";

export const APP_VERSION = "1.0.0";
// Timestamp of the last model retrain committed to main. Manual for now;
// wire to /me or a /meta endpoint when we ship weekly retrains.
export const LAST_AI_UPDATE = "2026-07-26";

export function MoreFooter() {
  const dateFmt = new Date(LAST_AI_UPDATE).toLocaleDateString(undefined, {
    day: "numeric", month: "short", year: "numeric",
  });
  return (
    <div className="pt-2 space-y-2.5">
      <div className="flex items-center justify-between text-caption text-ink-tertiary px-1">
        <span>BankerAI v{APP_VERSION}</span>
        <span title="Last time the model artifacts were refreshed">
          AI updated <span className="text-ink-secondary">{dateFmt}</span>
        </span>
      </div>
      <div className="flex items-center justify-center gap-3 text-caption text-ink-tertiary">
        <Link href="/privacy" className="hover:text-ink-primary transition-colors">
          Privacy Policy
        </Link>
        <span className="opacity-40" aria-hidden="true">·</span>
        <Link href="/terms" className="hover:text-ink-primary transition-colors">
          Terms of Service
        </Link>
        <span className="opacity-40" aria-hidden="true">·</span>
        {/* Mobile is where most of this audience reads. The three documents
            are one tap apart here as well as in the desktop footer. */}
        <Link href="/legal" className="hover:text-ink-primary transition-colors">
          Legal
        </Link>
      </div>
    </div>
  );
}
