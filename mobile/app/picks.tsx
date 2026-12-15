import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, type Pick } from "@/lib/api";
import { loadPreferences, hasPreferences, RISK_BANDS, DEFAULT_PREFS, type UserPreferences } from "@/lib/preferences";
import { personalizePicks, type PersonalizedPick } from "@/lib/personalize";
import { displayPickTerms } from "@/lib/marketTerms";
import { authoritativeErrorMessage } from "@/lib/authoritativeRequest";
import { AccountableDataNotice } from "@/components/AccountableDataNotice";
import { chanceBand } from "@/lib/confidence";

/** The pick's chance, big and coloured by band, as on the website's pick
 *  cards. It was a small "@ 1.47 · 68%" line (owner, 14 Dec 2026). */
function ChanceBadge({ probability }: { probability: number }) {
  const band = chanceBand(probability);
  const pct = Math.round(probability * 100);
  return (
    <View
      accessible
      accessibilityLabel={`${pct}% estimated chance (${band.label})`}
      style={[s.badge, { backgroundColor: band.bg, borderColor: band.border }]}
    >
      <Text style={[s.badgePct, { color: band.fg }]}>{pct}%</Text>
      <Text style={s.badgeBand}>{band.label.toUpperCase()}</Text>
    </View>
  );
}

