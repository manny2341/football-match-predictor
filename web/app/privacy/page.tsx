export default function PrivacyPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-10 prose prose-invert">
      <h1>Privacy Policy</h1>
      <p className="text-ds-subtle text-sm">Effective 15 August 2026 · Last updated 17 August 2026</p>
      <p>
        BankerAI is operated by 999 E.EMPIRE LIMITED (RC 7102897), the data
        controller for the purposes of this policy ("we", "our", "us"). We
        comply with the Nigeria Data Protection Regulation (NDPR). This policy
        explains how we collect, use, store, and protect your personal
        information.
      </p>
      <h2>What we collect</h2>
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
      <h2>How we use your data</h2>
      <p>
        To deliver the Service, send transactional emails, prevent fraud, and
        run our referral programme.
      </p>
      <h2>Who we share with</h2>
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
      <h2>Your rights under NDPR</h2>
      <p>
        Access, correction, deletion, restriction, objection, portability,
        withdrawal of consent — all available. Email hello@bankerai.ng with
        subject <strong>"NDPR request"</strong>.
      </p>
      <h2>Retention</h2>
      <p>
        Free accounts: retained while active plus 12 months of
        inactivity. Paid subscriber records and receipts: 7 years (tax law).
      </p>
      <h2>Children</h2>
      <p>
        Strictly for users 18 years and older. We do not knowingly collect
        data from minors.
      </p>
      <h2>Contact</h2>
      <p>hello@bankerai.ng</p>
    </div>
  );
}
