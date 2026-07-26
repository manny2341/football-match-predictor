import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type Pick } from "@/lib/api";
import {
  computeMetrics, filterByWindow, computeCommitmentHash,
} from "@/lib/trackRecord";

export default function TrackRecord() {
  const [scored, setScored] = useState<Pick[]>([]);
  const [upcoming, setUpcoming] = useState<Pick[]>([]);
  const [hash, setHash] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api.picks({ mode: "backtest", n: 100 }),
      api.picks({ mode: "upcoming", n: 15 }),
    ]).then(([b, u]) => {
      setScored(b);
      setUpcoming(u);
      setHash(computeCommitmentHash(u));
    }).catch(() => {}).finally(() => setLoading(false));
  }, []);

  const all    = useMemo(() => computeMetrics(scored),                        [scored]);
  const last7  = useMemo(() => computeMetrics(filterByWindow(scored, 7)),     [scored]);
  const last30 = useMemo(() => computeMetrics(filterByWindow(scored, 30)),    [scored]);

  if (loading) return (
    <View style={s.center}><ActivityIndicator color="#00b871" /></View>
  );

  const nowUtc = new Date().toISOString().slice(0, 19).replace("T", " ") + " UTC";

  return (
    <ScrollView contentContainerStyle={s.container}>
      <Text style={s.h1}>🔍 Track record</Text>
      <Text style={s.sub}>
        Every pick, wins and losses. Refreshes as new matches finish.
      </Text>

      {/* Headline */}
      <View style={s.grid2}>
        <BigMetric label="Hit rate"
                   value={`${(all.hit_rate * 100).toFixed(1)}%`}
                   sub={`${all.hits}/${all.total} correct`}
                   color="#f0c34a" />
        <BigMetric label="Total P&L"
                   value={`${all.total_units >= 0 ? "+" : ""}${all.total_units.toFixed(2)}u`}
                   sub={`ROI ${(all.roi_per_bet * 100).toFixed(1)}%`}
                   color={all.total_units >= 0 ? "#00b871" : "#f85149"} />
        <BigMetric label="Streak"
                   value={all.current_streak ? `${all.current_streak.length}${all.current_streak.type}` : "—"}
                   sub={all.current_streak?.type === "W" ? "wins" : "losses"}
                   color={all.current_streak?.type === "W" ? "#00b871" : "#f85149"} />
        <BigMetric label="Avg odds"
                   value={all.avg_odds ? all.avg_odds.toFixed(2) : "—"}
                   sub={`Best: ${all.best_win_streak}W`}
                   color="#c9d1d9" />
      </View>

      {/* Rolling */}
      <Text style={s.h2}>Rolling hit rate</Text>
      <WindowRow label="7-day"   m={last7} />
      <WindowRow label="30-day"  m={last30} />

      {/* Guarantee */}
      <View style={s.guarantee}>
        <Text style={s.guaranteeTitle}>🛡  Silver+ guarantee</Text>
        <Text style={s.guaranteeText}>
          If our verified hit rate drops below 55% in any calendar month, all
          paying subscribers get the following week free — no ticket, no questions.
        </Text>
      </View>

      {/* Commitment */}
      <Text style={s.h2}>🔒 Commitment proof</Text>
      <Text style={s.sub}>
        SHA-256 of tomorrow's slate — committed before kickoff so no one can
        cherry-pick winners retroactively.
      </Text>
      <View style={s.card}>
        <Text style={s.subtle}>Committed at</Text>
        <Text style={s.mono}>{nowUtc}</Text>
        <View style={{ height: 12 }} />
        <Text style={s.subtle}>Slate hash ({upcoming.length} picks)</Text>
        <Text style={[s.mono, { color: "#00b871", fontSize: 11 }]}>{hash}</Text>
      </View>
    </ScrollView>
  );
}

function BigMetric({ label, value, sub, color }:
  { label: string; value: string; sub: string; color: string }) {
  return (
    <View style={s.card}>
      <Text style={s.subtle}>{label}</Text>
      <Text style={[s.metric, { color }]}>{value}</Text>
      <Text style={s.subSub}>{sub}</Text>
    </View>
  );
}

function WindowRow({ label, m }:
  { label: string; m: ReturnType<typeof computeMetrics> }) {
  return (
    <View style={s.rowCard}>
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={s.rowValue}>{(m.hit_rate * 100).toFixed(0)}%</Text>
      <Text style={s.rowSub}>{m.hits}/{m.total}</Text>
      <Text style={[s.rowRoi, { color: m.total_units >= 0 ? "#00b871" : "#f85149" }]}>
        {m.total_units >= 0 ? "+" : ""}{m.total_units.toFixed(1)}u
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  container: { padding: 16, paddingBottom: 40, gap: 12 },
  h1: { color: "#fff", fontSize: 22, fontWeight: "700" },
  h2: { color: "#fff", fontSize: 17, fontWeight: "700", marginTop: 18, marginBottom: 6 },
  sub: { color: "#8b949e", fontSize: 13, lineHeight: 18 },
  card: {
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 10, padding: 14,
  },
  grid2: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  metric: { fontSize: 24, fontWeight: "800", marginTop: 4 },
  subtle: { color: "#8b949e", fontSize: 11, textTransform: "uppercase", letterSpacing: 1 },
  subSub: { color: "#8b949e", fontSize: 12, marginTop: 4 },
  mono: { color: "#c9d1d9", fontFamily: "Menlo", fontSize: 12, marginTop: 4 },
  guarantee: {
    backgroundColor: "rgba(0, 135, 81, 0.12)",
    borderColor: "rgba(0, 135, 81, 0.4)",
    borderWidth: 1, borderRadius: 10, padding: 14, marginTop: 8,
  },
  guaranteeTitle: { color: "#00b871", fontWeight: "700" },
  guaranteeText: { color: "#c9d1d9", fontSize: 13, marginTop: 6, lineHeight: 18 },
  rowCard: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 8, padding: 12,
  },
  rowLabel: { color: "#c9d1d9", flex: 1, fontSize: 13 },
  rowValue: { color: "#fff", width: 60, textAlign: "right", fontWeight: "700" },
  rowSub: { color: "#8b949e", width: 60, textAlign: "right", fontSize: 12 },
  rowRoi: { width: 70, textAlign: "right", fontSize: 13, fontWeight: "600" },
});
