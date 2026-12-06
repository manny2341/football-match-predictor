import type { Metadata } from "next";
import { CountryLanding } from "@/components/CountryLanding";
import { COUNTRY_ALTERNATES, COUNTRY_PAGES } from "@/lib/countryPages";
import { fetchUsdtPricing } from "@/lib/pricing";
import { serverPicksHistory } from "@/lib/serverApi";
import type { PicksHistoryResponse } from "@/lib/api";
import { OG_IMAGES } from "@/lib/ogImage";

const country = COUNTRY_PAGES.za;

export const revalidate = 300;

export const metadata: Metadata = {
  title: country.title,
  description: country.description,
  alternates: { canonical: "/za", languages: COUNTRY_ALTERNATES },
  openGraph: { title: `${country.title} · BankerAI`, description: country.description, locale: "en_ZA", images: OG_IMAGES },
};

export default async function SouthAfricaPage() {
  const [history, usdt] = await Promise.all([
    serverPicksHistory<PicksHistoryResponse>(10),
    fetchUsdtPricing(),
  ]);
  return <CountryLanding country={country} history={history} usdt={usdt} />;
}
