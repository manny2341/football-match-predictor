import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator, Pressable, ScrollView, Share,
  StyleSheet, Text, TextInput, View,
} from "react-native";
import { api, type Pick } from "@/lib/api";
import { loadPreferences, DEFAULT_PREFS, type UserPreferences } from "@/lib/preferences";
import {
  buildAccumulators, formatSlipForShare, parseTargetOdds, targetReport, type AccumulatorSlip,
} from "@/lib/accumulator";
import { displayPickTerms } from "@/lib/marketTerms";
import { authoritativeErrorMessage } from "@/lib/authoritativeRequest";
import { AccountableDataNotice } from "@/components/AccountableDataNotice";
import { ChanceBadge } from "@/components/ChanceBadge";
import { builderPreferences, widenedFeedNote, type WidenedFeed } from "../../shared/widenedFeed";
import { LeagueRecordLine, LeagueRecordNote } from "@/components/LeagueRecordLine";
import { chanceBand } from "@/lib/confidence";
import { slipAdjustmentNote } from "../../shared/accumulatorChance";
import {
  fixtureDateFilterLabel, formatKickoff, hasKickedOff, matchesFixtureDateFilter,
  type FixtureDateFilter,
} from "../../shared/fixtureDates";

const LEG_OPTIONS = [2, 3, 5, 7, 10];
const STAKE_OPTIONS = [500, 1000, 2000, 5000, 10000];
const DATE_OPTIONS: { key: FixtureDateFilter; name: string }[] = [
  { key: "today", name: "Today" },
  { key: "tomorrow", name: "Tomorrow" },
  { key: "weekend", name: "Weekend" },
  { key: "all", name: "All" },
];

function SlipChanceBlock({ slip }: { slip: AccumulatorSlip }) {
  const band = chanceBand(slip.combined_prob);
  const pct = Math.round(slip.combined_prob * 100);
  const note = slipAdjustmentNote({
    prob: slip.combined_prob,
    naive: slip.combined_prob_naive,
    penalty: slip.correlation_penalty,
    calibrated: slip.legs.every((leg) => typeof leg.calibrated_prob === "number"),
  });
  return (
    <View
      accessible
      accessibilityLabel={`${pct}% chance all ${slip.legs.length} legs land (${band.label})`}
      style={[s.chanceBlock, { borderColor: band.border, backgroundColor: band.bg }]}
    >
      <Text style={s.chanceLabel}>Chance all {slip.legs.length} legs land</Text>
      <View style={s.chanceRow}>
        <Text style={[s.chancePct, { color: band.fg }]}>{pct}%</Text>
        <Text style={[s.chanceBand, { color: band.fg, borderColor: band.border }]}>{band.label.toUpperCase()}</Text>
      </View>
      <Text style={s.chanceLoses}>so it loses about {100 - pct} times in 100</Text>
      {note && <Text style={s.chanceNote}>{note}</Text>}
    </View>
  );
}

