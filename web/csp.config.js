/**
 * Content-Security-Policy for bankerai.ng, sent by next.config.js.
 *
 * Why: the Supabase session is readable by page JavaScript, so an XSS bug
 * would be an account takeover, and the site sent no CSP at all (OWASP
 * Content Security Policy and Next.js cheat sheets; audit 20 Nov 2026).
 *
 * Shape: an allow-list, not nonces. Most pages are static or ISR, and a
 * per-request nonce would force every one of them to render per visit.
 * Next's own bootstrap is inline script, so script-src keeps 'unsafe-inline';
 * what the policy adds is that scripts load only from this origin, that the
 * page can SEND data only to the API, Supabase, Formspree and Google's sign-in
 * endpoint (a stolen session
 * has nowhere else to go), and that plugins, <base> rewrites, framing and
 * cross-site form posts are refused.
 *
 * Origins were taken from the code and from what live pages actually load
 * (20 Nov 2026): signed out, every page fetches only the Railway API.
 * Paystack checkout is a full-page redirect, which CSP does not govern.
 *
 * Shipped as Content-Security-Policy-Report-Only first. Violations go to
 * /api/csp-report and show in the Vercel logs as "[csp-report]".
 *
 * Expected, harmless reports: a script-src "eval" from webpack's runtime and
 * Next's polyfills, which try `Function("return this")()` to find the global
 * object inside try/catch and fall back when it is refused. Do not add
 * 'unsafe-eval' for them.
 */
const DEFAULT_API = "https://bankerai-production.up.railway.app";
const DEFAULT_SUPABASE = "https://eucceqoescbypggkrbce.supabase.co";
const FORMSPREE = "https://formspree.io";
// Sign in with Google (Google Identity Services) on /login and /signup: its
// script, the button it draws in an iframe, the stylesheet it injects and the
// calls it makes all live under this one path. Path-scoped, so the rest of
// accounts.google.com stays outside the policy.
const GOOGLE_GSI = "https://accounts.google.com/gsi/";

function origin(value, fallback) {
  try {
    return new URL((value || fallback).trim()).origin;
  } catch {
    return new URL(fallback).origin;
  }
}

function buildContentSecurityPolicy(env = process.env) {
  const api = origin(env.NEXT_PUBLIC_API_URL, DEFAULT_API);
  const supabase = origin(env.NEXT_PUBLIC_SUPABASE_URL, DEFAULT_SUPABASE);
  const supabaseWs = supabase.replace(/^https:/, "wss:");
  const directives = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", GOOGLE_GSI],
    "style-src": ["'self'", "'unsafe-inline'", GOOGLE_GSI],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'", api, supabase, supabaseWs, FORMSPREE, GOOGLE_GSI],
    // The Coach records voice notes with MediaRecorder.
    "media-src": ["'self'", "blob:"],
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
    "frame-src": [GOOGLE_GSI],
    "frame-ancestors": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "report-uri": ["/api/csp-report"],
    "report-to": ["csp"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${[...new Set(values)].join(" ")}`)
    .join("; ");
}

/** Reporting API endpoint for `report-to csp`. Absolute, because browsers
 *  treat a relative URL in this header inconsistently. */
function reportingEndpoints(env = process.env) {
  const site = origin(env.NEXT_PUBLIC_SITE_URL, "https://bankerai.ng");
  return `csp="${site}/api/csp-report"`;
}

module.exports = { buildContentSecurityPolicy, reportingEndpoints };
