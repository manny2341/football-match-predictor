const PARTNER_COOKIE = "bankerai_partner";
const PARTNER_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const PARTNER_CODE = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;

export function normalizePartnerCode(value: string | null | undefined): string | null {
  const code = (value || "").trim().toLowerCase();
  return PARTNER_CODE.test(code) ? code : null;
}

/** Capture the first campaign partner seen. The API still validates it. */
export function capturePartnerFromURL(): string | null {
  if (typeof window === "undefined") return null;
  const incoming = normalizePartnerCode(
    new URLSearchParams(window.location.search).get("partner"),
  );
  if (!incoming) return null;
  const existing = getPartnerCode();
  if (existing) return existing;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${PARTNER_COOKIE}=${encodeURIComponent(incoming)}; Path=/; Max-Age=${PARTNER_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
  return incoming;
}

export function getPartnerCode(): string | null {
  if (typeof document === "undefined") return null;
  const prefix = `${PARTNER_COOKIE}=`;
  const raw = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
  if (!raw) return null;
  try {
    return normalizePartnerCode(decodeURIComponent(raw));
  } catch {
    return null;
  }
}

export const PARTNER_COOKIE_NAME = PARTNER_COOKIE;
