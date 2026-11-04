"use client";

import { useEffect, useState, type ReactNode } from "react";

/** True on Apple platforms, where the modifier is ⌘ rather than Ctrl. */
export function useIsMac(): boolean {
  const [mac, setMac] = useState(false);
  useEffect(() => {
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
    const platform = nav.userAgentData?.platform || navigator.platform || navigator.userAgent;
    setMac(/mac|iphone|ipad|ipod/i.test(platform));
  }, []);
  return mac;
}

/**
 * A keyboard shortcut hint. Hidden on touch screens, where there is no
 * keyboard to press it on. `mod` renders ⌘ on Apple devices and Ctrl elsewhere.
 */
export function Kbd({ children, mod = false, className = "" }: { children: ReactNode; mod?: boolean; className?: string }) {
  const mac = useIsMac();
  return (
    <kbd
      className={`hidden min-w-[1.5rem] items-center justify-center gap-0.5 rounded-ds-sm border border-ds-border bg-ds-inset px-1.5 font-sans text-[11px] font-semibold leading-5 text-ds-muted [@media(pointer:fine)]:inline-flex ${className}`}
    >
      {mod && <span aria-hidden="true">{mac ? "⌘" : "Ctrl"}</span>}
      {mod && <span className="sr-only">{mac ? "Command" : "Control"} plus</span>}
      {children}
    </kbd>
  );
}
