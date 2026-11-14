import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet,
  Text, TextInput, View,
} from "react-native";
import { api, type Pick } from "@/lib/api";
import {
  loadBets, saveBet, updateBetStatus, deleteBet,
  loadBankroll, saveBankroll,
  computeStats, kellyRecommendation,
  type Bet,
} from "@/lib/tracker";
import { displayPickTerms } from "@/lib/marketTerms";
import { authoritativeErrorMessage } from "@/lib/authoritativeRequest";
import { AccountableDataNotice } from "@/components/AccountableDataNotice";
import { useSession } from "@/lib/session";
import { createEmptyTrackerDraft, createTrackerLoadGuard } from "@/lib/trackerIdentity";

export default function Tracker() {
  const { session } = useSession();
  const trackerOwner = session?.user.id ?? "anonymous";
  const [bets, setBets] = useState<Bet[]>([]);
  const [bankroll, setBankroll] = useState(10_000);
  const [bankrollInput, setBankrollInput] = useState("10000");
  const [picks, setPicks] = useState<Pick[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [f, setF] = useState(createEmptyTrackerDraft);
  const [picksError, setPicksError] = useState<string | null>(null);
  const trackerLoadGuard = useRef(createTrackerLoadGuard());
  const trackerLoadToken = useRef(0);

  const loadPicks = useCallback(async () => {
    setLoading(true);
    setPicksError(null);
    try {
      setPicks(await api.picks({ n: 20 }));
    } catch (loadError) {
      setPicks([]);
      setPicksError(authoritativeErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useLayoutEffect(() => {
    const token = trackerLoadGuard.current.begin();
    trackerLoadToken.current = token;
    setBets([]);
    setBankroll(10_000);
    setBankrollInput("10000");
    setF(createEmptyTrackerDraft());
    setShowForm(false);
    void Promise.all([loadBets(trackerOwner), loadBankroll(trackerOwner)])
      .then(([b, br]) => {
        if (!trackerLoadGuard.current.isCurrent(token)) return;
        setBets(b); setBankroll(br); setBankrollInput(String(br));
      });
    return () => trackerLoadGuard.current.invalidate(token);
  }, [trackerOwner]);

  useEffect(() => {
    void loadPicks();
  }, [loadPicks]);

  const stats = computeStats(bets);
  type TrackerContext = { owner: string; token: number };
  function trackerContext(): TrackerContext {
    return { owner: trackerOwner, token: trackerLoadToken.current };
  }
  async function refresh(context: TrackerContext) {
    const nextBets = await loadBets(context.owner);
    if (trackerLoadGuard.current.isCurrent(context.token)) setBets(nextBets);
  }

  async function updateBankroll(text: string) {
    setBankrollInput(text);
    const val = parseFloat(text) || 0;
    setBankroll(val);
    await saveBankroll(trackerOwner, val);
  }

  async function submitForm() {
    const context = trackerContext();
    const o = parseFloat(f.odds); const s = parseFloat(f.stake);
    if (!f.selection.trim() || !o || !s) return;
    await saveBet(context.owner, {
      date_placed: new Date().toISOString(),
      selection: f.selection.trim(),
      odds: o, stake: s,
      bookmaker: f.bookmaker.trim() || undefined,
      source: "custom", status: "pending",
    });
    setF(createEmptyTrackerDraft());
    setShowForm(false);
    await refresh(context);
  }

  async function logFromPick(p: Pick, stake: number) {
    const context = trackerContext();
    await saveBet(context.owner, {
      date_placed: new Date().toISOString(),
      league: p.league, home: p.home, away: p.away,
      selection: displayPickTerms(p).selection,
      odds: p.fair_odds, stake,
      pick_prob: p.pick_prob,
      source: "bankerai", status: "pending",
    });
    await refresh(context);
  }

  async function settleBet(id: string, status: "win" | "loss") {
    const context = trackerContext();
    await updateBetStatus(context.owner, id, status);
    await refresh(context);
  }

  async function removeBet(id: string) {
    const context = trackerContext();
    await deleteBet(context.owner, id);
    await refresh(context);
  }

  if (loading) return (
    <View style={s.center}><ActivityIndicator color="#00b871" /></View>
  );

  return (
    <ScrollView contentContainerStyle={s.container}>
      <Text style={s.h1}>📊 Personal bet tracker</Text>
      <Text style={s.sub}>
        Log every bet, we compute your P&amp;L and Kelly-recommend stakes.
        All data stays on your phone.
      </Text>

      {/* Bankroll */}
      <View style={s.bankrollCard}>
        <Text style={s.label}>Your bankroll</Text>
        <TextInput
          value={bankrollInput}
          onChangeText={updateBankroll}
          keyboardType="numeric"
          placeholder="10000"
          placeholderTextColor="#666"
          style={s.bankrollInput}
        />
        <Text style={s.hint}>Sets Kelly-recommended stakes below.</Text>
      </View>

      {/* Big metrics */}
      <View style={s.metricRow}>
        <Metric label="Bets" value={String(stats.total_bets)}
                sub={`${stats.pending} pending`} />
        <Metric label="Win rate" value={`${(stats.win_rate * 100).toFixed(0)}%`}
                sub={`${stats.wins}W · ${stats.losses}L`}
                color={stats.win_rate >= 0.5 ? "#00b871" : "#c9d1d9"} />
      </View>
      <View style={s.metricRow}>
        <Metric label="Profit"
                value={`${stats.profit >= 0 ? "+" : ""}₦${Math.round(stats.profit).toLocaleString()}`}
                sub={`ROI ${(stats.roi * 100).toFixed(1)}%`}
                color={stats.profit >= 0 ? "#00b871" : "#f85149"} />
        <Metric label="Streak"
                value={stats.current_streak
                  ? `${stats.current_streak.length}${stats.current_streak.type}`
                  : "—"}
                sub="Current" />
      </View>

      {/* Add bet button */}
      <Pressable style={s.addBtn} onPress={() => setShowForm((v) => !v)}>
        <Text style={s.addBtnText}>{showForm ? "Close" : "➕ Log a bet"}</Text>
      </Pressable>

      {showForm && (
        <View style={s.formCard}>
          <TextInput placeholder="Selection e.g. Man City to win"
            placeholderTextColor="#666" value={f.selection}
            onChangeText={(v) => setF({ ...f, selection: v })} style={s.input} />
          <TextInput placeholder="Odds e.g. 1.50" keyboardType="numeric"
            placeholderTextColor="#666" value={f.odds}
            onChangeText={(v) => setF({ ...f, odds: v })} style={s.input} />
          <TextInput placeholder="Stake ₦" keyboardType="numeric"
            placeholderTextColor="#666" value={f.stake}
            onChangeText={(v) => setF({ ...f, stake: v })} style={s.input} />
          <TextInput placeholder="Bookmaker (optional)"
            placeholderTextColor="#666" value={f.bookmaker}
            onChangeText={(v) => setF({ ...f, bookmaker: v })} style={s.input} />
          <Pressable onPress={submitForm} style={s.saveBtn}>
            <Text style={s.saveBtnText}>Save bet</Text>
          </Pressable>
        </View>
      )}

      {/* Kelly recommendations */}
      <Text style={s.section}>🧮 Kelly stakes for upcoming picks</Text>
      {picksError && (
        <AccountableDataNotice message={picksError} onRetry={loadPicks} />
      )}
      {picks.slice(0, 5).map((p, i) => {
        const rec = kellyRecommendation(p.pick_prob, p.fair_odds, bankroll, "quarter");
        return (
          <View key={i} style={s.pickCard}>
            <View style={s.pickRow}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.pickHeader}>{p.flag} {p.league_name}</Text>
                <Text style={s.pickSelection} numberOfLines={1}>
                  {displayPickTerms(p).selection}
                </Text>
                <Text style={s.pickMatch} numberOfLines={1}>{p.home} vs {p.away}</Text>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={s.pickProb}>{Math.round(p.pick_prob * 100)}%</Text>
                <Text style={s.pickOdds}>@ {p.fair_odds}</Text>
              </View>
            </View>
            <Pressable style={s.logBtn} onPress={() => logFromPick(p, rec.suggested_stake)}>
              <Text style={s.logBtnText}>
                + Log ¼ Kelly ₦{rec.suggested_stake.toLocaleString()}
              </Text>
            </Pressable>
          </View>
        );
      })}

      {/* Bet log */}
      <Text style={s.section}>Your bets ({bets.length})</Text>
      {bets.length === 0 && (
        <View style={s.empty}>
          <Text style={s.emptyText}>No bets yet. Log one above.</Text>
        </View>
      )}
      {bets.slice().reverse().map((b) => (
        <View key={b.id} style={[s.betCard, {
          borderLeftColor: b.status === "win" ? "#00b871"
            : b.status === "loss" ? "#f85149"
            : "#f0c34a",
        }]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.betDate}>
              {new Date(b.date_placed).toLocaleDateString("en-NG")}
              {b.source === "bankerai" && "  🤖"}
            </Text>
            <Text style={s.betSelection} numberOfLines={1}>{b.selection}</Text>
            <Text style={s.betStake}>
              ₦{b.stake.toLocaleString()} @ {b.odds}
            </Text>
          </View>
          <View style={{ alignItems: "flex-end", gap: 4 }}>
            {b.status === "pending" ? (
              <View style={{ flexDirection: "row", gap: 4 }}>
                <Pressable style={s.winBtn} onPress={() => void settleBet(b.id, "win")}>
                  <Text style={s.winBtnText}>✓</Text>
                </Pressable>
                <Pressable style={s.lossBtn} onPress={() => void settleBet(b.id, "loss")}>
                  <Text style={s.lossBtnText}>✗</Text>
                </Pressable>
              </View>
            ) : (
              <Text style={[s.status, {
                color: b.status === "win" ? "#00b871"
                  : b.status === "loss" ? "#f85149"
                  : "#8b949e",
              }]}>{b.status.toUpperCase()}</Text>
            )}
            <Pressable onPress={() => void removeBet(b.id)}>
              <Text style={s.delText}>×</Text>
            </Pressable>
          </View>
        </View>
      ))}

      <Text style={s.disclaimer}>
        All data on your phone only · Not financial advice · 18+.
      </Text>
    </ScrollView>
  );
}

function Metric({ label, value, sub, color = "#fff" }:
  { label: string; value: string; sub?: string; color?: string }) {
  return (
    <View style={s.metric}>
      <Text style={s.metricLabel}>{label}</Text>
      <Text style={[s.metricValue, { color }]}>{value}</Text>
      {sub && <Text style={s.metricSub}>{sub}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  container: { padding: 16, paddingBottom: 40 },
  h1: { color: "#fff", fontSize: 22, fontWeight: "700" },
  sub: { color: "#8b949e", fontSize: 13, marginTop: 4, marginBottom: 14 },
  label: { color: "#8b949e", fontSize: 11, textTransform: "uppercase", letterSpacing: 1 },
  hint: { color: "#8b949e", fontSize: 11, marginTop: 4 },
  bankrollCard: {
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 10, padding: 14,
  },
  bankrollInput: {
    color: "#fff", fontSize: 30, fontWeight: "800", marginTop: 4,
    borderBottomColor: "#30363d", borderBottomWidth: 1,
  },
  metricRow: { flexDirection: "row", gap: 8, marginTop: 10 },
  metric: {
    flex: 1, backgroundColor: "#161b22", borderColor: "#30363d",
    borderWidth: 1, borderRadius: 10, padding: 10,
  },
  metricLabel: { color: "#8b949e", fontSize: 10, textTransform: "uppercase" },
  metricValue: { fontSize: 24, fontWeight: "800", marginTop: 2 },
  metricSub: { color: "#8b949e", fontSize: 11, marginTop: 2 },
  addBtn: {
    backgroundColor: "#008751", padding: 12, borderRadius: 10,
    alignItems: "center", marginTop: 12,
  },
  addBtnText: { color: "#fff", fontWeight: "700" },
  formCard: {
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 10, padding: 14, marginTop: 10, gap: 8,
  },
  input: {
    backgroundColor: "#0d1117", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 8, padding: 10, color: "#fff", fontSize: 14,
  },
  saveBtn: { backgroundColor: "#008751", padding: 10, borderRadius: 8, alignItems: "center" },
  saveBtnText: { color: "#fff", fontWeight: "700" },
  section: { color: "#fff", fontSize: 17, fontWeight: "700", marginTop: 20, marginBottom: 8 },
  pickCard: {
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 10, padding: 12, marginBottom: 8,
  },
  pickRow: { flexDirection: "row", gap: 8 },
  pickHeader: { color: "#8b949e", fontSize: 11 },
  pickSelection: { color: "#fff", fontWeight: "600", marginTop: 2 },
  pickMatch: { color: "#8b949e", fontSize: 11, marginTop: 2 },
  pickProb: { color: "#fff", fontWeight: "700" },
  pickOdds: { color: "#00b871", fontSize: 12 },
  logBtn: {
    backgroundColor: "rgba(0, 135, 81, 0.15)",
    borderColor: "rgba(0, 135, 81, 0.4)",
    borderWidth: 1, borderRadius: 6, padding: 8, marginTop: 8,
    alignSelf: "flex-start",
  },
  logBtnText: { color: "#00b871", fontSize: 12, fontWeight: "700" },
  empty: {
    padding: 20, alignItems: "center",
    backgroundColor: "#161b22", borderColor: "#30363d",
    borderWidth: 1, borderRadius: 10,
  },
  emptyText: { color: "#8b949e" },
  betCard: {
    flexDirection: "row", gap: 8,
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderLeftWidth: 4, borderRadius: 8, padding: 10, marginBottom: 6,
  },
  betDate: { color: "#8b949e", fontSize: 10 },
  betSelection: { color: "#fff", fontWeight: "600", marginTop: 2 },
  betStake: { color: "#8b949e", fontSize: 11, marginTop: 2 },
  status: { fontWeight: "700", fontSize: 11 },
  winBtn: {
    backgroundColor: "rgba(0, 135, 81, 0.15)",
    borderColor: "rgba(0, 135, 81, 0.4)",
    borderWidth: 1, borderRadius: 4, paddingHorizontal: 10, paddingVertical: 4,
  },
  winBtnText: { color: "#00b871", fontWeight: "700" },
  lossBtn: {
    backgroundColor: "rgba(248, 81, 73, 0.15)",
    borderColor: "rgba(248, 81, 73, 0.4)",
    borderWidth: 1, borderRadius: 4, paddingHorizontal: 10, paddingVertical: 4,
  },
  lossBtnText: { color: "#f85149", fontWeight: "700" },
  delText: { color: "#8b949e", fontSize: 18 },
  disclaimer: { color: "#666", fontSize: 10, textAlign: "center", marginTop: 20 },
});
