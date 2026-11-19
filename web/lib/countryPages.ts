/**
 * Country landing pages (/gh, /ke, /ug, /za) and the hreflang set that ties them to
 * the homepage.
 *
 * bankerai.ng is a Nigerian country domain, which Google geotargets to
 * Nigeria, and Search Console no longer has a country-targeting setting. A
 * page per country, linked to the homepage with hreflang alternates, is the
 * available signal that the site also serves Ghana, Kenya, Uganda and South Africa (Vercel
 * analytics, 20 Oct to 19 Nov 2026: visitors already arrive from Ghana,
 * Kenya and Tanzania with no marketing aimed at them).
 *
 * Every page in the set must list the same alternates, or Google ignores
 * them, so the map is declared once here and imported by the homepage and
 * every country page. Uganda and South Africa were added after Search
 * Console (8-17 Nov) showed them at average positions 11 and 12 with no
 * page of their own.
 */
export const COUNTRY_ALTERNATES: Record<string, string> = {
  "en-NG": "/",
  "en-GH": "/gh",
  "en-KE": "/ke",
  "en-UG": "/ug",
  "en-ZA": "/za",
  "x-default": "/",
};

export type CountryCode = "gh" | "ke" | "ug" | "za";

export interface CountryPage {
  code: CountryCode;
  name: string;
  /** "Ghanaian", "Kenyan". */
  people: string;
  /** Domestic top flight, which BankerAI does not cover yet. */
  homeLeague: string;
  /** Hours from Lagos time (WAT, UTC+1), where every kick-off is shown. */
  hoursFromLagos: number;
  /** Local time label for the kick-off note. */
  zoneLabel: string;
  title: string;
  description: string;
}

export const COUNTRY_PAGES: Record<CountryCode, CountryPage> = {
  gh: {
    code: "gh",
    name: "Ghana",
    people: "Ghanaian",
    homeLeague: "Ghana Premier League",
    hoursFromLagos: -1,
    zoneLabel: "Ghana time (GMT)",
    title: "AI Football Predictions for Ghana",
    description:
      "AI football predictions for bettors in Ghana: Premier League, La Liga, Champions League and more, each published before kick-off and graded win or loss on a public record. Free daily picks; pay in USDT from Ghana.",
  },
  ke: {
    code: "ke",
    name: "Kenya",
    people: "Kenyan",
    homeLeague: "Kenyan Premier League",
    hoursFromLagos: 2,
    zoneLabel: "Kenya time (EAT)",
    title: "AI Football Predictions for Kenya",
    description:
      "AI football predictions for bettors in Kenya: Premier League, La Liga, Champions League and more, each published before kick-off and graded win or loss on a public record. Free daily picks; pay in USDT from Kenya.",
  },
  ug: {
    code: "ug",
    name: "Uganda",
    people: "Ugandan",
    homeLeague: "Uganda Premier League",
    hoursFromLagos: 2,
    zoneLabel: "Uganda time (EAT)",
    title: "AI Football Predictions for Uganda",
    description:
      "AI football predictions for bettors in Uganda: Premier League, La Liga, Champions League and more, each published before kick-off and graded win or loss on a public record. Free daily picks; pay in USDT from Uganda.",
  },
  za: {
    code: "za",
    name: "South Africa",
    people: "South African",
    homeLeague: "South African Premiership",
    hoursFromLagos: 1,
    zoneLabel: "South Africa time (SAST)",
    title: "AI Football Predictions for South Africa",
    description:
      "AI football predictions for bettors in South Africa: Premier League, La Liga, Champions League and more, each published before kick-off and graded win or loss on a public record. Free daily picks; pay in USDT from South Africa.",
  },
};

/** "1 hour behind" / "2 hours ahead of" Lagos, for the kick-off time note. */
export function lagosOffsetPhrase(hours: number): string {
  const n = Math.abs(hours);
  const unit = n === 1 ? "hour" : "hours";
  return hours < 0 ? `${n} ${unit} behind` : `${n} ${unit} ahead of`;
}
