import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View,
  type LayoutChangeEvent, type ScrollViewInstance,
} from "react-native";
import { router } from "expo-router";
import { api, type League, type OpenMatch } from "@/lib/api";
import { HIDDEN_CHANCE, lockedMarketPreview } from "../../shared/marketPreview";
import { useSession } from "@/lib/session";
import { PredictRefusedError, type RefusalAction } from "@/lib/predictRequest";
import { LeagueRecordCard } from "@/components/LeagueRecordCard";
import { DomesticTableCard, LeagueTableCard } from "@/components/LeagueTableCard";
import { EUROPEAN_COMPETITIONS } from "../../shared/leagueTable";

export default function Predict() {
  const [leagues, setLeagues] = useState<League[]>([]);
  const [league, setLeague] = useState("E0");
  const [teams, setTeams] = useState<string[]>([]);
  const [home, setHome] = useState("");
  const [away, setAway] = useState("");
  const [pred, setPred] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [predError, setPredError] = useState<string | null>(null);
  // Today's open match: one fixture whose every market a free reader sees.
  const [openMatch, setOpenMatch] = useState<OpenMatch | null>(null);
  // Set while switching league to open that match; the team list for the new
  // league has to arrive before its two teams can be selected.
  const pendingOpen = useRef<OpenMatch | null>(null);
  // Counts requests, so an answer for a match the reader has since changed is
  // dropped instead of being shown under the new teams' names.
  const run = useRef(0);
  const [refusal, setRefusal] = useState<RefusalAction>(null);
  const { session } = useSession();
  // Signing in changes the allowance, so an old "you're out of checks" is stale.
  useEffect(() => { if (session) { setPredError(null); setRefusal(null); } }, [session]);

  useEffect(() => { api.leagues().then(setLeagues).catch(() => {}); }, []);
  useEffect(() => { api.openMatch().then(setOpenMatch); }, []);
  useEffect(() => {
    const meta = leagues.find((l) => l.code === league);
    if (meta?.coming_soon) {
      setTeams([]); setHome(""); setAway("");
      return;
    }
    api.teams(league).then((t) => {
      setTeams(t);
      const want = pendingOpen.current;
      pendingOpen.current = null;
      if (want && want.league === league && t.includes(want.home) && t.includes(want.away)) {
        setHome(want.home);
        setAway(want.away);
        void predict(want.home, want.away, want.league);
        return;
      }
      setHome(t[0] || "");
      setAway(t[1] || "");
    }).catch(() => setTeams([]));
  }, [league, leagues]);

  const selectedMeta = leagues.find((l) => l.code === league);
  const isComingSoon = !!selectedMeta?.coming_soon;

  async function predict(h = home, a = away, lg = league) {
    if (h === a || (lg === league && isComingSoon)) return;
    const mine = ++run.current;
    setLoading(true); setPred(null); setPredError(null); setRefusal(null);
    try {
      const r = await api.predict({ league: lg, home: h, away: a });
      if (mine === run.current) setPred(r);
    } catch (e) {
      // There was no catch at all: a rejected request left the screen on its
      // previous state with the spinner gone and nothing explaining why.
      if (mine === run.current) {
        setPredError(e instanceof Error ? e.message : "Prediction failed.");
        setRefusal(e instanceof PredictRefusedError ? e.action : null);
      }
    } finally { if (mine === run.current) setLoading(false); }
  }

  /** The result names its teams from the pickers, so changing a picker used to
   *  put the last match's percentages under the new team's name. */
  function clearResult() {
    run.current += 1;
    setPred(null); setPredError(null); setRefusal(null); setLoading(false);
  }

  function openTheMatch(om: OpenMatch) {
    if (om.league === league && teams.includes(om.home) && teams.includes(om.away)) {
      setHome(om.home);
      setAway(om.away);
      void predict(om.home, om.away, om.league);
      return;
    }
    pendingOpen.current = om;
    setLeague(om.league);
  }

  // National teams have no league table. European ties compare each club in
  // its own league, since the two sides rarely share one.
  const leagueRecord = selectedMeta && !isComingSoon && home && away
    ? <LeagueRecordCard key={`record-${league}`} league={league} /> : null;
  const leagueTable = selectedMeta && !isComingSoon
    && teams.includes(home) && teams.includes(away) && home !== away
    ? EUROPEAN_COMPETITIONS.has(league)
      ? <DomesticTableCard key={`${home}|${away}`} home={home} away={away} />
      : !selectedMeta.elo_only
        ? <LeagueTableCard key={league} league={league} home={home} away={away} /> : null
    : null;

  return (
    <ScrollView contentContainerStyle={s.container}>
      <Text style={s.label}>League</Text>
      <PillScroll selected={league}>
        {(register) => leagues.map((l) => (
          <Pressable key={l.code} onLayout={register(l.code)}
            onPress={() => { if (l.code !== league) { clearResult(); setLeague(l.code); } }}
            style={[s.pill, league === l.code && s.pillActive, l.coming_soon && s.pillMuted]}>
            <Text style={[
              league === l.code ? s.pillTextActive : s.pillText,
              l.coming_soon && s.pillTextMuted,
            ]}>{l.flag} {l.name}{l.coming_soon ? " 🚧" : ""}</Text>
          </Pressable>
        ))}
      </PillScroll>

      {isComingSoon ? (
        <View style={s.comingSoonBanner}>
          <Text style={s.comingSoonText}>
            🚧 {selectedMeta?.name} isn't live yet. Vote for it via the feedback form and it'll be prioritised.
          </Text>
        </View>
      ) : (
        <>
          <Text style={s.label}>Home team</Text>
          <TeamPicker teams={teams} value={home} onChange={(t) => { if (t !== home) { clearResult(); setHome(t); } }} />
          <Text style={s.label}>Away team</Text>
          <TeamPicker teams={teams} value={away} onChange={(t) => { if (t !== away) { clearResult(); setAway(t); } }} />

          <Pressable style={s.cta} onPress={() => { void predict(); }}>
            <Text style={s.ctaText}>{loading ? "…" : "Predict"}</Text>
          </Pressable>
        </>
      )}

      {loading && <ActivityIndicator style={{ marginTop: 20 }} color="#00b871" />}

      {predError && (
        <View style={[s.sampleBanner, { marginTop: 16 }]}>
          <Text style={s.refusalText}>{predError}</Text>
          {refusal && (
            <Pressable style={s.cta} accessibilityRole="button"
              onPress={() => (refusal === "sign-in" ? router.push("/login") : Linking.openURL("https://bankerai.ng/pricing"))}>
              <Text style={s.ctaText}>{refusal === "sign-in" ? "Sign up free or log in" : "See plans on bankerai.ng"}</Text>
            </Pressable>
          )}
        </View>
      )}

      {!pred && !loading && <>{leagueRecord}{leagueTable}</>}

      {pred && (
        <View style={{ marginTop: 20, gap: 10 }}>
          {/* An offline prediction is a real computation, but from cached
              ratings and without what the server knows. It used to render
              identically to a server answer. Say which one this is. */}
          {pred._source === "offline" && (
            <View style={s.sampleBanner}>
              <Text style={s.sampleText}>
                Computed on this device from cached ratings — the live model
                wasn&apos;t reachable. Expect it to differ from the website.
              </Text>
            </View>
          )}
          {pred._source === "cached" && (
            <View style={s.sampleBanner}>
              <Text style={s.sampleText}>
                From a stored snapshot of this matchup, not a fresh model run.
              </Text>
            </View>
          )}
          {pred.is_sample && (
            <View style={s.sampleBanner}>
              <Text style={s.sampleText}>
                🧪 Sample prediction — no cached snapshot for {home} vs {away} in prototype mode.
                Numbers are illustrative.
              </Text>
            </View>
          )}
          <Row3 title={home} value={`${Math.round(pred.p_home * 100)}%`}   sub={`@ ${pred.odds_home}`} />
          <Row3 title="Draw"          value={`${Math.round(pred.p_draw * 100)}%`}   sub={`@ ${pred.odds_draw}`} />
          <Row3 title={away}          value={`${Math.round(pred.p_away * 100)}%`}   sub={`@ ${pred.odds_away}`} />
          <View style={s.scoreCard}>
            <Text style={s.scoreLabel}>Most likely score</Text>
            <Text style={s.scoreValue}>
              {home} {pred.most_likely_score.home}–{pred.most_likely_score.away} {away}
            </Text>
          </View>

          {leagueRecord}
          {leagueTable}

          {pred.open_match && (
            <View style={s.openNote}>
              <Text style={s.openNoteText}>
                <Text style={s.openNoteStrong}>Today's open match.</Text> Every market below is
                showing free, and this match doesn't use your daily checks. Paid plans show this
                for every match.
              </Text>
            </View>
          )}
          {pred.first_look && !pred.open_match && (
            <View style={s.openNote}>
              <Text style={s.openNoteText}>
                <Text style={s.openNoteStrong}>Your first match, fully open.</Text> Every market
                below is showing free so you can see what a paid plan gives you. From your next
                match they come with Silver.
              </Text>
            </View>
          )}
          <FullMarkets pred={pred} home={home} away={away}
            openMatch={openMatch} onOpenMatch={openTheMatch} />
        </View>
      )}
    </ScrollView>
  );
}

