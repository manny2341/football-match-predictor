export default function PrivacyPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-10 prose prose-invert">
      <h1>Privacy Policy</h1>
      <p className="text-ds-subtle text-sm">Effective 15 August 2026 · Last updated 25 July 2026</p>
      <p>
        BankerAI is operated by 999 E.EMPIRE LIMITED (RC 7102897), the data
        controller for the purposes of this policy ("we", "our", "us"). We
        comply with the Nigeria Data Protection Regulation (NDPR). This policy
        explains how we collect, use, store, and protect your personal
        information.
      </p>
      <h2>What we collect</h2>
      <p>
        Data you give us: name, email, WhatsApp number, state, favourite team,
        tier interest, referral source. Automatically collected: approximate
        country from IP, anonymous analytics via Plausible/PostHog.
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
        (transactional email), <strong>Anthropic</strong> (AI Coach responses).
        We do not sell your data.
      </p>
      <h2>Your rights under NDPR</h2>
      <p>
        Access, correction, deletion, restriction, objection, portability,
        withdrawal of consent — all available. Email hello@bankerai.ng with
        subject <strong>"NDPR request"</strong>.
      </p>
      <h2>Retention</h2>
      <p>
        Waitlist / free accounts: retained while active plus 12 months of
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
