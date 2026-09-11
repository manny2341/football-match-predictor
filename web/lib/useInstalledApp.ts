"use client";

import { useEffect, useState } from "react";

/**
 * Is this running as the installed Android app rather than a browser tab?
 *
 * The Play listing declares no Play Billing, which means the app must not sell
 * digital goods. It is the same website either way, so the distinction has to
 * be made at runtime: a Trusted Web Activity reports display-mode standalone,
 * a Chrome tab does not.
 *
 * Deliberately false on the first render. The check touches window, so
 * evaluating it during SSR would either crash or — worse — let the checkout
 * flash on screen before being replaced. Starting false and correcting in an
 * effect means the app briefly shows nothing rather than briefly showing a
 * payment button inside a store app that says it has none.
 */
export function useInstalledApp(): boolean {
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      // iOS home-screen PWAs report this instead.
      (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
      // The TWA sets this referrer on launch.
      document.referrer.startsWith("android-app://");
    setInstalled(Boolean(standalone));
  }, []);

  return installed;
}
