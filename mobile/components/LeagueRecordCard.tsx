import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { describeRecord, type LeagueRecord } from "../../shared/leagueRecord";

/** How our published picks have done in this competition. Mount with a key per
 *  league. Same words as web/components/predict/LeagueRecordCard.tsx. */
export function LeagueRecordCard({ league }: { league: string }) {
  const [record, setRecord] = useState<LeagueRecord | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    api.leagueRecord(league)
      .then((next) => { if (!cancelled) setRecord(next); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [league, attempt]);

  const text = record ? describeRecord(record) : null;
  return (
    <View style={s.card}>
      <Text style={s.title}>Our record in this competition</Text>
      {failed ? <Text style={s.detail}>Our record didn&apos;t load.</Text>
        : !text ? <ActivityIndicator color="#00b871" accessibilityLabel="Loading our record" />
        : (
          <>
            <Text style={s.headline}>{text.headline}</Text>
            {!!text.detail && <Text style={s.detail}>{text.detail}</Text>}
          </>
        )}
      {(failed || text) && (
        <Pressable style={s.link} accessibilityRole="button"
          onPress={() => (failed ? setAttempt((n) => n + 1) : router.push("/leaderboard"))}>
          <Text style={s.linkText}>{failed ? "Reload the record" : "Compare every league"}</Text>
        </Pressable>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 10, padding: 14, gap: 8, marginTop: 16,
  },
  title: { color: "#8b949e", fontSize: 12 },
  headline: { color: "#fff", fontSize: 15, fontWeight: "600", lineHeight: 21 },
  detail: { color: "#8b949e", fontSize: 12, lineHeight: 17 },
  link: { minHeight: 44, justifyContent: "center" },
  linkText: { color: "#00b871", fontSize: 13, fontWeight: "600" },
});
