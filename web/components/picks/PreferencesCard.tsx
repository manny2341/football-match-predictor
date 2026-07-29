import { Target } from "lucide-react";
import Link from "next/link";

export function PreferencesCard() {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-ng-green/30 bg-gradient-to-br from-ng-green/12 via-surface-hover to-surface-hover p-5">
      <div className="absolute -top-14 -right-14 w-40 h-40 rounded-full bg-gradient-brand opacity-15 blur-3xl pointer-events-none" aria-hidden="true" />
      <div className="relative flex items-start gap-4">
        <div className="shrink-0 w-12 h-12 rounded-2xl bg-ng-green/15 border border-ng-green/40 grid place-items-center text-2xl shadow-glow-brand"><Target size={16} strokeWidth={2} aria-hidden="true" /></div>
        <div className="flex-1 min-w-0">
          <h3 className="font-display font-bold text-ink-primary text-lg leading-tight">
            Personalise Your AI Feed
          </h3>
          <p className="text-body-sm text-ink-secondary mt-1 leading-relaxed">
            Choose your favourite leagues, risk profile and betting style to get sharper,
            more relevant recommendations every day.
          </p>
          <Link
            href="/settings"
            className="mt-3 inline-flex items-center gap-1.5 bg-gradient-brand text-white font-semibold text-body-sm px-4 py-2.5 rounded-xl shadow-glow-brand hover:brightness-110 active:scale-[0.97] transition-all duration-200"
          >
            Personalise Now
            <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
