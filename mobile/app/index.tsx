import { Link } from "expo-router";
import { ScrollView, StyleSheet, Text, View, Pressable } from "react-native";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

/**
 * Home screen.
 *
 * The copy here used to be the pre-launch version: a countdown to 15 Aug
 * 2026 frozen at "0 days to kickoff", a "Join the waitlist" button, "12
 * leagues", and a "60% Backtest" figure that did not come from settled
 * picks (CLAUDE.md rule 1). The only performance numbers now shown are the
 * live all-time record from /picks/history, the same figures the Track
 * record screen uses, and they are left out when the API cannot be reached
 * rather than replaced with a stand-in.
 */
type Record = { graded: number; hits: number };

export default function Home() {
  const [record, setRecord] = useState<Record | null>(null);

  useEffect(() => {
    let live = true;
    api.picksHistory({ n: 1, gradedOnly: true })
      .then((h) => {
        if (live && h.all_time && h.all_time.graded > 0) {
          setRecord({ graded: h.all_time.graded, hits: h.all_time.hits });
        }
      })
      .catch(() => { /* no record shown beats a made-up one */ });
    return () => { live = false; };
  }, []);

  return (
    <ScrollView contentContainerStyle={s.container}>
      <View style={s.pill}>
        <Text style={s.pillText}>🇳🇬 BUILT IN LAGOS · EVERY PICK ON THE RECORD</Text>
      </View>
      <Text style={s.h1}>See the game{"\n"}before it plays</Text>
      <Text style={s.tag}>
        AI football predictions with the chance of each one, published before kick-off and
        graded after. The losses stay on the record next to the wins.
      </Text>

      <View style={s.statRow}>
        {record && (
          <>
            <Stat num={record.graded.toLocaleString("en-NG")} label="Picks graded" />
            <Stat num={`${Math.round((record.hits / record.graded) * 100)}%`} label="Correct, all time" />
          </>
        )}
        <Stat num="₦0" label="To start" />
      </View>

      <Link href="/login" asChild>
        <Pressable style={s.cta}>
          <Text style={s.ctaText}>Start free</Text>
        </Pressable>
      </Link>

      <Text style={s.section}>Explore</Text>

      <NavCard title="🔥 My Picks" description="Today's picks, filtered to your leagues and risk level" href="/picks" />
      <NavCard title="🎫 Accumulator" description="Build 2-10 leg accas at your target odds — WhatsApp ready" href="/accumulator" />
      <NavCard title="📊 My Bets" description="Log your real bets, track ROI, Kelly-recommend stakes" href="/tracker" />
      <NavCard title="🏥 EPL Injuries" description="Live suspensions + injuries from the FPL API" href="/injuries" />
      <NavCard title="🎯 Match Predictor" description="Pick two teams, get full markets" href="/predict" />
      <NavCard title="🔍 Track record" description="Public wins, losses, hit rate, and settled streaks" href="/track-record" />
      <NavCard title="🏆 Leaderboard" description="Live hit rate per league" href="/leaderboard" />
      <NavCard title="⚙️ Preferences" description="Risk level, favourite teams & leagues" href="/settings" />

      <Text style={s.disclaimer}>
        For entertainment only. 18+. Gamble responsibly.
      </Text>
    </ScrollView>
  );
}

function Stat({ num, label }: { num: string; label: string }) {
  return (
    <View style={s.stat}>
      <Text style={s.statNum}>{num}</Text>
      <Text style={s.statLabel}>{label}</Text>
    </View>
  );
}

function NavCard({ title, description, href }: { title: string; description: string; href: any }) {
  return (
    <Link href={href} asChild>
      <Pressable style={s.card}>
        <Text style={s.cardTitle}>{title}</Text>
        <Text style={s.cardDesc}>{description}</Text>
      </Pressable>
    </Link>
  );
}

const s = StyleSheet.create({
  container: { padding: 20, gap: 12, paddingBottom: 40 },
  pill: {
    alignSelf: "flex-start",
    backgroundColor: "#008751" + "26",
    borderColor: "#008751",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 4,
  },
  pillText: { color: "#00b871", fontSize: 11, fontWeight: "700" },
  h1: { color: "#fff", fontSize: 40, fontWeight: "800", lineHeight: 44 },
  tag: { color: "#8b949e", fontSize: 15, lineHeight: 22, marginTop: 4 },
  statRow: { flexDirection: "row", marginTop: 20, gap: 24 },
  stat: {},
  statNum: { color: "#f0c34a", fontSize: 28, fontWeight: "800" },
  statLabel: { color: "#8b949e", fontSize: 12 },
  cta: {
    backgroundColor: "#008751",
    padding: 16,
    borderRadius: 10,
    alignItems: "center",
    marginTop: 20,
  },
  ctaText: { color: "#fff", fontSize: 16, fontWeight: "700" },
  section: { color: "#fff", fontSize: 20, fontWeight: "700", marginTop: 24 },
  card: {
    backgroundColor: "#161b22",
    borderColor: "#30363d",
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
  },
  cardTitle: { color: "#fff", fontSize: 16, fontWeight: "600" },
  cardDesc: { color: "#8b949e", fontSize: 13, marginTop: 4 },
  disclaimer: {
    color: "#666",
    fontSize: 11,
    marginTop: 24,
    textAlign: "center",
  },
});
