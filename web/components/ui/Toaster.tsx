"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { onToast, type ToastItem } from "@/lib/toast";
import { Kbd } from "@/components/ui/Kbd";

const MAX_VISIBLE = 3;

/**
 * Renders toasts raised with toast() from lib/toast. Sits above the slip bar
 * and the tab bar on phones, bottom-centre on desktop. A toast pauses its
 * timer while hovered or focused, so an Undo is never pulled away from under
 * the pointer, and Ctrl/Cmd+Z runs the newest toast's action.
 */
export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const dismiss = useCallback((id: number) => {
    setItems((list) => list.filter((t) => t.id !== id));
  }, []);

  useEffect(() => onToast((item) => {
    setItems((list) => [...list, item].slice(-MAX_VISIBLE));
  }), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z" || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      // Leave the browser's own text undo alone inside fields.
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      const newest = [...itemsRef.current].reverse().find((t) => t.action);
      if (!newest?.action) return;
      event.preventDefault();
      newest.action.run();
      dismiss(newest.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dismiss]);

  return (
    <div
      className="pointer-events-none fixed inset-x-3 z-[60] flex flex-col items-center gap-2 bottom-[calc(136px+env(safe-area-inset-bottom,0px))] md:bottom-24"
      role="region"
      aria-label="Notifications"
    >
      {items.map((item) => <ToastRow key={item.id} item={item} onDone={dismiss} />)}
    </div>
  );
}

function ToastRow({ item, onDone }: { item: ToastItem; onDone: (id: number) => void }) {
  const [shown, setShown] = useState(false);
  const [paused, setPaused] = useState(false);
  const remaining = useRef(item.duration ?? (item.action ? 6000 : 4000));

  // Enter on the next frame so the transition runs; it is a transition, not
  // a keyframe, so a toast dismissed mid-entry reverses from where it is.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    const timer = window.setTimeout(() => leave(), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current -= Date.now() - started;
    };
  }, [paused]);

  function leave() {
    setShown(false);
    window.setTimeout(() => onDone(item.id), 200);
  }

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={`pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-ds-lg border border-ds-border-strong bg-ds-raised px-4 py-2.5 text-ds-sm text-ds-fg shadow-ds-card transition-[opacity,transform] duration-200 ease-out ${
        shown ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"
      }`}
    >
      <span className="min-w-0 flex-1">{item.message}</span>
      {item.action && (
        <button
          type="button"
          onClick={() => { item.action?.run(); leave(); }}
          className="hit-slop inline-flex min-h-9 shrink-0 items-center gap-2 rounded-ds-md px-2 font-semibold text-ds-accent hover:bg-ds-hover"
        >
          {item.action.label}
          <Kbd mod>Z</Kbd>
        </button>
      )}
      <button
        type="button"
        onClick={leave}
        aria-label="Dismiss"
        className="hit-slop inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-ds-md text-ds-muted hover:bg-ds-hover"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
