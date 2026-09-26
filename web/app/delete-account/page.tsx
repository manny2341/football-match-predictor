import type { Metadata } from "next";
import Link from "next/link";
import { SUPPORT_EMAIL, supportMailto } from "@/lib/site";

/**
 * Public account-deletion instructions.
 *
 * Google Play requires a URL that explains how to delete an account and is
 * reachable WITHOUT installing the app — the in-app control in Settings does
 * not satisfy it on its own, because someone who has uninstalled must still
 * be able to ask. This page is that URL, and it is deliberately public: no
 * sign-in, no app, no support ticket.
 *
 * It also states what survives deletion, so the page does not promise
 * unqualified erasure while de-identified accounting records are retained.
 */
export const metadata: Metadata = {
  title: "Delete your account",
  description:
    "How to delete your BankerAI account and what happens to your data.",
  alternates: { canonical: "/delete-account" },
};

export default function DeleteAccountPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-10 md:py-14">
      <header className="pb-6 border-b border-ds-border">
        <h1 className="font-display text-h1 font-bold text-ink-primary">
          Delete your account
        </h1>
        <p className="mt-2 max-w-xl text-body-sm text-ink-secondary leading-relaxed">
          BankerAI is operated by 999&nbsp;E.EMPIRE&nbsp;LIMITED (RC&nbsp;7102897).
          You can delete your account yourself at any time.
        </p>
      </header>

      <div className="legal-prose mt-8">
        <section>
          <h2 id="in-app">In the app or on the web</h2>
          <p>
            Sign in, open{" "}
            <Link href="/settings">Settings</Link>, scroll to{" "}
            <b>Delete my account</b>, and type DELETE to confirm. The app tells
            you when the deletion request has completed. If an error appears,
            retry or contact support.
          </p>
        </section>

        <section>
          <h2 id="by-email">If you cannot sign in</h2>
          <p>
            Email{" "}
            <a href={supportMailto("Account deletion request")}>
              {SUPPORT_EMAIL}
            </a>{" "}
            from the address on the account, with the subject{" "}
            <b>Account deletion request</b>. We aim to respond within 30 days.
          </p>
        </section>

        <section>
          <h2 id="what-is-deleted">What is deleted</h2>
          <ul>
            <li>Your account and sign-in</li>
            <li>Saved accumulator slips</li>
            <li>Your league, market and risk preferences</li>
            <li>
              Your email address everywhere else it appears — feedback,
              referrals and analytics records are stripped of it
            </li>
          </ul>
        </section>

        <section>
          <h2 id="what-is-kept">What is kept, and why</h2>
          <p>
            If you ever paid for a subscription, the <b>receipt</b> may be kept
            for up to seven years under our accounting retention schedule where
            needed for tax, accounting, audit, or dispute obligations. It is
            de-identified first: your email is replaced with a one-way code, so
            the record can still be reconciled without naming you.
          </p>
          <p>
            Published predictions are not personal data and are unaffected —
            they record what the model said before a match, not who read it.
          </p>
        </section>

        <section>
          <h2 id="more">More detail</h2>
          <p>
            Our <Link href="/privacy">Privacy Policy</Link> sets out everything
            we collect and your data-protection rights under the Nigeria Data
            Protection Act 2023.
          </p>
        </section>
      </div>
    </div>
  );
}