export default function Picks() {
  const [rawPicks, setRawPicks] = useState<Pick[]>([]);
  const [loading, setLoading] = useState(true);
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFS);
  const [hasPrefs, setHasPrefs] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPicks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRawPicks(await api.picks({ n: 30 }));
    } catch (loadError) {
      setRawPicks([]);
      setError(authoritativeErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPicks();
  }, [loadPicks]);

  // Preferences are re-read every time this screen comes into view, not once
  // on mount. Saving in Settings and coming back used to leave the old feed
  // on screen until the app was restarted, because this screen stays mounted
  // in the tab stack.
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadPreferences().then((next) => { if (alive) setPrefs(next); });
      hasPreferences().then((has) => { if (alive) setHasPrefs(has); });
      return () => { alive = false; };
    }, []),
  );

  const picks: PersonalizedPick[] = personalizePicks(rawPicks, prefs, 10, { explainBand: hasPrefs });
  const band = RISK_BANDS[prefs.risk_tolerance];

  if (loading) return (
    <View style={s.center}><ActivityIndicator color="#00b871" /></View>
  );

  return (
    <ScrollView contentContainerStyle={s.container}>
      {!hasPrefs && (
        <Pressable onPress={() => router.push("/settings")} style={s.setupCard}>
          <Text style={s.setupTitle}>Set your preferences to unlock personalized picks</Text>
          <Text style={s.setupSub}>
            Right now you're seeing our default Balanced feed across all leagues.
          </Text>
          <View style={s.setupCta}>
            <Text style={s.setupCtaText}>⚙️ Set preferences →</Text>
          </View>
        </Pressable>
      )}

      <View style={s.feedRow}>
        <Text style={s.feedLabel}>Your feed:</Text>
        <Text style={s.feedValue}>
          {band.label}
          {prefs.favourite_leagues.length > 0
            ? ` · ${prefs.favourite_leagues.length} league${prefs.favourite_leagues.length > 1 ? "s" : ""}`
            : " · all leagues"}
          {prefs.favourite_teams.length > 0 && ` · ${prefs.favourite_teams.length} fav`}
        </Text>
        <Pressable onPress={() => router.push("/settings")} style={{ marginLeft: "auto" }}>
          <Text style={s.change}>⚙️</Text>
        </Pressable>
      </View>

      {error && <AccountableDataNotice message={error} onRetry={loadPicks} />}

      {!error && picks.map((p, i) => (
        <View key={`${p.home}-${p.away}-${i}`} style={s.card}>
          <View style={s.row}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={s.rank}>#{i + 1} · {p.flag} {p.league_name}</Text>
              <Text style={s.match}>{p.home} vs {p.away}</Text>
              <Text style={s.pickTeam}>{displayPickTerms(p).selection}</Text>
              <Text style={s.odds}>fair {p.fair_odds.toFixed(2)}</Text>
            </View>
            <ChanceBadge probability={p.pick_prob} />
          </View>
          {displayPickTerms(p).market && (
            <View style={s.marketChip}>
              <Text style={s.marketText}>{displayPickTerms(p).market}</Text>
            </View>
          )}

          {p.personal_reasons.length > 0 && (
            <View style={s.chipRow}>
              {p.personal_reasons.map((r, ri) => (
                <View key={ri} style={s.chip}>
                  <Text style={s.chipText}>⭐ {r}</Text>
                </View>
              ))}
            </View>
          )}

          {p.actual_score && (
            <Text style={s.actual}>
              Actual: {p.home} {p.actual_score.home}–{p.actual_score.away} {p.away}{" "}
              {p.correct ? "✅" : "❌"}
            </Text>
          )}
          <Text style={s.whyHeader}>Why:</Text>
          {p.reasons.map((r, ri) => (
            <Text key={ri} style={s.reason}>• {r}</Text>
          ))}
        </View>
      ))}
      {!error && picks.length === 0 && (
        <Text style={s.empty}>
          No upcoming picks right now. Check back later for the next match day.
        </Text>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  container: { padding: 16, gap: 10, paddingBottom: 40 },
  setupCard: {
    backgroundColor: "rgba(0, 135, 81, 0.1)",
    borderColor: "rgba(0, 135, 81, 0.4)",
    borderWidth: 1, borderRadius: 10, padding: 14, marginBottom: 8,
  },
  setupTitle: { color: "#fff", fontWeight: "600" },
  setupSub: { color: "#8b949e", fontSize: 12, marginTop: 4 },
  setupCta: {
    backgroundColor: "#008751", alignSelf: "flex-start",
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6, marginTop: 10,
  },
  setupCtaText: { color: "#fff", fontWeight: "600", fontSize: 13 },
  feedRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 4 },
  feedLabel: { color: "#8b949e", fontSize: 12 },
  feedValue: { color: "#c9d1d9", fontSize: 12 },
  change: { color: "#8b949e", fontSize: 16 },
  hitPill: {
    backgroundColor: "#f0c34a" + "22",
    borderColor: "#f0c34a",
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 6, paddingHorizontal: 12,
    alignSelf: "flex-start", marginBottom: 6,
  },
  hitText: { color: "#f0c34a", fontSize: 12, fontWeight: "700" },
  card: { backgroundColor: "#161b22", borderColor: "#30363d",
          borderWidth: 1, borderRadius: 12, padding: 14 },
  row: { flexDirection: "row", alignItems: "center" },
  badge: {
    minWidth: 72, alignItems: "center", borderWidth: 1, borderRadius: 8,
    paddingHorizontal: 8, paddingVertical: 6,
  },
  badgePct: { fontSize: 22, fontWeight: "800", lineHeight: 24, fontVariant: ["tabular-nums"] },
  badgeBand: { color: "#c9d1d9", fontSize: 10, fontWeight: "700", letterSpacing: 0.5, marginTop: 2 },
  rank: { color: "#8b949e", fontSize: 11 },
  match: { color: "#fff", fontSize: 16, fontWeight: "600", marginTop: 2 },
  pickLabel: { color: "#8b949e", fontSize: 11 },
  pickTeam: { color: "#00b871", fontSize: 14, fontWeight: "600", marginTop: 6 },
  odds: { color: "#8b949e", fontSize: 12, marginTop: 2 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 },
  chip: {
    backgroundColor: "rgba(0, 135, 81, 0.15)",
    borderColor: "rgba(0, 135, 81, 0.35)",
    borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4,
  },
  chipText: { color: "#00b871", fontSize: 11, fontWeight: "500" },
  actual: { color: "#8b949e", fontSize: 12, marginTop: 6 },
  whyHeader: { color: "#8b949e", fontSize: 11, marginTop: 8 },
  reason: { color: "#c9d1d9", fontSize: 13, marginTop: 2, lineHeight: 18 },
  empty: { color: "#8b949e", textAlign: "center" },
  marketChip: {
    marginTop: 8,
    alignSelf: "flex-start",
    backgroundColor: "#0d1117",
    borderColor: "#30363d",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  marketText: { color: "#8b949e", fontSize: 10, letterSpacing: 1, textTransform: "uppercase" },
});
