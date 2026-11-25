"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { getSupabase } from "@/lib/supabase";

/**
 * Sign in with Google, drawn by Google Identity Services on bankerai.ng.
 *
 * Why not the redirect flow alone: Supabase's OAuth redirect sends the reader
 * through eucceqoescbypggkrbce.supabase.co, and Google's account chooser
 * names that host ("to continue to …supabase.co"), which reads like a
 * phishing page. Here Google returns a signed ID token to this page and
 * Supabase verifies it (signInWithIdToken), so the chooser names bankerai.ng
 * and no custom auth domain is needed (owner, 25 Nov 2026).
 *
 * Nonce: Google receives the SHA-256 of a random value and puts it in the
 * token; Supabase receives the raw value and checks the two match, so a
 * token lifted from somewhere else cannot be replayed into a session.
 *
 * If the Google script cannot load (blocked, offline, an old browser),
 * `fallback` renders instead: the redirect button, which still works.
 */

/** Public by design: it is in every Google sign-in URL. The web OAuth
 *  client "BankerAI web" in Google Cloud project bankerai-515814. */
const GOOGLE_CLIENT_ID =
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
  || "968342721402-mdpdvq9jlg6e51etlfdeb5iahm3i1hbo.apps.googleusercontent.com";

const SCRIPT_SRC = "https://accounts.google.com/gsi/client";
const LOAD_TIMEOUT_MS = 8000;

interface CredentialResponse { credential?: string }
interface GoogleId {
  initialize(options: {
    client_id: string;
    callback: (r: CredentialResponse) => void;
    nonce: string;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    ux_mode?: "popup" | "redirect";
  }): void;
  renderButton(parent: HTMLElement, options: {
    type?: "standard" | "icon";
    theme?: "outline" | "filled_blue" | "filled_black";
    size?: "large" | "medium" | "small";
    text?: "signin_with" | "signup_with" | "continue_with" | "signin";
    shape?: "rectangular" | "pill";
    logo_alignment?: "left" | "center";
    width?: number;
  }): void;
}
declare global {
  interface Window { google?: { accounts?: { id?: GoogleId } } }
}

let scriptPromise: Promise<GoogleId> | null = null;

function loadGoogle(): Promise<GoogleId> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  scriptPromise ??= new Promise<GoogleId>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("Google script timed out")), LOAD_TIMEOUT_MS);
    const done = () => {
      window.clearTimeout(timer);
      const id = window.google?.accounts?.id;
      if (id) resolve(id); else reject(new Error("Google script loaded without accounts.id"));
    };
    let tag = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
    if (!tag) {
      tag = document.createElement("script");
      tag.src = SCRIPT_SRC;
      tag.async = true;
      document.head.appendChild(tag);
    }
    tag.addEventListener("load", done, { once: true });
    tag.addEventListener("error", () => { window.clearTimeout(timer); reject(new Error("Google script failed")); }, { once: true });
  }).catch((e) => {
    scriptPromise = null; // let a later mount try again
    throw e;
  });
  return scriptPromise;
}

function randomNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function GoogleSignInButton({
  onStart,
  onError,
  fallback,
}: {
  /** Google returned a credential; the Supabase exchange is under way. */
  onStart: () => void;
  onError: (e: unknown) => void;
  /** Rendered when Google's script cannot be used. */
  fallback: ReactNode;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "fallback">("loading");
  // Latest handlers without re-running the effect (it renders Google's iframe once).
  const handlers = useRef({ onStart, onError });
  handlers.current = { onStart, onError };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const google = await loadGoogle();
        const raw = randomNonce();
        const hashed = await sha256Hex(raw);
        if (cancelled || !holder.current) return;
        google.initialize({
          client_id: GOOGLE_CLIENT_ID,
          nonce: hashed,
          auto_select: false,
          cancel_on_tap_outside: true,
          // Popup, not FedCM: with use_fedcm_for_button the click failed
          // silently ("FedCM get() rejects with NetworkError") in an embedded
          // Chromium on 25 Nov, and FedCM also depends on third-party-cookie
          // settings. The popup works wherever popups do.
          ux_mode: "popup",
          callback: async ({ credential }) => {
            if (!credential) return;
            handlers.current.onStart();
            const { error } = await getSupabase().auth.signInWithIdToken({
              provider: "google",
              token: credential,
              nonce: raw,
            });
            // On success the session listener (useSession) picks it up: the
            // account row is ensured with the referral and partner codes, and
            // the sign-in card forwards to ?next=.
            if (error) handlers.current.onError(error);
          },
        });
        const width = Math.round(Math.min(400, Math.max(200, holder.current.offsetWidth)));
        google.renderButton(holder.current, {
          type: "standard",
          theme: "outline",
          size: "large",
          text: "continue_with",
          shape: "rectangular",
          logo_alignment: "center",
          width,
        });
        setState("ready");
      } catch {
        if (!cancelled) setState("fallback");
      }
    })();
    return () => { cancelled = true; };
  }, []);

  if (state === "fallback") return <>{fallback}</>;
  return (
    <div className="relative min-h-[44px] w-full">
      {state === "loading" && (
        <div className="absolute inset-0 rounded-ds-md border border-outline-subtle bg-surface-base animate-pulse" aria-hidden="true" />
      )}
      <div ref={holder} className="flex w-full justify-center" />
    </div>
  );
}
