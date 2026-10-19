"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { api } from "@/lib/api";
import { useSession } from "@/lib/useSession";

/**
 * First-party signed-in activity used only for retention frequency decisions.
 * Query strings and IP addresses are intentionally excluded.
 */
export function ProductActivityTracker() {
  const pathname = usePathname();
  const { user, loading } = useSession();
  const last = useRef("");

  useEffect(() => {
    const email = user?.email;
    if (loading || !email) return;
    const key = `${email}:${pathname}`;
    if (last.current === key) return;
    last.current = key;
    void api.event({
      email,
      event_type: "page_view",
      event_data: JSON.stringify({ path: pathname }),
    });
  }, [loading, pathname, user?.email]);

  return null;
}
