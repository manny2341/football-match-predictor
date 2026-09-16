import type { Metadata } from "next";
import { LegalDocument, Section, LEGAL_DOCS } from "@/components/legal/LegalDocument";
import { SUPPORT_EMAIL, supportMailto } from "@/lib/site";

const doc = LEGAL_DOCS.find((d) => d.slug === "privacy")!;

/**
 * The wording below is unchanged from the published policy. This file gained a
 * document shell, section anchors and metadata; not a single sentence of the
 * policy itself was edited, because restyling a legal document is not licence
 * to reword one.
 */
export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How BankerAI collects, uses and protects your data under the Nigeria Data Protection Regulation (NDPR).",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <LegalDocument doc={doc}>
      <p>
        BankerAI is operated by 999 E.EMPIRE LIMITED (RC 7102897), the data
        controller for the purposes of this policy (&quot;we&quot;, &quot;our&quot;, &quot;us&quot;). We
        comply with the Nigeria Data Protection Regulation (NDPR). This policy
        explains how we collect, use, store, and protect your personal
        information.
      </p>

      <Section id="what-we-collect" title="What we collect">
        <p>
          <strong>To create an account:</strong> your email address. That is the
          only field required — we send a 6-digit sign-in code to it, and there
          is no password. If you arrived through someone&apos;s referral link, we
          also store the referral code that sent you.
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
          <strong>In your browser only:</strong> your league, market and risk
          preferences are saved in your device&apos;s local storage. They are not
          sent to us and never leave your device.
        </p>
        <p>
          We do <strong>not</strong> collect ID cards, BVN, bank account details,
          precise geolocation, or the contents of your betting slips.
        </p>
      </Section>

      <Section id="how-we-use-it" title="How we use your data">
        <p>
          To deliver the Service, send transactional emails, prevent fraud, and
          run our referral programme.
        </p>
      </Section>

      <Section id="who-we-share-with" title="Who we share with">
        <p>
          Only with essential processors: <strong>Paystack</strong> (Naira payments),
          <strong> CryptAPI</strong> (USDT payment forwarding — we never see or store
          your wallet keys, only the public deposit address CryptAPI generates for
          each transaction), <strong>Vercel</strong> and <strong>Railway</strong>
          (hosting), <strong>Supabase</strong> (authentication), <strong>Brevo</strong>
          (transactional email), <strong>Formspree</strong> (delivers your feedback
          submissions to us by email), and <strong>Anthropic</strong> (generates AI
          Coach and BankerAI Guide answers — your question text is sent, your
          identity is not). We do not sell your data.
        </p>
      </Section>

      <Section id="your-rights" title="Your rights under NDPR">
        <p>
          Access, correction, deletion, restriction, objection, portability,
          withdrawal of consent — all available. Email{" "}
          <a href={supportMailto("NDPR request")}>{SUPPORT_EMAIL}</a>{" "}
          with subject <strong>&quot;NDPR request&quot;</strong>.
        </p>
      </Section>

      <Section id="retention" title="Retention">
        <p>
          Free accounts: retained while active plus 12 months of
          inactivity. Paid subscriber records and receipts: 7 years (tax law).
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
