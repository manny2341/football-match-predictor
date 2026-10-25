import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";

export default function Leaderboard() {
  const [data, setData] = useState<any>(null);

  useEffect(() => { api.leaderboard().then(setData).catch(() => setData({ total: 0 })); }, []);

  if (!data) return (
    <View style={s.center}><ActivityIndicator color="#00b871" /></View>
  );

  if (data.total === 0) return (
    <View style={s.center}><Text style={s.empty}>No scored picks yet — check back once the weekend fixtures settle.</Text></View>
  );

  return (
    <ScrollView contentContainerStyle={s.container}>
      <View style={s.stats}>
        <StatCell label="Total"    value={data.total} />
        <StatCell label="Correct"  value={data.correct} color="#00b871" />
        <StatCell label="Hit rate" value={`${Math.round(data.rate * 100)}%`} color="#f0c34a" />
      </View>

      <Text style={s.section}>Per-league hit rate</Text>
      {data.per_league.map((l: any) => (
        <View key={l.league} style={s.row}>
          <Text style={s.rowLeague}>{l.flag} {l.name}</Text>
          <Text style={s.rowRate}>{(l.rate * 100).toFixed(1)}%</Text>
          <Text style={s.rowN}>{l.correct}/{l.n}</Text>
        </View>
      ))}

      <Text style={s.section}>By estimated chance</Text>
      <View style={{ gap: 6 }}>
        {data.per_bucket.map((b: any) => (
          <View key={b.label} style={s.row}>
            <Text style={s.rowLeague}>{b.label}</Text>
            <Text style={s.rowRate}>{Math.round(b.rate * 100)}%</Text>
            <Text style={s.rowN}>{b.correct}/{b.n}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function StatCell({ label, value, color = "#fff" }: { label: string; value: any; color?: string }) {
  return (
    <View style={s.stat}>
      <Text style={s.statLabel}>{label}</Text>
      <Text style={[s.statValue, { color }]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 20 },
  empty: { color: "#8b949e", textAlign: "center" },
  container: { padding: 16, paddingBottom: 40 },
  stats: { flexDirection: "row", gap: 10 },
  stat: {
    flex: 1, backgroundColor: "#161b22", borderColor: "#30363d",
    borderWidth: 1, borderRadius: 10, padding: 14, alignItems: "center",
  },
  statLabel: { color: "#8b949e", fontSize: 12 },
  statValue: { fontSize: 22, fontWeight: "800", marginTop: 4 },
  section: { color: "#fff", fontSize: 16, fontWeight: "700", marginTop: 20, marginBottom: 8 },
  row: {
    flexDirection: "row",
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 8, padding: 12, alignItems: "center",
  },
  rowLeague: { color: "#c9d1d9", flex: 1 },
  rowRate: { color: "#fff", fontWeight: "700", width: 60, textAlign: "right" },
  rowN: { color: "#8b949e", fontSize: 12, width: 50, textAlign: "right" },
});