/* Full bookmaker-style market grid — mirrors web/app/predict/page.tsx */
function FullMarkets({ pred, home, away, openMatch, onOpenMatch }: {
  pred: any; home: string; away: string;
  openMatch: OpenMatch | null; onOpenMatch: (om: OpenMatch) => void;
}) {
  const m = pred.markets;
  const H = home, A = away;
  // The API sends the market list to paid accounts only, so a signed-out or
  // free answer arrives without `markets`. Reading m.btts_yes off that threw
  // and took the whole Predict screen down on every live prediction.
  // A European or international tie is priced on Elo: it has no goals
  // markets at any price, so there is nothing to preview.
  if (!m) return pred.elo_only ? null : (
    <LockedMarkets home={home} away={away} league={pred.league}
      openMatch={openMatch} onOpenMatch={onOpenMatch} />
  );

  const sections: { title: string; options: { name: string; p: number }[]; highlight?: boolean }[] = [
    { title: "Full-time result (1X2)", highlight: true, options: [
      { name: `${H} (1)`, p: pred.p_home }, { name: "Draw (X)", p: pred.p_draw }, { name: `${A} (2)`, p: pred.p_away },
    ]},
    { title: "Double chance (1X / 12 / X2)", options: [
      { name: `${H} or Draw (1X)`, p: pred.p_home + pred.p_draw },
      { name: `No draw — ${H} or ${A} (12)`, p: pred.p_home + pred.p_away },
      { name: `Draw or ${A} (X2)`, p: pred.p_draw + pred.p_away },
    ]},
    { title: "Both teams to score (BTTS / GG–NG)", options: [
      { name: "Yes (GG)", p: m.btts_yes }, { name: "No (NG)", p: m.btts_no },
    ]},
  ];
  if (m.btts_2plus !== undefined) sections.push({
    title: "Both teams to score 2+ goals",
    options: [{ name: "Yes", p: m.btts_2plus }, { name: "No", p: 1 - m.btts_2plus }],
  });
  sections.push({
    title: "Half-time result (HT 1X2)",
    options: [{ name: `${H} (1)`, p: m.ht_home }, { name: "Draw (X)", p: m.ht_draw }, { name: `${A} (2)`, p: m.ht_away }],
  });
  if (m.first_home !== undefined) sections.push({
    title: "First team to score (1st goal)",
    options: [{ name: H, p: m.first_home }, { name: "None", p: m.first_none }, { name: A, p: m.first_away }],
  });

  const ouRow = (over?: number) => over === undefined
    ? [] : [{ name: "Over", p: over }, { name: "Under", p: 1 - over }];

  if (m.over_0_5 !== undefined) sections.push({ title: "Total goals — Over/Under 0.5", options: ouRow(m.over_0_5) });
  sections.push({ title: "Total goals — Over/Under 1.5", options: [{ name: "Over 1.5", p: m.over_1_5 }, { name: "Under 1.5", p: m.under_1_5 }]});
  sections.push({ title: "Total goals — Over/Under 2.5", highlight: true, options: [{ name: "Over 2.5", p: m.over_2_5 }, { name: "Under 2.5", p: m.under_2_5 }]});
  sections.push({ title: "Total goals — Over/Under 3.5", options: [{ name: "Over 3.5", p: m.over_3_5 }, { name: "Under 3.5", p: m.under_3_5 }]});
  if (m.over_4_5 !== undefined) sections.push({ title: "Total goals — Over/Under 4.5", options: ouRow(m.over_4_5) });
  if (m.over_5_5 !== undefined) sections.push({ title: "Total goals — Over/Under 5.5", options: ouRow(m.over_5_5) });

  // Result & goals combinations ("1 & GG", "1X & Over 1.5") and team goals.
  // Same titles as the web predictor. The API sends only the combinations
  // that passed the held-out calibration audit (club/predict.py
  // COMBO_MARKET_KEYS), so a missing key means "not offered".
  if (m.home_and_gg !== undefined) {
    const results = [
      { key: "gg", title: "Result & GG", label: "GG" },
      { key: "ng", title: "Result & NG", label: "NG" },
      { key: "over_1_5", title: "Result & Over 1.5", label: "Over 1.5" },
      { key: "over_2_5", title: "Result & Over 2.5", label: "Over 2.5" },
      { key: "under_2_5", title: "Result & Under 2.5", label: "Under 2.5" },
      { key: "under_3_5", title: "Result & Under 3.5", label: "Under 3.5" },
    ];
    for (const { key, title, label } of results) {
      if (m[`home_and_${key}`] === undefined) continue;
      sections.push({ title, options: [
        { name: `${H} & ${label} (1 & ${label})`, p: m[`home_and_${key}`] },
        { name: `Draw & ${label} (X & ${label})`, p: m[`draw_and_${key}`] },
        { name: `${A} & ${label} (2 & ${label})`, p: m[`away_and_${key}`] },
      ]});
    }
    const doubles = [
      { key: "over_1_5", title: "Double chance & Over 1.5", label: "Over 1.5" },
      { key: "over_2_5", title: "Double chance & Over 2.5", label: "Over 2.5" },
      { key: "gg", title: "Double chance & GG", label: "GG" },
    ];
    for (const { key, title, label } of doubles) {
      if (m[`dc_1x_and_${key}`] === undefined) continue;
      sections.push({ title, options: [
        { name: `${H} or Draw & ${label} (1X & ${label})`, p: m[`dc_1x_and_${key}`] },
        { name: `${H} or ${A} & ${label} (12 & ${label})`, p: m[`dc_12_and_${key}`] },
        { name: `Draw or ${A} & ${label} (X2 & ${label})`, p: m[`dc_x2_and_${key}`] },
      ]});
    }
    if (m.gg_and_over_2_5 !== undefined) sections.push({ title: "GG & Over/Under 2.5", options: [
      { name: "GG & Over 2.5", p: m.gg_and_over_2_5 },
      { name: "GG & Under 2.5", p: m.gg_and_under_2_5 },
    ]});
  }
  for (const [side, team] of [["home", H], ["away", A]] as const) {
    for (const line of ["0.5", "1.5", "2.5"]) {
      const over = m[`${side}_over_${line.replace(".", "_")}`];
      if (over === undefined) continue;
      sections.push({ title: `${team} goals — Over/Under ${line}`, options: [
        { name: `${team} Over ${line}`, p: over },
        { name: `${team} Under ${line}`, p: 1 - over },
      ]});
    }
  }

  if (m.early_over_1_5 !== undefined) sections.push({
    title: "Early goals · Over 1.5 (first ~20 min)", options: ouRow(m.early_over_1_5),
  });
  if (m.early_over_2_5 !== undefined) sections.push({
    title: "Early goals · Over 2.5", options: ouRow(m.early_over_2_5),
  });

  sections.push({ title: "Clean sheet", options: [
    { name: `${H} keep CS`, p: m.clean_sheet_home },
    { name: `${A} keep CS`, p: m.clean_sheet_away },
  ]});
  sections.push({ title: `${H} winning margin`, options: [
    { name: "by 1", p: m.home_margin_1 }, { name: "by 2", p: m.home_margin_2 },
    { name: "by 3+", p: m.home_margin_3plus },
  ]});
  sections.push({ title: `${A} winning margin`, options: [
    { name: "by 1", p: m.away_margin_1 }, { name: "by 2", p: m.away_margin_2 },
    { name: "by 3+", p: m.away_margin_3plus },
  ]});

  if (m.handicap_home_minus_1) sections.push({
    title: `3-way handicap 0:1 — ${H} −1 (away starts 1–0)`,
    options: [
      { name: H, p: m.handicap_home_minus_1.home },
      { name: "Draw", p: m.handicap_home_minus_1.draw },
      { name: A, p: m.handicap_home_minus_1.away },
    ],
  });
  if (m.handicap_home_plus_1) sections.push({
    title: `3-way handicap 1:0 — ${H} +1 (home starts 1–0)`,
    options: [
      { name: H, p: m.handicap_home_plus_1.home },
      { name: "Draw", p: m.handicap_home_plus_1.draw },
      { name: A, p: m.handicap_home_plus_1.away },
    ],
  });

  if (m.asian_home_minus_1_5) sections.push({
    title: `Asian Handicap −1.5 (${H})`,
    options: [
      { name: `${H} −1.5`, p: m.asian_home_minus_1_5.home },
      { name: `${A} +1.5`, p: m.asian_home_minus_1_5.away },
    ],
  });
  if (m.asian_home_minus_0_5) sections.push({
    title: `Asian Handicap −0.5 (${H})`,
    options: [
      { name: `${H} −0.5`, p: m.asian_home_minus_0_5.home },
      { name: `${A} +0.5`, p: m.asian_home_minus_0_5.away },
    ],
  });
  if (m.asian_home_plus_0_5) sections.push({
    title: `Asian Handicap +0.5 (${H})`,
    options: [
      { name: `${H} +0.5`, p: m.asian_home_plus_0_5.home },
      { name: `${A} −0.5`, p: m.asian_home_plus_0_5.away },
    ],
  });

  if (m.home_lead_1 !== undefined) {
    sections.push({ title: `${H} to lead by 1+ at any time`,
      options: [{ name: "Yes", p: m.home_lead_1 }, { name: "No", p: 1 - m.home_lead_1 }]});
    sections.push({ title: `${H} to lead by 2+ at any time`,
      options: [{ name: "Yes", p: m.home_lead_2 }, { name: "No", p: 1 - m.home_lead_2 }]});
    sections.push({ title: `${A} to lead by 1+ at any time`,
      options: [{ name: "Yes", p: m.away_lead_1 }, { name: "No", p: 1 - m.away_lead_1 }]});
    sections.push({ title: `Any team to lead by 2+ at any time`,
      options: [{ name: "Yes", p: m.any_team_lead_2 }, { name: "No", p: 1 - m.any_team_lead_2 }]});
  }

  sections.push({ title: "Draw at 90'", options: [
    { name: "Yes → ET/pens", p: m.draw_at_90 },
    { name: "Decided",       p: 1 - m.draw_at_90 },
  ]});

  return (
    <View style={{ gap: 10, marginTop: 10 }}>
      <Text style={s.section}>📊 All markets · estimated chance &amp; fair odds</Text>
      <Text style={s.marketGuide}>
        Each percentage is BankerAI&apos;s estimated chance for that selection—not a guarantee. {" "}
        Bookmaker guide: 1 = home, X = draw, 2 = away; GG/NG means both teams to score Yes/No.
        Use the code in brackets when searching Bet9ja, BetKing, SportyBet or 1xBet. Availability varies by match.
      </Text>
      {sections.filter((sec) => sec.options.length > 0).map((sec, idx) => (
        <MarketSection key={idx} title={sec.title} options={sec.options} highlight={sec.highlight} />
      ))}
    </View>
  );
}

