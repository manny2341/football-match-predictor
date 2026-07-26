import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { allInjuries, type InjuryEntry } from "@/lib/playerProps";

const FILTERS = ["all", "out", "doubt"] as const;

export default function Injuries() {
  const teams = useMemo(() => allInjuries(), []);
  const [filter, setFilter] = useState<typeof FILTERS[number]>("all");
  const [teamFilter, setTeamFilter] = useState<string>("all");

  const teamNames = Object.keys(teams).sort();

  const rows: (InjuryEntry & { team: string })[] = Object.entries(teams).flatMap(
    ([team, list]) =>
      list
        .filter((p) => {
          if (filter === "out")   return p.severity >= 2;
          if (filter === "doubt") return p.severity === 1;
          return true;
        })
        .filter((p) => teamFilter === "all" || team === teamFilter)
        .map((p) => ({ team, ...p })),
  ).sort((a, b) => b.severity - a.severity || a.team.localeCompare(b.team));

  return (
    <ScrollView contentContainerStyle={s.container}>
      <Text style={s.h1}>🏥 EPL injuries &amp; suspensions</Text>
      <Text style={s.sub}>Live from the FPL API.</Text>

      <Text style={s.label}>Filter</Text>
      <View style={s.pillRow}>
        {FILTERS.map((f) => (
          <Pressable key={f} onPress={() => setFilter(f)}
            style={[s.pill, filter === f && s.pillActive]}>
            <Text style={filter === f ? s.pillTextActive : s.pillText}>{f}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={s.label}>Team</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.pillRow}>
        <Pressable onPress={() => setTeamFilter("all")}
          style={[s.pill, teamFilter === "all" && s.pillActive]}>
          <Text style={teamFilter === "all" ? s.pillTextActive : s.pillText}>All</Text>
        </Pressable>
        {teamNames.map((t) => (
          <Pressable key={t} onPress={() => setTeamFilter(t)}
            style={[s.pill, teamFilter === t && s.pillActive]}>
            <Text style={teamFilter === t ? s.pillTextActive : s.pillText}>{t}</Text>
          </Pressable>
        ))}
      </ScrollView>

      <View style={{ height: 12 }} />

      {rows.map((p, i) => (
        <View key={`${p.team}-${p.name}-${i}`} style={[
          s.card,
          { borderLeftColor: p.severity >= 2 ? "#f85149" : p.severity === 1 ? "#f0c34a" : "#8b949e" },
        ]}>
          <View style={s.rowInner}>
            <View style={{ width: 90 }}>
              <Text style={s.team}>{p.team}</Text>
              <Text style={s.pos}>{p.position}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.name}>{p.name}</Text>
              <Text style={s.news} numberOfLines={2}>{p.news}</Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text style={[s.status, {
                color: p.severity >= 2 ? "#f85149" : p.severity === 1 ? "#f0c34a" : "#8b949e"
              }]}>{p.status_label}</Text>
              {p.chance_of_playing !== null && (
                <Text style={s.chance}>{p.chance_of_playing}% likely</Text>
              )}
            </View>
          </View>
        </View>
      ))}

      {rows.length === 0 && (
        <Text style={s.empty}>No injuries match this filter.</Text>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  container: { padding: 16, paddingBottom: 40 },
  h1: { color: "#fff", fontSize: 22, fontWeight: "700" },
  sub: { color: "#8b949e", fontSize: 13, marginTop: 4, marginBottom: 12 },
  label: { color: "#8b949e", fontSize: 11, textTransform: "uppercase", letterSpacing: 1, marginTop: 12, marginBottom: 6 },
  pillRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingRight: 20 },
  pill: {
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999,
    backgroundColor: "#0d1117", borderColor: "#30363d", borderWidth: 1,
  },
  pillActive: { backgroundColor: "#008751", borderColor: "#008751" },
  pillText: { color: "#8b949e", fontSize: 12 },
  pillTextActive: { color: "#fff", fontSize: 12, fontWeight: "600" },
  card: {
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderLeftWidth: 4, borderRadius: 8, padding: 10, marginBottom: 6,
  },
  rowInner: { flexDirection: "row", gap: 8, alignItems: "center" },
  team: { color: "#8b949e", fontSize: 11 },
  pos: { color: "#8b949e", fontSize: 9, letterSpacing: 1, textTransform: "uppercase" },
  name: { color: "#fff", fontWeight: "600" },
  news: { color: "#8b949e", fontSize: 12, marginTop: 2 },
  status: { fontWeight: "700", fontSize: 12 },
  chance: { color: "#8b949e", fontSize: 10, marginTop: 2 },
  empty: { color: "#8b949e", textAlign: "center", padding: 20 },
});
