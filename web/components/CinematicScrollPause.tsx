"use client";

import { useEffect } from "react";

/**
 * Marks the document while it is scrolling so the cinematic background can
 * hold still (globals.css, `:root[data-scrolling]`).
 *
 * The stadium picture, its light pass and the panel glow animate forever, and
 * the page-tall glass panel blurs whatever is behind it. Every animation frame
 * therefore repainted the whole panel, and on laptop integrated graphics the
 * repaint fell behind the scroll: pick cards went blank and came back
 * (tester report, 19 Nov 2026). Holding the motion only while scrolling keeps
 * the scene alive at rest.
 */
export function CinematicScrollPause() {
  useEffect(() => {
    const root = document.documentElement;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      if (!root.hasAttribute("data-scrolling")) root.setAttribute("data-scrolling", "");
      clearTimeout(timer);
      timer = setTimeout(() => root.removeAttribute("data-scrolling"), 200);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      clearTimeout(timer);
      root.removeAttribute("data-scrolling");
    };
  }, []);
  return null;
}