/** Shown when the API sent no market list: sign in, or a paid plan.
 *  It used to be one line naming the markets ("Both teams to score,
 *  Over/Under…"), which tells a reader who does not know those terms
 *  nothing. Now each market is laid out with a plain line on what it means
 *  and the chance hidden, and today's open match is one tap away with every
 *  number showing. Same content as the website (shared/marketPreview.ts). */
function LockedMarkets({ home, away, league, openMatch, onOpenMatch }: {
  home: string; away: string; league: string;
  openMatch: OpenMatch | null; onOpenMatch: (om: OpenMatch) => void;
}) {
  const { session } = useSession();
  const markets = lockedMarketPreview(home, away);
  const showingOpen = !!openMatch && openMatch.league === league
    && openMatch.home === home && openMatch.away === away;
  return (
    <View style={[s.marketCard, { marginTop: 10, gap: 10 }]}>
      <Text style={s.marketTitle}>Every market for this match</Text>
      <Text style={s.marketGuide}>
        Free shows the match result above. A paid plan shows a chance and fair odds for each
        selection below, on every match.
      </Text>
      {openMatch && !showingOpen && (
        <View style={s.openBox}>
          <Text style={s.openNoteText}>
            <Text style={s.openNoteStrong}>See it with the numbers:</Text> today's open match is{" "}
            <Text style={s.openNoteStrong}>{openMatch.home_display} v {openMatch.away_display}</Text>
            {openMatch.league_name ? ` (${openMatch.flag} ${openMatch.league_name})` : ""}. Every market
            shows on it, free, and it doesn't use your daily checks.
          </Text>
          <Pressable style={s.openBtn} accessibilityRole="button" onPress={() => onOpenMatch(openMatch)}>
            <Text style={s.openBtnText}>Open {openMatch.home_display} v {openMatch.away_display}</Text>
          </Pressable>
        </View>
      )}
      {markets.map((market) => (
        <View key={market.title} style={s.previewCard}>
          <Text style={s.marketTitle}>{market.title}</Text>
          <Text style={s.previewExplain}>{market.explain}</Text>
          <View style={s.previewRow}>
            {market.options.map((option) => (
              <View key={option} style={s.previewChip} accessibilityLabel={`${option}, chance hidden`}>
                <Text style={s.previewChipText}>{option}</Text>
                <Text style={s.previewHidden}>{HIDDEN_CHANCE}</Text>
              </View>
            ))}
          </View>
          {market.more && <Text style={s.previewMore}>{market.more}</Text>}
        </View>
      ))}
      <Text style={s.previewMore}>Some markets depend on the league's data, so a few matches show fewer.</Text>
      <Text style={s.marketGuide}>
        {session ? "Plans are managed on bankerai.ng." : "Already a member? Sign in to see them here."}
      </Text>
      <Pressable
        style={s.cta}
        onPress={() => (session ? Linking.openURL("https://bankerai.ng/pricing") : router.push("/login"))}
      >
        <Text style={s.ctaText}>{session ? "See plans on bankerai.ng" : "Sign in"}</Text>
      </Pressable>
    </View>
  );
}

