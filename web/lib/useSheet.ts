"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";

/** Pull down at least this far, or flick faster than this, to dismiss. */
const DISMISS_DISTANCE = 120; // px
const DISMISS_VELOCITY = 0.6; // px per ms, measured over the last move
const CLOSE_MS = 280;
const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

/**
 * Behaviour shared by every bottom sheet:
 *
 * - Interruptible motion. Open and close are CSS transitions, not keyframes,
 *   so closing a sheet halfway through opening reverses it from where it is,
 *   and a sheet released mid-drag animates on from the finger's position.
 * - Swipe to dismiss on the grip, by distance or by flick speed.
 * - Predictive back. Opening pushes a history entry, so Android's back
 *   gesture (and the browser Back button) closes the sheet instead of leaving
 *   the page. The entry copies Next's own history state: popping back into
 *   an entry without it makes the App Router reload the page.
 * - Escape to close and a locked page scroll while open.
 *
 * `mounted` stays true through the closing transition; render on it, not on
 * `open`.
 */
export function useSheet(open: boolean, onClose: () => void) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);
  const track = useRef({ startY: 0, lastY: 0, lastT: 0, velocity: 0 });
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // Set when the sheet is closing because the app is navigating away, so the
  // cleanup must not pop history (the pop would land after the navigation
  // and undo it).
  const leaving = useRef(false);

  // Mount, then show on the frame after the closed position has painted, so
  // the entry transitions. On close, stay mounted until the exit finishes.
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    setShown(false);
    const timer = window.setTimeout(() => { setMounted(false); setDrag(0); }, CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open || !mounted) return;
    let second = 0;
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setShown(true)); });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, [open, mounted]);

  // Back gesture closes the sheet.
  useEffect(() => {
    if (!open) return;
    const id = Math.random().toString(36).slice(2);
    leaving.current = false;
    window.history.pushState({ ...(window.history.state ?? {}), bankeraiSheet: id }, "");
    const onPop = () => {
      if (window.history.state?.bankeraiSheet !== id) onCloseRef.current();
    };
    // A same-tab link click inside the sheet is a navigation, not a dismissal.
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (link && link.target !== "_blank" && link.origin === window.location.origin) leaving.current = true;
    };
    window.addEventListener("popstate", onPop);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("popstate", onPop);
      document.removeEventListener("click", onClick, true);
      // Closed by a button, a backdrop tap or Escape: drop the entry we added.
      if (!leaving.current && window.history.state?.bankeraiSheet === id) window.history.back();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onCloseRef.current(); };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open]);

  const grip = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button) return;
      const now = performance.now();
      track.current = { startY: event.clientY, lastY: event.clientY, lastT: now, velocity: 0 };
      setDragging(true);
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (!dragging) return;
      const now = performance.now();
      const t = track.current;
      t.velocity = (event.clientY - t.lastY) / Math.max(1, now - t.lastT);
      t.lastY = event.clientY;
      t.lastT = now;
      setDrag(Math.max(0, event.clientY - t.startY));
    },
    onPointerUp(event: PointerEvent<HTMLElement>) { release(event); },
    onPointerCancel(event: PointerEvent<HTMLElement>) { release(event); },
  };

  function release(event: PointerEvent<HTMLElement>) {
    if (!dragging) return;
    setDragging(false);
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* already released */ }
    const t = track.current;
    if (t.lastY - t.startY > DISMISS_DISTANCE || t.velocity > DISMISS_VELOCITY) onCloseRef.current();
    else setDrag(0);
  }

  const sheetStyle: CSSProperties = {
    transform: shown ? `translateY(${drag}px)` : "translateY(100%)",
    transition: dragging ? "none" : `transform ${CLOSE_MS}ms ${EASE}`,
  };
  const backdropStyle: CSSProperties = {
    opacity: shown ? Math.max(0.2, 1 - drag / 500) : 0,
    transition: dragging ? "none" : `opacity ${CLOSE_MS}ms ease`,
  };

  /** Call before closing for a programmatic navigation (router.push or
   *  replace), so the history entry is navigated over rather than popped. */
  function leave() { leaving.current = true; }

  return { mounted, grip, sheetStyle, backdropStyle, leave };
}
