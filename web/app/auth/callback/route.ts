import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { normalizePartnerCode } from "@/lib/partnerAttribution";

/**
 * Supabase auth callback — reached when a user clicks a magic-link email
 * (as opposed to the numeric OTP flow, which stays in-app). We swap the
 * one-time code for a session, set the cookies, and bounce them to /account.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") || "/account";

  if (!code) {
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
    return NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(error.message)}`);
  }

  // Fire post-signin bootstrap so first-time magic-link users get our
  // welcome email + a users row. Idempotent — subsequent logins are no-ops.
  // Never block the redirect if this fails.
  const email = data?.user?.email;
  const accessToken = data?.session?.access_token;
  if (email && accessToken) {
    const apiBase = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");
    if (apiBase) {
      fetch(`${apiBase}/auth/on_signin`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ email, partner_code: partnerCode }),
      }).catch(() => { /* silent — auth already succeeded */ });
    }
  }

  return NextResponse.redirect(`${origin}${next}`);
}
