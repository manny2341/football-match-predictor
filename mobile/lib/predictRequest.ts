/** What the reader can do about a refusal, if anything. */
export type RefusalAction = "sign-in" | "plans" | null;

/** The server was reached and declined to predict. `message` is for the reader. */
export class PredictRefusedError extends Error {
  readonly status: number;
  readonly action: RefusalAction;

  constructor(status: number, message: string, action: RefusalAction) {
    super(message);
    this.name = "PredictRefusedError";
    this.status = status;
    this.action = action;
  }
}

/**
 * Ask the server for a prediction.
 *
 * Any answer other than a prediction is a refusal, not an outage. These used
 * to fall through to the on-device estimate, so a guest who had spent the
 * day's free checks was told the live model "wasn't reachable", was given the
 * numbers the server had just declined, and never saw the offer of an account.
 */
export async function requestPrediction(
  baseUrl: string,
  match: { league: string; home: string; away: string },
  headers: Record<string, string>,
  fetchImpl: typeof fetch = fetch,
) {
  const r = await fetchImpl(`${baseUrl}/predict`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(match),
  });
  if (r.ok) return r.json();

  const body = await r.json().catch(() => null);
  const detail = body?.detail;
  const said = typeof detail === "string" ? detail : detail?.message;
  const message = r.status < 500 && typeof said === "string" && said
    ? said
    : r.status === 429
      ? "Too many requests just now. Wait a minute and try again."
      : "BankerAI could not work out this match just now. Try again shortly.";
  throw new PredictRefusedError(r.status, message,
    r.status === 401 ? "sign-in" : r.status === 429 && detail?.upgrade_tier ? "plans" : null);
}
