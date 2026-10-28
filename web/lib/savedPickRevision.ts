const REVISION_KEY = "bankerai_saved_picks_revision";

export function savedPickRevision(): string {
  if (typeof window === "undefined") return "";
  try { return window.localStorage.getItem(REVISION_KEY) || ""; }
  catch { return ""; }
}

export function touchSavedPickRevision(): string {
  const revision = `${Date.now()}:${Math.random()}`;
  try { window.localStorage.setItem(REVISION_KEY, revision); } catch { /* optional cache hint */ }
  return revision;
}
