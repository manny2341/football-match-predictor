import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type Pick, type PublishedPickHistory } from "@/lib/api";
import { computeMetrics, filterByWindow } from "@/lib/trackRecord";
import { authoritativeErrorMessage } from "@/lib/authoritativeRequest";
import { AccountableDataNotice } from "@/components/AccountableDataNotice";
import { SettledPickList } from "@/components/SettledPickList";

export default function TrackRecord() {
  const [scored, setScored] = useState<Pick[]>([]);
  const [overall, setOverall] = useState<PublishedPickHistory["all_time"]>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // The whole record, fetched only when a reader goes past the latest 1,000.
  // Kept apart from `scored`, so the streaks above do not change under them.
  const [whole, setWhole] = useState<Pick[] | null>(null);
  const [older, setOlder] = useState<"idle" | "loading" | "failed">("idle");

  const loadRecord = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const history = await api.picksHistory({ n: 1000, gradedOnly: true });
      setScored(history.picks);
      setOverall(history.all_time);
    } catch (loadError) {
      setScored([]);
      setOverall(null);
      setError(authoritativeErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadOlder = useCallback(async () => {
    setOlder("loading");
    try {
      const history = await api.picksHistory({ n: 50_000, gradedOnly: true });
      setWhole(history.picks);
      if (history.all_time) setOverall(history.all_time);
      setOlder("idle");
    } catch {
      setOlder("failed");
    }
  }, []);

  useEffect(() => {
    void loadRecord();
  }, [loadRecord]);

  const recent = useMemo(() => computeMetrics(scored),                        [scored]);
  const last7  = useMemo(() => computeMetrics(filterByWindow(scored, 7)),     [scored]);
  const last30 = useMemo(() => computeMetrics(filterByWindow(scored, 30)),    [scored]);
  const overallRate = overall?.graded ? overall.hits / overall.graded : null;

  if (loading) return (
    <View style={s.center}><ActivityIndicator color="#00b871" /></View>
  );

  return (
    <ScrollView contentContainerStyle={s.container}>
      <Text style={s.h1}>🔍 Track record</Text>
      <Text style={s.sub}>
        Every pick, wins and losses. Refreshes as new matches finish.
      </Text>

      {error && <AccountableDataNotice message={error} onRetry={loadRecord} />}

      {/* Headline */}
      {!error && <View style={s.grid2}>
        <BigMetric label="Hit rate"
                   value={overallRate === null ? "—" : `${(overallRate * 100).toFixed(1)}%`}
                   sub={overall ? `${overall.hits}/${overall.graded} correct` : "Record unavailable"}
                   color="#f0c34a" />
        <BigMetric label="Settled"
                   value={overall ? overall.graded.toLocaleString() : "—"}
                   sub="won or lost"
                   color="#c9d1d9" />
        <BigMetric label="Streak"
                   value={recent.current_streak ? `${recent.current_streak.length}${recent.current_streak.type}` : "—"}
                   sub={recent.current_streak?.type === "W" ? "wins" : "losses"}
                   color={recent.current_streak?.type === "W" ? "#00b871" : "#f85149"} />
        <BigMetric label="Recent best run"
                   value={recent.best_win_streak ? `${recent.best_win_streak}W` : "—"}
                   sub="latest settled picks"
                   color="#c9d1d9" />
      </View>}

      {/* Rolling */}
      {!error && <>
        <Text style={s.h2}>Rolling hit rate</Text>
        <WindowRow label="7-day"   m={last7} />
        <WindowRow label="30-day"  m={last30} />
        <View style={s.note}>
          <Text style={s.noteTitle}>Why returns are not shown</Text>
          <Text style={s.noteText}>
            The historical record does not contain enough bookmaker prices to
            reconstruct ROI or profit honestly. Fair odds are model estimates,
            not prices that were available to customers.
          </Text>
        </View>
        <SettledPickList
          picks={whole ?? scored}
          totals={overall ? { won: overall.hits, lost: overall.graded - overall.hits } : null}
          hasOlder={whole === null && !!overall && scored.length < overall.graded}
          loadingOlder={older === "loading"}
          olderFailed={older === "failed"}
          onLoadOlder={() => void loadOlder()}
        />
      </>}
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
  note: {
    backgroundColor: "rgba(0, 135, 81, 0.12)",
    borderColor: "rgba(0, 135, 81, 0.4)",
    borderWidth: 1, borderRadius: 10, padding: 14, marginTop: 8,
  },
  noteTitle: { color: "#00b871", fontWeight: "700" },
  noteText: { color: "#c9d1d9", fontSize: 13, marginTop: 6, lineHeight: 18 },
  rowCard: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 8, padding: 12,
  },
  rowLabel: { color: "#c9d1d9", flex: 1, fontSize: 13 },
  rowValue: { color: "#fff", width: 60, textAlign: "right", fontWeight: "700" },
  rowSub: { color: "#8b949e", width: 60, textAlign: "right", fontSize: 12 },
});
