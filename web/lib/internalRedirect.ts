/** Resolve an untrusted return target to one same-origin application path. */
export function safeInternalPath(
  requested: string | null | undefined,
  origin: string,
  fallback = "/account",
): string {
  if (!requested || !requested.startsWith("/") || requested.startsWith("//")) {
    return fallback;
  }
  try {
    const destination = new URL(requested, origin);
    if (destination.origin !== origin || destination.pathname === "/login") {
      return fallback;
    }
    return `${destination.pathname}${destination.search}${destination.hash}`;
  } catch {
    return fallback;
  }
}
