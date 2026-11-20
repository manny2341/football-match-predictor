/**
 * Reduce browser CSP violation reports to one short, privacy-safe line each.
 *
 * Browsers send two formats: the legacy `report-uri` body
 * ({"csp-report": {...}}, application/csp-report) and the Reporting API
 * array ([{type: "csp-violation", body: {...}}], application/reports+json).
 *
 * Only what is needed to tune the policy is kept: the directive, the blocked
 * resource as an origin or keyword, the page path and the source file's
 * origin. Query strings, fragments and script samples are dropped: they can
 * carry tokens, emails or whatever text an attacker injected.
 *
 * Pure, so it is unit-testable with node --test.
 */
export interface CspViolation {
  directive: string;
  blocked: string;
  page: string;
  source: string;
  disposition: string;
}

const MAX_REPORTS = 20;

function text(value: unknown, max = 120): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

/** "https://x.com/a?b" -> "https://x.com"; keywords ("inline", "eval", "data") pass through. */
function originOrKeyword(value: unknown): string {
  const raw = text(value, 500);
  if (!raw) return "";
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:" || u.protocol === "wss:" ? u.origin : u.protocol.replace(/:$/, "");
  } catch {
    return raw.slice(0, 40);
  }
}

function pathOnly(value: unknown): string {
  const raw = text(value, 500);
  try {
    return new URL(raw).pathname.slice(0, 120);
  } catch {
    return "";
  }
}

function one(r: Record<string, unknown>): CspViolation {
  return {
    directive: text(r["effective-directive"] ?? r.effectiveDirective ?? r["violated-directive"], 40).split(" ")[0],
    blocked: originOrKeyword(r["blocked-uri"] ?? r.blockedURL),
    page: pathOnly(r["document-uri"] ?? r.documentURL),
    source: originOrKeyword(r["source-file"] ?? r.sourceFile),
    disposition: text(r.disposition, 10),
  };
}

export function parseCspReports(body: unknown): CspViolation[] {
  if (Array.isArray(body)) {
    return body
      .slice(0, MAX_REPORTS)
      .filter((item): item is { type?: unknown; body?: unknown } => !!item && typeof item === "object")
      .filter((item) => item.type === "csp-violation" && !!item.body && typeof item.body === "object")
      .map((item) => one(item.body as Record<string, unknown>));
  }
  if (body && typeof body === "object" && "csp-report" in body) {
    const r = (body as Record<string, unknown>)["csp-report"];
    if (r && typeof r === "object") return [one(r as Record<string, unknown>)];
  }
  return [];
}
