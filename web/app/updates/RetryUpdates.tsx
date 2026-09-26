"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

export function RetryUpdates() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => startTransition(() => router.refresh())}
      className="mt-4 inline-flex min-h-11 items-center rounded-ds-md border border-ds-border-strong px-4 text-ds-sm font-semibold text-ds-fg hover:bg-ds-hover disabled:opacity-50"
    >
      {pending ? "Trying again…" : "Try again"}
    </button>
  );
}
