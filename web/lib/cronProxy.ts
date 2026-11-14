import { createHash, timingSafeEqual } from "node:crypto";

export interface CronProxyOptions {
  upstreamPath: `/admin/${string}`;
  query?: URLSearchParams;
  timeoutMs?: number;
}

function constantTimeEqual(actual: string, expected: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(actual), digest(expected));
}

function configuredUpstream(): {
  cronSecret: string;
  adminToken: string;
  apiBase: URL;
} | null {
  const cronSecret = process.env.CRON_SECRET?.trim() || "";
  const adminToken = process.env.ADMIN_TOKEN?.trim() || "";
  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim() || "";
  if (!cronSecret || !adminToken || !apiUrl) return null;

  try {
    const apiBase = new URL(apiUrl.endsWith("/") ? apiUrl : `${apiUrl}/`);
    if (!(["http:", "https:"] as const).includes(apiBase.protocol as "http:" | "https:")) {
      return null;
    }
    if (apiBase.username || apiBase.password) return null;
    return { cronSecret, adminToken, apiBase };
  } catch {
    return null;
  }
}

/**
 * Authenticate one Vercel Cron request and forward it to a fixed admin route.
 * The browser never supplies the admin credential or upstream host.
 */
export async function proxyCronRequest(
  request: Request,
  options: CronProxyOptions,
): Promise<Response> {
  const config = configuredUpstream();
  if (!config) {
    return Response.json(
      { ok: false, error: "cron configuration missing" },
      { status: 500 },
    );
  }

  const authorization = request.headers.get("authorization") || "";
  if (!constantTimeEqual(authorization, `Bearer ${config.cronSecret}`)) {
    return Response.json({ ok: false, error: "unauthorised" }, { status: 401 });
  }

  // Route modules provide this value as a literal. Keep a runtime boundary as
  // well so later refactors cannot turn the proxy into an arbitrary URL fetch.
  if (!/^\/admin\/[a-z0-9_/-]+$/.test(options.upstreamPath)) {
    return Response.json({ ok: false, error: "invalid cron target" }, { status: 500 });
  }

  const target = new URL(options.upstreamPath.slice(1), config.apiBase);
  if (options.query) target.search = options.query.toString();

  try {
    const response = await fetch(target, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Token": config.adminToken,
      },
      signal: AbortSignal.timeout(options.timeoutMs ?? 25_000),
    });
    const parsed: unknown = await response.json().catch(() => ({}));
    const body = parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
    return Response.json(
      { ...body, ok: response.ok, upstream_status: response.status },
      { status: response.ok ? 200 : 502 },
    );
  } catch (error) {
    console.error(
      "[cron_proxy] upstream call failed:",
      error instanceof Error ? error.name : "unknown error",
    );
    return Response.json(
      { ok: false, error: "upstream call failed" },
      { status: 502 },
    );
  }
}
