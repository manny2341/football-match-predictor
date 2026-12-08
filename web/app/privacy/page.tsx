import type { Metadata } from "next";
import { LegalDocument, Section, LEGAL_DOCS } from "@/components/legal/LegalDocument";
import { SUPPORT_EMAIL, supportMailto } from "@/lib/site";

const doc = LEGAL_DOCS.find((d) => d.slug === "privacy")!;

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How BankerAI collects, uses and protects your data under the Nigeria Data Protection Act 2023.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <LegalDocument doc={doc}>
      <p>
        BankerAI is operated by 999 E.EMPIRE LIMITED (RC 7102897), the data
        controller for the purposes of this policy (&quot;we&quot;, &quot;our&quot;, &quot;us&quot;). We
        comply with the Nigeria Data Protection Act 2023. This policy
        explains how we collect, use, store, and protect your personal
        information.
      </p>

      <Section id="what-we-collect" title="What we collect">
        <p>
          <strong>To create an account:</strong> your email address. You can sign
          in with a one-time link or code sent to that email, or choose a
          password. If you choose a password, it is held by our authentication
          processor (Supabase) as a one-way hash; BankerAI&apos;s own servers never
          receive or store it. You can also continue with Google: Google then
          confirms your email address and shares your name and profile picture
          with Supabase. We use only the email to find or create your account,
          and we never see your Google password. If you arrived through someone&apos;s referral link,
          we also store the referral code that sent you.
        </p>
        <p>
          <strong>If you arrived through a partner link:</strong> the partner and
          campaign code from that link, recorded once when you sign up, and
          whether a payment on your account was later verified. Partners see
          counts, not your email address.
        </p>
        <p>
          <strong>If you subscribe:</strong> a payment reference and customer code
          from our payment processor, so we know which plan is active and when it
          renews. Card details are handled entirely by the processor and never
          reach our servers.
        </p>
        <p>
          <strong>If you contact us or send feedback:</strong> whatever you choose
          to put in the message, plus the page you were on and any rating you
          give. Email is optional on the feedback form.
        </p>
        <p>
          <strong>If you use an AI feature:</strong> the question, audio, or slip
          image you choose to submit is sent to the relevant AI processor to
          produce the requested answer, transcription, or audit. Do not include
          information you do not want processed for that request.
        </p>
        <p>
          <strong>If you save Coach conversations:</strong> the messages and
          match context you supplied are stored with your account so you can
          continue them on another signed-in device.
        </p>
        <p>
          <strong>If you use the signed-in Bet Tracker:</strong> we store the
          selections, bookmaker prices, stakes, notes, and bankroll figure you
          enter. This private personal record stays separate from BankerAI&apos;s
          published prediction performance and is not sent to a bookmaker.
        </p>
        <p>
          <strong>Automatically:</strong> anonymous page-view and performance data
          via <strong>Vercel Web Analytics</strong> and{" "}
          <strong>Vercel Speed Insights</strong>. These record the page, referrer,
          approximate country, device type and loading speed. They do not set
          advertising cookies and do not follow you to other sites. If you ask the
          BankerAI Guide a free-text question, we count the question against a
          daily limit using a one-way hash of your IP address — the address itself
          is never stored.
        </p>
        <p>
          <strong>Signed-in activity:</strong> we record the page path and the time
          your account was last active. Query strings and raw IP addresses are
          not stored with this record. We use it to avoid sending an opted-in
          return email while you are already using BankerAI.
        </p>
        <p>
          <strong>Your personalisation preferences:</strong> league, team, market
          and risk preferences are saved on your device. When you are signed in,
          they are also stored with your BankerAI account so the same choices can
          follow you across devices. Signed-out preferences remain on that device.
        </p>
        <p>
          <strong>Email choices:</strong> weekly settled-record and favourite-match
          emails are off by default. If you enable either one, we store that choice
          and the last time a return email was sent. You can turn them off from the
          Notifications page.
        </p>
        <p>
          <strong>Plan offers:</strong> if you have a BankerAI account, we may
          occasionally email you about our paid plans, for example a price or
          a trial offer. We send these rarely, only to recently active
          accounts, and never more than once for the same offer. Every one
          has a &quot;Don&apos;t send me offers like this&quot; link that stops
          them for good, and you can also ask us at{" "}
          <a href={supportMailto("Stop offer emails")}>{SUPPORT_EMAIL}</a>.
          We record that you opted out so we never send another. Turning
          offers off does not affect sign-in codes, payment receipts or
          account notices, which are needed to run your account.
        </p>
        <p>
          We do <strong>not</strong> collect ID cards, BVN, bank account details,
          or precise geolocation. We do not store slip images after the requested
          audit is completed.
        </p>
      </Section>

      <Section id="how-we-use-it" title="How we use your data">
        <p>
          To deliver the Service, send transactional emails, send optional reminder
          emails you requested, send occasional plan offers you can opt out of at
          any time (see &quot;Plan offers&quot; above), prevent fraud, personalise the
          signed-in experience, and attribute referrals.
        </p>
      </Section>

      <Section id="who-we-share-with" title="Who we share with">
        <p>
          Only with essential processors: <strong>Paystack</strong> (Naira payments),
          <strong> CryptAPI</strong> (USDT payment forwarding — we never see or store
          your wallet keys, only the public deposit address CryptAPI generates for
          each transaction), <strong>Vercel</strong> and <strong>Railway</strong>
          (hosting), <strong>Supabase</strong> (authentication), <strong>Brevo</strong>
          (transactional email and reminders you choose), <strong>Formspree</strong> (delivers your feedback
          submissions to us by email), and <strong>Anthropic</strong> and{" "}
          <strong>OpenAI</strong> (process the AI inputs described above; your
          BankerAI account identity is not included in those requests). We do not
          sell your data.
        </p>
      </Section>

      <Section id="your-rights" title="Your data-protection rights">
        <p>
          Access, correction, deletion, restriction, objection, portability,
          withdrawal of consent — all available. Email{" "}
          <a href={supportMailto("Data protection request")}>{SUPPORT_EMAIL}</a>{" "}
          with subject <strong>&quot;Data protection request&quot;</strong>.
        </p>
      </Section>

      <Section id="retention" title="Retention">
        <p>
          We keep personal data only as long as we need it. A scheduled job
          applies these limits every day:
        </p>
        <ul>
          <li>
            <strong>Your account</strong>, saved picks, Bet Tracker and saved
            Coach conversations: kept while you use BankerAI, until you delete
            them or your account. You can delete your account at any time in
            Settings, on the website or in the app.
          </li>
          <li>
            <strong>Unused free accounts:</strong> if a free account (one that
            has never paid) is not used for 24 months, we email a warning and
            delete it 30 days later. Signing in once before then keeps it.
          </li>
          <li>
            <strong>Activity records:</strong> after 13 months the email
            address is removed, so the record no longer identifies you.
          </li>
          <li>
            <strong>Feedback messages:</strong> deleted after 24 months.
          </li>
          <li>
            <strong>Payment records and receipts:</strong> kept for seven years
            for tax, accounting, audit and dispute obligations, de-identified if
            you delete your account, then deleted.
          </li>
        </ul>
        <p>
          Signed-out tracker records remain in that browser until you clear or
          import them.
        </p>
      </Section>

      <Section id="children" title="Children">
        <p>
          Strictly for users 18 years and older. We do not knowingly collect
          data from minors.
        </p>
      </Section>

      <Section id="contact" title="Contact">
        <p>
          <a href={supportMailto()}>{SUPPORT_EMAIL}</a>
        </p>
      </Section>
    </LegalDocument>
  );
}
