/** What Supabase put in the bankerai://auth-callback link (lib/googleSignIn.ts). */
export type GoogleReturn =
  | { kind: "session"; access_token: string; refresh_token: string }
  | { kind: "code"; code: string }
  | { kind: "error"; message: string };

export function parseGoogleReturn(url: string): GoogleReturn {
  const [beforeHash, hash = ""] = url.split("#");
  const query = beforeHash.split("?")[1] ?? "";
  const fromHash = new URLSearchParams(hash);
  const fromQuery = new URLSearchParams(query);
  const get = (k: string) => fromHash.get(k) ?? fromQuery.get(k);
  const failure = get("error");
  if (failure) {
    return {
      kind: "error",
      message: failure === "access_denied"
        ? "Google sign-in was cancelled."
        : "Google sign-in didn't finish. Try again, or use your email.",
    };
  }
  const access_token = get("access_token");
  const refresh_token = get("refresh_token");
  if (access_token && refresh_token) return { kind: "session", access_token, refresh_token };
  const code = get("code");
  if (code) return { kind: "code", code };
  return { kind: "error", message: "Google sign-in didn't finish. Try again, or use your email." };
}