function MarketSection({ title, options, highlight }:
  { title: string; options: { name: string; p: number }[]; highlight?: boolean }) {
  const best = Math.max(...options.map((o) => o.p));
  return (
    <View style={[s.marketCard, highlight && s.marketCardHighlight]}>
      <Text style={s.marketTitle}>{title}</Text>
      <View style={s.marketRow}>
        {options.map((o) => {
          const isBest = o.p === best;
          return (
            <View key={o.name} style={[s.marketCell, isBest && s.marketCellBest]}>
              <Text style={s.marketCellName}>{o.name}</Text>
              <View>
                <Text style={[s.marketCellPct, isBest && s.marketCellPctBest]}>
                  {Math.round(o.p * 100)}%
                </Text>
                <Text style={s.marketCellOdds}>
                  @ {(1 / Math.max(0.001, o.p)).toFixed(2)}
                </Text>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** A horizontal row of pills that keeps the selected one in view. When the
 *  open-match button switched to Ekstraklasa, the league and both teams were
 *  selected but sat off-screen to the right, so the rows looked unpicked. */
function PillScroll({ selected, children }: {
  selected: string;
  children: (register: (key: string) => (e: LayoutChangeEvent) => void) => ReactNode;
}) {
  const ref = useRef<ScrollViewInstance>(null);
  const positions = useRef<Record<string, { x: number; w: number }>>({});
  const viewport = useRef({ x: 0, w: 0 });
  const reveal = useCallback(() => {
    const p = positions.current[selected];
    if (!p || !ref.current) return;
    const { x, w } = viewport.current;
    if (w === 0) return;                                    // row not measured yet
    if (p.x >= x && p.x + p.w <= x + w) return;             // already visible
    ref.current.scrollTo({ x: Math.max(0, p.x - 16), animated: true });
  }, [selected]);
  useEffect(reveal, [reveal]);
  const register = (key: string) => (e: LayoutChangeEvent) => {
    positions.current[key] = { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width };
    if (key === selected) reveal();
  };
  return (
    <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false}
      contentContainerStyle={s.pillRow} scrollEventThrottle={32}
      onLayout={(e) => { viewport.current.w = e.nativeEvent.layout.width; reveal(); }}
      onScroll={(e) => { viewport.current.x = e.nativeEvent.contentOffset.x; }}>
      {children(register)}
    </ScrollView>
  );
}

function TeamPicker({ teams, value, onChange }:
  { teams: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <PillScroll selected={value}>
      {(register) => teams.map((t) => (
        <Pressable key={t} onLayout={register(t)} onPress={() => onChange(t)}
          style={[s.pill, value === t && s.pillActive]}>
          <Text style={value === t ? s.pillTextActive : s.pillText}>{t}</Text>
        </Pressable>
      ))}
    </PillScroll>
  );
}

function Row3({ title, value, sub }: { title: string; value: string; sub: string }) {
  return (
    <View style={s.metricCard}>
      <Text style={s.metricLabel}>{title}</Text>
      <Text style={s.metricValue}>{value}</Text>
      <Text style={s.metricSub}>{sub}</Text>
    </View>
  );
}


const s = StyleSheet.create({
  container: { padding: 16, paddingBottom: 40 },
  label: { color: "#8b949e", fontSize: 12, marginTop: 12, marginBottom: 6 },
  pillRow: { gap: 6, paddingRight: 20 },
  pill: {
    paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "#161b22",
    borderColor: "#30363d", borderWidth: 1,
  },
  pillActive: { backgroundColor: "#008751", borderColor: "#008751" },
  pillMuted:  { opacity: 0.55, borderStyle: "dashed" },
  pillText: { color: "#8b949e", fontSize: 13 },
  pillTextActive: { color: "#fff", fontSize: 13, fontWeight: "600" },
  pillTextMuted:  { color: "#8b949e", fontSize: 13, fontStyle: "italic" },
  comingSoonBanner: {
    backgroundColor: "rgba(240, 195, 74, 0.10)",
    borderColor: "rgba(240, 195, 74, 0.40)",
    borderWidth: 1, borderRadius: 10, padding: 14, marginTop: 16,
  },
  comingSoonText: { color: "#F0C34A", fontSize: 13, lineHeight: 18 },
  cta: {
    backgroundColor: "#008751",
    padding: 14, borderRadius: 10, alignItems: "center", marginTop: 16,
  },
  ctaText: { color: "#fff", fontWeight: "700" },
  metricCard: {
    backgroundColor: "#161b22", borderColor: "#30363d",
    borderWidth: 1, borderRadius: 10, padding: 14,
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
  },
  metricLabel: { color: "#c9d1d9", fontSize: 14 },
  metricValue: { color: "#fff", fontSize: 22, fontWeight: "800" },
  metricSub:   { color: "#00b871", fontSize: 12 },
  scoreCard: {
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 10, padding: 16, alignItems: "center",
  },
  scoreLabel: { color: "#8b949e", fontSize: 12 },
  scoreValue: { color: "#fff", fontSize: 16, fontWeight: "600", marginTop: 4 },
  section: { color: "#fff", fontSize: 16, fontWeight: "700", marginTop: 8 },
  openNote: {
    backgroundColor: "rgba(0, 135, 81, 0.10)", borderColor: "rgba(0, 135, 81, 0.5)",
    borderWidth: 1, borderRadius: 10, padding: 12,
  },
  openNoteText: { color: "#c9d1d9", fontSize: 13, lineHeight: 18 },
  openNoteStrong: { color: "#fff", fontWeight: "700" },
  openBox: {
    backgroundColor: "#0d1117", borderColor: "rgba(0, 135, 81, 0.5)",
    borderWidth: 1, borderRadius: 8, padding: 12, gap: 10,
  },
  openBtn: {
    alignSelf: "flex-start", borderColor: "#008751", borderWidth: 1,
    borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8,
  },
  openBtnText: { color: "#00b871", fontWeight: "600", fontSize: 13 },
  previewCard: {
    backgroundColor: "#0d1117", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 8, padding: 10,
  },
  previewExplain: { color: "#8b949e", fontSize: 12, lineHeight: 17, marginTop: -4 },
  previewRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  previewChip: {
    flexDirection: "row", alignItems: "center", gap: 6,
    borderColor: "#30363d", borderWidth: 1, borderRadius: 6,
    paddingHorizontal: 8, paddingVertical: 5,
  },
  previewChipText: { color: "#c9d1d9", fontSize: 12 },
  previewHidden: { color: "#6e7681", fontSize: 12, fontWeight: "700" },
  previewMore: { color: "#6e7681", fontSize: 11, marginTop: 6 },
  marketCard: {
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 8, padding: 12,
  },
  marketGuide: {
    color: "#8b949e", fontSize: 12, lineHeight: 18,
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 8, padding: 10,
  },
  marketCardHighlight: {
    borderColor: "rgba(0, 135, 81, 0.5)",
  },
  marketTitle: {
    color: "#8b949e", fontSize: 10, letterSpacing: 1, textTransform: "uppercase",
    marginBottom: 8,
  },
  marketRow: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  marketCell: {
    flex: 1, minWidth: 100,
    backgroundColor: "#0d1117", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 6, padding: 8,
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
  },
  marketCellBest: {
    backgroundColor: "rgba(0, 135, 81, 0.15)",
    borderColor: "rgba(0, 135, 81, 0.5)",
  },
  marketCellName: { color: "#c9d1d9", fontSize: 12, flex: 1, marginRight: 4 },
  marketCellPct: { color: "#fff", fontSize: 13, fontWeight: "700", textAlign: "right" },
  marketCellPctBest: { color: "#00b871" },
  marketCellOdds: { color: "#8b949e", fontSize: 10, textAlign: "right" },
  sampleBanner: {
    backgroundColor: "rgba(240, 195, 74, 0.1)",
    borderColor: "rgba(240, 195, 74, 0.4)",
    borderWidth: 1, borderRadius: 8, padding: 10,
  },
  refusalText: { color: "#f0c34a", fontSize: 14, lineHeight: 20 },
  sampleText: { color: "#f0c34a", fontSize: 12, lineHeight: 18 },
});
