"use client";

import { Bot } from "lucide-react";
import { useState } from "react";
import type { EnrichedReason } from "@/lib/reasons";

interface Props {
  reasons: EnrichedReason[];
  personalTag?: string;   // e.g. "Matches your Balanced Risk profile"
}

/**
 * Premium AI explanation block. Shows a one-line summary + expandable
 * bullet list of the reasons the model backed this selection.
 */
export function AIInsightPanel({ reasons, personalTag }: Props) {
  const [open, setOpen] = useState(false);
  const preview = reasons.slice(0, 2);
  const rest = reasons.slice(2);
  const hasMore = rest.length > 0;

  return (
    <div className="relative overflow-hidden rounded-2xl border border-info/25 bg-gradient-to-br from-info/8 via-transparent to-transparent p-3.5">
      <div className="flex items-center gap-2 mb-2">
        <span
          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-info/15 border border-info/40 text-info text-[10px] font-bold uppercase tracking-widest"
          aria-hidden="true"
        >
          <Bot size={16} strokeWidth={2} aria-hidden="true" /> AI Insight
        </span>
        {personalTag && (
          <span className="text-caption text-ink-tertiary truncate">{personalTag}</span>
        )}
      </div>

      <ul className="space-y-2 text-body-sm text-ink-primary leading-relaxed">
        {preview.map((r, i) => (
          <li key={i} className="flex gap-2.5">
            <span className="shrink-0 leading-6" aria-hidden="true">{r.icon}</span>
            <span>{r.text}</span>
          </li>
        ))}
        {/* The honest version of an "AI is thinking" moment: the reasons
            stagger in, but every line is a real model input the pick already
            carried. Nothing here implies work happening now. */}
        {open && rest.map((r, i) => (
          <li key={`x${i}`} className="flex gap-2.5 motion-rise"
              style={{ animationDelay: `calc(var(--motion-stagger) * ${Math.min(i, 6)})` }}>
            <span className="shrink-0 leading-6" aria-hidden="true">{r.icon}</span>
            <span>{r.text}</span>
          </li>
        ))}
      </ul>

      {hasMore && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="motion-press mt-2.5 min-h-11 text-caption font-semibold text-info hover:brightness-125 inline-flex items-center gap-1"
        >
          {open ? "Show less" : `Show ${rest.length} more reason${rest.length > 1 ? "s" : ""}`}
          <span aria-hidden="true" className={`transition-transform duration-ds ease-ds ${open ? "rotate-180" : ""}`}>▾</span>
        </button>
      )}
    </div>
  );
}