export default function Accumulator() {
  const [pool, setPool] = useState<Pick[]>([]);
  // 3, as on the website: five legs from one day's window rarely fills.
  const [numLegs, setNumLegs] = useState(3);
  const [stake, setStake] = useState(1000);
  const [customOdds, setCustomOdds] = useState("");
  const [loading, setLoading] = useState(true);
  const [savedPrefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFS);
  const [widened, setWidened] = useState<WidenedFeed>(null);
  const prefs = useMemo(() => builderPreferences(savedPrefs, widened), [savedPrefs, widened]);
  const [error, setError] = useState<string | null>(null);
  // The builder used to draw from every upcoming pick, so one slip could mix
  // tonight's games with fixtures weeks away. A slip is placed now; it is
  // built from the window the reader is betting in.
  const [dateFilter, setDateFilter] = useState<FixtureDateFilter>("today");

  const loadPool = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const feed = await api.picksPool();
      setPool(feed.picks);
      setWidened(feed.widened);
    } catch (loadError) {
      setPool([]);
      setError(authoritativeErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPreferences().then(setPrefs);
    void loadPool();
  }, [loadPool]);

  // Started matches can't be backed, so they never reach the builder.
  const livePool = useMemo(() => pool.filter((p) => !hasKickedOff(p.date)), [pool]);
  const dateCounts = useMemo(() => {
    const counts = {} as Record<FixtureDateFilter, number>;
    for (const { key } of DATE_OPTIONS) {
      counts[key] = new Set(
        livePool.filter((p) => matchesFixtureDateFilter(p.date, key)).map((p) => p.fixture_id),
      ).size;
    }
    return counts;
  }, [livePool]);
  const windowPool = useMemo(
    () => livePool.filter((p) => matchesFixtureDateFilter(p.date, dateFilter)),
    [livePool, dateFilter],
  );

  const target = parseTargetOdds(customOdds);
  const slips: AccumulatorSlip[] = useMemo(() => {
    if (windowPool.length === 0) return [];
    return buildAccumulators(
      windowPool,
      { num_legs: numLegs, target_odds: target, risk: prefs.risk_tolerance },
      prefs,
    );
  }, [windowPool, numLegs, target, prefs]);

  // A target the slips do not reach has to be said out loud, as on the
  // website. The app used to show slips 30% off the target with no word.
  const missed = useMemo(
    () => targetReport(
      windowPool, slips,
      { num_legs: numLegs, target_odds: target, risk: prefs.risk_tolerance },
      LEG_OPTIONS, prefs,
    ),
    [windowPool, slips, numLegs, target, prefs],
  );

  async function share(slip: AccumulatorSlip) {
    try {
      await Share.share({ message: formatSlipForShare(slip) });
    } catch {}
  }

  if (loading) return (
    <View style={s.center}><ActivityIndicator color="#00b871" /></View>
  );

  return (
    <ScrollView contentContainerStyle={s.container}>
      <Text style={s.h1}>🎫 Accumulator builder</Text>
      <Text style={s.sub}>
        Tell us number of legs + target odds. We build 3 slips optimised for
        different risk/reward.
      </Text>

      {/* Date window */}
      <Text style={s.label}>When are you betting?</Text>
      <View style={s.pillRow}>
        {DATE_OPTIONS.map(({ key, name }) => (
          <Pressable key={key} onPress={() => setDateFilter(key)}
            accessibilityRole="button" accessibilityState={{ selected: dateFilter === key }}
            style={[s.pill, dateFilter === key && s.pillActive]}>
            <Text style={dateFilter === key ? s.pillTextActive : s.pillText}>
              {name}{key !== "all" ? ` · ${fixtureDateFilterLabel(key)}` : ""}
            </Text>
            <Text style={dateFilter === key ? s.pillCountActive : s.pillCount}>
              {dateCounts[key]} {dateCounts[key] === 1 ? "match" : "matches"}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* Legs */}
      <Text style={s.label}>Number of legs</Text>
      <View style={s.pillRow}>
        {LEG_OPTIONS.map((n) => (
          <Pressable key={n} onPress={() => setNumLegs(n)}
            style={[s.pill, numLegs === n && s.pillActive]}>
            <Text style={numLegs === n ? s.pillTextActive : s.pillText}>
              {n}-fold
            </Text>
          </Pressable>
        ))}
      </View>

      {/* Stake */}
      <Text style={s.label}>Your stake</Text>
      <View style={s.pillRow}>
        {STAKE_OPTIONS.map((v) => (
          <Pressable key={v} onPress={() => setStake(v)}
            style={[s.pill, stake === v && s.pillActive]}>
            <Text style={stake === v ? s.pillTextActive : s.pillText}>
              ₦{v.toLocaleString()}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* Custom odds */}
      <Text style={s.label}>Target total odds (optional)</Text>
      <TextInput
        value={customOdds}
        onChangeText={setCustomOdds}
        keyboardType="decimal-pad"
        placeholder="e.g. 10.0"
        placeholderTextColor="#666"
        style={s.input}
      />
      {target ? (
        <Text style={s.inputHint}>
          Each pick has one fixed price, so few totals are possible. We build the closest
          slip today's picks allow.
        </Text>
      ) : null}

      {/* Slips */}
      <View style={{ height: 12 }} />

      {error && <AccountableDataNotice message={error} onRetry={loadPool} />}

      {!error && livePool.length > 0 && widenedFeedNote(widened) && (
        <Text style={s.widened}>{widenedFeedNote(widened)}</Text>
      )}

      {!error && livePool.length === 0 && (
        <Text style={s.empty}>No picks available yet.</Text>
      )}
      {!error && livePool.length > 0 && windowPool.length === 0 && (
        <Text style={s.empty}>
          No upcoming matches in this window. Try Tomorrow, Weekend or All.
        </Text>
      )}
      {!error && windowPool.length > 0 && slips.length === 0 && (
        <Text style={s.empty}>
          Can't build a {numLegs}-leg slip from {dateCounts[dateFilter]}{" "}
          {dateCounts[dateFilter] === 1 ? "match" : "matches"} in this window.
          Try fewer legs or a wider window.
        </Text>
      )}

      {!error && missed && target && (
        <View style={s.notice} accessibilityRole="alert">
          <Text style={s.noticeTitle}>
            No {numLegs}-leg slip reaches {Number(target.toFixed(2))}× today
          </Text>
          <Text style={s.noticeBody}>
            The closest is <Text style={s.noticeStrong}>{missed.closest.toFixed(2)}×</Text>.{" "}
            {missed.suggestedLegs ? (
              <>
                <Text style={s.noticeStrong}>{missed.suggestedLegs} legs</Text> can reach it from
                this window's picks.
              </>
            ) : (
              <>
                No leg count reaches {Number(target.toFixed(2))}× from this window's picks. Try
                a {missed.closest < target ? "lower target or a wider window" : "higher target"}.
              </>
            )}
          </Text>
          {missed.suggestedLegs ? (
            <Pressable
              onPress={() => { if (missed.suggestedLegs) setNumLegs(missed.suggestedLegs); }}
              accessibilityRole="button"
              style={s.noticeBtn}
            >
              <Text style={s.noticeBtnText}>Use {missed.suggestedLegs} legs</Text>
            </Pressable>
          ) : null}
        </View>
      )}

      {slips.map((slip, i) => (
        <View key={i} style={s.slipCard}>
          <View style={s.slipHeader}>
            <View>
              <Text style={s.slipLabel}>
                Option {i + 1} · {slip.label}
              </Text>
              <Text style={s.slipOdds}>
                {slip.total_odds.toFixed(2)} <Text style={s.slipOddsSub}>fair odds</Text>
              </Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text style={s.slipStakeLabel}>₦{stake.toLocaleString()} at fair odds →</Text>
              <Text style={s.slipStakeValue}>
                ₦{Math.round(slip.total_odds * stake).toLocaleString()}
              </Text>
            </View>
          </View>

          {/* The chance of the slip landing, at the same weight as the
              payout above and coloured by band, with the losses spelled out.
              It used to be a 13px chip beside "Bookmaker pays". */}
          <SlipChanceBlock slip={slip} />

          <View style={s.chipRow}>
            {/* No EV chip: total_odds is the product of the model's own fair
                odds, so "EV" against it is always 0 and says nothing about a
                real price. Same fix as the web builder, 24 Nov 2026. */}
            <View style={s.chip}>
              <Text style={s.chipLabel}>Bookmaker pays</Text>
              <Text style={s.chipValue}>less than this</Text>
            </View>
          </View>

          {slip.legs.map((leg, li) => (
            <View key={li} style={s.legRow}>
              <Text style={s.legIdx}>{li + 1}.</Text>
              <View style={{ flex: 1 }}>
                <Text style={s.legMatch}>{leg.flag} {leg.home} vs {leg.away}</Text>
                <Text style={s.legKickoff}>{formatKickoff(leg.date)}</Text>
                <Text style={s.legSelection}>
                  {displayPickTerms(leg).selection}
                </Text>
                <LeagueRecordLine league={leg.league} name={leg.league_name} />
                {displayPickTerms(leg).market && (
                  <View style={s.legMarketChip}>
                    <Text style={s.legMarketText}>{displayPickTerms(leg).market}</Text>
                  </View>
                )}
              </View>
              <View style={{ alignItems: "flex-end", gap: 4 }}>
                <ChanceBadge probability={leg.pick_prob} size="small" />
                <Text style={s.legOdds}>Fair {leg.fair_odds.toFixed(2)}</Text>
              </View>
            </View>
          ))}

          <Pressable onPress={() => share(slip)} style={s.shareBtn}>
            <Text style={s.shareBtnText}>📋 Share slip</Text>
          </Pressable>
        </View>
      ))}

      {slips.length > 0 && <LeagueRecordNote />}

      <Text style={s.disclaimer}>
        Each slip's chance uses how often picks at its legs' chances have actually landed, and discounts legs that share a league or market. Estimates, not promises · 18+.
      </Text>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  widened: {
    color: "#c9d1d9", fontSize: 13, lineHeight: 19, backgroundColor: "#161b22",
    borderColor: "#30363d", borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 12,
  },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  container: { padding: 16, paddingBottom: 40 },
  h1: { color: "#fff", fontSize: 22, fontWeight: "700" },
  sub: { color: "#8b949e", fontSize: 13, marginTop: 4, marginBottom: 16 },
  label: { color: "#8b949e", fontSize: 12, marginTop: 12, marginBottom: 6, textTransform: "uppercase", letterSpacing: 1 },
  pillRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: {
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999,
    backgroundColor: "#0d1117", borderColor: "#30363d", borderWidth: 1,
  },
  pillActive: { backgroundColor: "#008751", borderColor: "#008751" },
  pillText: { color: "#8b949e", fontSize: 13 },
  pillTextActive: { color: "#fff", fontSize: 13, fontWeight: "600" },
  pillCount: { color: "#6e7681", fontSize: 11, marginTop: 1 },
  pillCountActive: { color: "#d1fae5", fontSize: 11, marginTop: 1 },
  input: {
    backgroundColor: "#0d1117", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 8, padding: 12, color: "#fff", fontSize: 14,
  },
  inputHint: { color: "#6e7681", fontSize: 11, marginTop: 6, lineHeight: 15 },
  notice: {
    borderColor: "rgba(245,158,11,0.4)", borderWidth: 1, borderRadius: 10,
    backgroundColor: "#161b22", padding: 14, marginBottom: 14,
  },
  noticeTitle: { color: "#fff", fontSize: 15, fontWeight: "700" },
  noticeBody: { color: "#c9d1d9", fontSize: 13, marginTop: 4, lineHeight: 18 },
  noticeStrong: { color: "#fff", fontWeight: "700" },
  noticeBtn: {
    alignSelf: "flex-start", marginTop: 10, borderColor: "#008751", borderWidth: 1,
    borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6,
  },
  noticeBtnText: { color: "#00b871", fontSize: 13, fontWeight: "600" },
  empty: {
    color: "#8b949e", textAlign: "center", padding: 20,
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 10, marginTop: 16,
  },
  slipCard: {
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 12, padding: 14, marginBottom: 14,
  },
  slipHeader: { flexDirection: "row", justifyContent: "space-between", marginBottom: 10 },
  slipLabel: { color: "#8b949e", fontSize: 11, letterSpacing: 1, textTransform: "uppercase" },
  slipOdds: { color: "#fff", fontSize: 24, fontWeight: "800", marginTop: 2 },
  slipOddsSub: { color: "#8b949e", fontSize: 12, fontWeight: "400" },
  slipStakeLabel: { color: "#8b949e", fontSize: 11 },
  slipStakeValue: { color: "#00b871", fontSize: 20, fontWeight: "800" },
  chipRow: { flexDirection: "row", gap: 8, marginBottom: 12 },
  chip: {
    flex: 1, backgroundColor: "#0d1117", borderColor: "#30363d",
    borderWidth: 1, borderRadius: 8, padding: 8,
  },
  chipLabel: { color: "#8b949e", fontSize: 9, textTransform: "uppercase" },
  chipValue: { color: "#fff", fontSize: 13, fontWeight: "700", marginTop: 2 },
  legRow: {
    flexDirection: "row", alignItems: "center", gap: 10,
    backgroundColor: "#0d1117", padding: 10, borderRadius: 8, marginTop: 6,
  },
  legIdx: { color: "#8b949e", width: 18, fontSize: 12 },
  legMatch: { color: "#8b949e", fontSize: 12 },
  legKickoff: { color: "#6e7681", fontSize: 11, marginTop: 1 },
  legSelection: { color: "#fff", fontWeight: "600", marginTop: 2 },
  legMarketChip: {
    marginTop: 4, alignSelf: "flex-start",
    borderColor: "#30363d", borderWidth: 1, borderRadius: 999,
    paddingHorizontal: 6, paddingVertical: 2,
  },
  legMarketText: { color: "#8b949e", fontSize: 9, letterSpacing: 1, textTransform: "uppercase" },
  legOdds: { color: "#00b871", fontSize: 13, fontWeight: "700" },
  chanceBlock: { borderWidth: 1, borderRadius: 10, padding: 12, marginTop: 12 },
  chanceLabel: { color: "#8b949e", fontSize: 10, textTransform: "uppercase", letterSpacing: 1 },
  chanceRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  chancePct: { fontSize: 30, fontWeight: "800", fontVariant: ["tabular-nums"] },
  chanceBand: { fontSize: 10, fontWeight: "700", letterSpacing: 0.5, borderWidth: 1, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1, overflow: "hidden" },
  chanceLoses: { color: "#c9d1d9", fontSize: 12, marginTop: 2 },
  chanceNote: { color: "#8b949e", fontSize: 11, marginTop: 6, lineHeight: 15 },
  shareBtn: {
    backgroundColor: "#008751", padding: 12, borderRadius: 8,
    alignItems: "center", marginTop: 12,
  },
  shareBtnText: { color: "#fff", fontWeight: "700" },
  disclaimer: { color: "#666", fontSize: 10, textAlign: "center", marginTop: 12 },
});
