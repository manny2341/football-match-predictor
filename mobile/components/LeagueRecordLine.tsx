import { router } from "expo-router";
import { useEffect, useSyncExternalStore } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { RECORD_NOTE, createRecordStore, recordLine } from "../../shared/leagueRecord";

const store = createRecordStore(async () => (await api.leaderboard()).per_league);

function useLeagueRecords() {
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  useEffect(() => { void store.ensure(); }, []);
  return state;
}

/** Our record in a pick's league. Same words as the website's line. */
export function LeagueRecordLine({ league, name }: { league: string; name?: string }) {
  const { records } = useLeagueRecords();
  return records ? <Text style={s.line}>{recordLine(records.get(league), name || league)}</Text> : null;
}

/** What the lines mean, once per list, or that they did not load. */
export function LeagueRecordNote() {
  const { records, failed } = useLeagueRecords();
  if (!records && !failed) return null;
  return (
    <View style={s.note}>
      <Text style={s.line}>{failed ? "Our league records didn't load." : RECORD_NOTE}</Text>
      <Pressable style={s.link} accessibilityRole="button"
        onPress={() => (failed ? void store.retry() : router.push("/leaderboard"))}>
        <Text style={s.linkText}>{failed ? "Reload records" : "Compare every league"}</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  line: { color: "#8b949e", fontSize: 12, lineHeight: 17, marginTop: 2 },
  note: { marginTop: 8 },
  link: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  linkText: { color: "#00b871", fontSize: 13, fontWeight: "600" },
});
