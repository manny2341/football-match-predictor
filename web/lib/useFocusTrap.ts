"use client";

import { useEffect, type RefObject } from "react";

/**
 * Trap focus inside an open dialog, and give it back on close.
 *
 * Nothing in the app did this — FeedbackModal and the mobile More sheet both
 * handle Escape but let Tab walk out into the page behind them, which for a
 * keyboard or screen-reader user means the dialog is open but their cursor is
 * somewhere they cannot see. Written here as a hook so the next dialog gets it
 * for free rather than reimplementing half of it.
 */
export function useFocusTrap(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  onClose?: () => void,
) {
  useEffect(() => {
    if (!active || typeof document === "undefined") return;
    const node = ref.current;
    if (!node) return;

    // Remember where focus came from so it can be handed back — landing at the
    // top of the document after closing is disorienting.
    const previous = document.activeElement as HTMLElement | null;

    const selector =
      'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])';
    const focusable = () =>
      Array.from(node.querySelectorAll<HTMLElement>(selector)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );

    // Focus the panel itself rather than its first button: a screen reader
    // then reads the dialog's label before its controls.
    (node.tabIndex = -1), node.focus({ preventScroll: true });

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose?.();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      previous?.focus?.({ preventScroll: true });
    };
  }, [ref, active, onClose]);
}
