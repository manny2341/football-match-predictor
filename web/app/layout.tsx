import type { Metadata, Viewport } from "next";
import { Inter, Instrument_Serif, Space_Grotesk } from "next/font/google";
import { GuideLauncher } from "@/components/guide/GuideLauncher";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import { BROWSER_COMPAT_SCRIPT } from "@/lib/browserCompat";
import "./globals.css";
import { Nav } from "@/components/Nav";
import { MobileTabBar } from "@/components/MobileTabBar";
import { CommandMenu } from "@/components/CommandMenu";
import { Toaster } from "@/components/ui/Toaster";
import { Footer } from "@/components/Footer";
import { FeedbackModal } from "@/components/FeedbackModal";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { PWAInstallPrompt } from "@/components/PWAInstallPrompt";
import { ReferralTracker } from "@/components/ReferralTracker";
import { ProductActivityTracker } from "@/components/ProductActivityTracker";
import { UpgradeBar } from "@/components/retention/UpgradeBar";
import { PartnerAttributionTracker } from "@/components/PartnerAttributionTracker";
import { SITE_URL, SUPPORT_EMAIL } from "@/lib/site";
import { SUPPORTED_LEAGUES } from "@/lib/trackRecord";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
});

// Serif display face, used only on the landing hero headline. Space Grotesk
// stays the display font everywhere else — this is one deliberate accent, not
// a typeface change across the product. Weight 400 with tight negative
// tracking is what reads as editorial rather than decorative; a bolder serif
// would just look like a different dashboard.
const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  variable: "--font-serif",
  display: "swap",
  weight: ["400"],
});

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
  weight: ["500", "600", "700"],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "BankerAI — AI football tips for Nigeria",
    template: "%s · BankerAI",
  },
  description:
    `AI-powered football predictions across ${SUPPORTED_LEAGUES} leagues (top flights + European lower tiers). Public track record — wins and losses. WhatsApp-ready accumulators. Built in Lagos for Naija punters.`,
  applicationName: "BankerAI",
  keywords: [
    "AI football tips", "Nigeria betting predictions", "BankerAI",
    "accumulator builder", "Naija football tips", "AI predictions Nigeria",
    "EPL predictions", "La Liga predictions", "football betting AI",
  ],
  authors: [{ name: "BankerAI" }],
  manifest: "/manifest.json",
  openGraph: {
    title: "BankerAI — AI football tips for Nigeria",
    description:
      // No amount here on purpose: this string is cached by search engines and
      // social previews far longer than the founding window lasts, and a stale
      // price in a snippet is the one people quote back at you.
      `${SUPPORTED_LEAGUES} leagues. AI predictions with a public track record — wins and losses. Free tier, plus early member pricing while the first 500 spots last.`,
    type: "website",
    locale: "en_NG",
    siteName: "BankerAI",
  },
  twitter: {
    card: "summary_large_image",
    title: "BankerAI — AI football tips for Nigeria",
    description: `${SUPPORTED_LEAGUES} leagues. Data-driven picks. Naija-first.`,
  },
  appleWebApp: {
    capable: true,
    title: "BankerAI",
    statusBarStyle: "black-translucent",
  },
  formatDetection: {
    telephone: false,
  },
  // Google Search Console ownership for https://bankerai.ng/ (added 9 Nov
  // 2026). The DNS zone sits under a different Vercel account from the one
  // that deploys the site, so the meta tag is the route. Removing it un-verifies
  // the property and stops the search reports.
  verification: {
    google: "tOUc2PcOD4tyy0kpyAJg62YJUjMOK9r8XyW2_8OZjgg",
  },
};

export const viewport: Viewport = {
  themeColor: "#00A19B",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  // Without "cover", iOS reports every env(safe-area-inset-*) as 0, so the
  // padding the tab bar, slip tray and sheets already ask for did nothing,
  // and with the black-translucent status bar the home-screen app drew the
  // header under the clock.
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      // Light is the default theme, so it ships in the server HTML: crawlers,
      // no-JS visitors and first paint all get it. THEME_INIT_SCRIPT removes
      // it before paint for anyone who chose dark.
      className={`light ${inter.variable} ${spaceGrotesk.variable} ${instrumentSerif.variable}`}
    >
      <head>
        <link rel="icon" href="/favicon.ico" sizes="48x48" />
        <link rel="icon" href="/icon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/apple-icon.png" />
        {/* First, so no other script runs without it on an older phone. */}
        <script dangerouslySetInnerHTML={{ __html: BROWSER_COMPAT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {/* Machine-readable organisation info — invisible to users, but lets
            search engines, domain registrars (Whogohost), and compliance
            crawlers verify the site has real accountability behind it.
            Founder name lives here + /about; not in every-page footer. */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": ["Organization", "WebSite"],
              "name": "BankerAI",
              "url": SITE_URL,
              "logo": `${SITE_URL}/bankerai-logo-light.png`,
              "description": "AI-powered football prediction subscription service for Nigerian sports fans.",
              "founder": {
                "@type": "Person",
                "name": "Ovowero Itoje",
              },
              "foundingDate": "2026",
              "address": {
                "@type": "PostalAddress",
                "addressLocality": "Lagos",
                "addressCountry": "NG",
              },
              "contactPoint": {
                "@type": "ContactPoint",
                "contactType": "customer support",
                "email": SUPPORT_EMAIL,
                "telephone": "+234-812-311-2505",
                "availableLanguage": ["English", "Nigerian Pidgin"],
              },
              // sameAs is for profiles of this entity on OTHER sites — it is
              // how Search reconciles a brand across the web. It pointed at
              // our own /about page, which reconciles nothing and is already
              // reachable from the sitemap. Left empty until the real social
              // profile URLs go in: a wrong value is worse than none, because
              // it is a claim Search checks.
              "sameAs": [],
            }),
          }}
        />
        <meta name="author" content="Ovowero Itoje" />
      </head>
      <body className="font-sans antialiased">
        <Nav />
        <UpgradeBar />
        <ErrorBoundary>
          <main className="min-h-screen pb-tabbar md:pb-0">{children}</main>
        </ErrorBoundary>
        <Footer />
        <MobileTabBar />
        <FeedbackModal />
        <PWAInstallPrompt />
        <ReferralTracker />
        <PartnerAttributionTracker />
        <ProductActivityTracker />
        <GuideLauncher />
        <CommandMenu />
        <Toaster />
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
