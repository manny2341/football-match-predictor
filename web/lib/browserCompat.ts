/**
 * Fills in what older phones lack: `AbortSignal.timeout` (Chrome before 103,
 * iOS before 16) and `structuredClone` (Chrome before 98, iOS before 15.4). It
 * must run before any other script, so it is inlined in the document head
 * (app/layout.tsx) and written in plain old syntax.
 *
 * Nearly every request the site makes from the browser passes
 * `signal: AbortSignal.timeout(ms)`. Where the function is missing, that line
 * throws before the request is sent, and the callers treat a throw as "the API
 * did not answer". On 24 Dec 2026 a member paid for Silver on an Infinix phone
 * with Chrome 97: the payment was recorded within seconds, but /picks, the
 * Match Predictor, the plan check and the payment confirmation all failed on
 * the phone, so the plan looked as if it had never started. Free readers on
 * such phones had the same broken pages.
 *
 * Fixed here once rather than at each of the ~50 calls, so the next call
 * somebody writes is covered too.
 *
 * `structuredClone` is called by the AI Coach's chat library on every message.
 * The stand-in copies what a chat message holds: plain objects, lists, dates.
 */
export const BROWSER_COMPAT_SCRIPT = `
(function () {
  try {
    if (typeof window.structuredClone !== "function") {
      window.structuredClone = function copy(value) {
        if (value === null || typeof value !== "object") return value;
        if (value instanceof Date) return new Date(value.getTime());
        if (Array.isArray(value)) return value.map(function (item) { return copy(item); });
        var out = {};
        Object.keys(value).forEach(function (key) { out[key] = copy(value[key]); });
        return out;
      };
    }
  } catch (e) {}
  try {
    if (typeof AbortSignal === "undefined" || typeof AbortController === "undefined") return;
    if (typeof AbortSignal.timeout === "function") return;
    AbortSignal.timeout = function (ms) {
      var controller = new AbortController();
      setTimeout(function () {
        var reason;
        try { reason = new DOMException("signal timed out", "TimeoutError"); } catch (e) {}
        controller.abort(reason);
      }, ms);
      return controller.signal;
    };
  } catch (e) {}
})();
`.trim();
