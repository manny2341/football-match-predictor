import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { normalizePartnerCode } from "@/lib/partnerAttribution";
import { safeInternalPath } from "@/lib/internalRedirect";

/**
 * Supabase auth callback — reached when a user clicks an emailed link (a
 * magic link, a confirm-signup link or a reset-password link) or comes back
 * from Continue with Google. The numeric OTP flow stays in-app. We swap the
 * one-time code for a session, set the cookies, and bounce them to /account.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = safeInternalPath(searchParams.get("next"), origin);
  // Set by the password tab on /login: "signup" for the confirm-email link,
  // "recovery" for the reset-password link. "google" for Continue with
  // Google. Absent for the magic link.
  const flow = searchParams.get("flow");
  const passwordFlow = flow === "signup" || flow === "recovery";

  // Google sends the reader back with ?error=access_denied and no code when
  // they press Cancel on its account chooser. That is a choice, not a fault:
  // return them to the sign-in card with every other option still there.
  if (flow === "google" && !code) {
    return NextResponse.redirect(`${origin}/login?notice=google_cancelled`);
  }

  // Supabase sends an expired or reused link here with ?error_code= and no
  // code. Say that, on the tab the reader came from.
  if (!code) {
    if (passwordFlow && searchParams.get("error_code")) {
      return NextResponse.redirect(`${origin}/login?tab=password&notice=link_expired`);
    }
    // The app's sign-up link uses the implicit flow: the session rides in
    // the URL fragment, which never reaches the server. Supabase has already
    // confirmed the address by now, so say that.
    if (flow === "signup") {
      return NextResponse.redirect(`${origin}/login?tab=password&notice=confirmed`);
    }
    return NextResponse.redirect(`${origin}/login?error=missing_code`);
  }

  const cookieStore = await cookies();
  const partnerCode = normalizePartnerCode(
    cookieStore.get("bankerai_partner")?.value,
  );
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || "",
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(list) {
          for (const c of list) {
            cookieStore.set(c.name, c.value, c.options);
          }
        },
      },
    },
  );

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    // PKCE: the code can only be exchanged in the browser that asked for the
    // email. Opened anywhere else (a mail app's own browser, another phone),
    // the exchange fails. A signup link has already confirmed the address at
    // Supabase by then, so the reader can simply log in; a reset link has to
    // be requested again from this browser.
    if (flow === "signup") {
      return NextResponse.redirect(`${origin}/login?tab=password&notice=confirmed`);
    }
    if (flow === "recovery") {
      return NextResponse.redirect(`${origin}/login?tab=password&notice=reset_failed`);
    }
    if (flow === "google") {
      return NextResponse.redirect(`${origin}/login?notice=google_failed`);
    }
    return NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(error.message)}`);
  }

  // Run the same account bootstrap used by typed-code and mobile sign-ins.
  // Idempotent — subsequent logins are no-ops.
  // Never block the redirect if this fails.
  const email = data?.user?.email;
  const accessToken = data?.session?.access_token;
  if (email && accessToken) {
    const apiBase = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");
    if (apiBase) {
      fetch(`${apiBase}/auth/ensure_user`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ partner_code: partnerCode }),
      }).catch(() => { /* silent — auth already succeeded */ });
    }
  }

  return NextResponse.redirect(new URL(next, origin));
}
