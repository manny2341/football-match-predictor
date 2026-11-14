import { Link } from "expo-router";
import { ScrollView, StyleSheet, Text, View, Pressable } from "react-native";
import { useEffect, useState } from "react";

const LAUNCH = new Date("2026-08-15T12:30:00Z").getTime();

export default function Home() {
  const [days, setDays] = useState(Math.max(0, Math.floor((LAUNCH - Date.now()) / 86_400_000)));
  useEffect(() => {
    const id = setInterval(
      () => setDays(Math.max(0, Math.floor((LAUNCH - Date.now()) / 86_400_000))),
      3600 * 1000,
    );
    return () => clearInterval(id);
  }, []);

  return (
    <ScrollView contentContainerStyle={s.container}>
      <View style={s.pill}>
        <Text style={s.pillText}>🇳🇬 LAUNCHING IN NIGERIA · {days} DAYS TO KICKOFF</Text>
      </View>
      <Text style={s.h1}>See the game{"\n"}before it plays</Text>
      <Text style={s.tag}>
        AI football tips across 12 top leagues. Each pick backed by 4 plain-English reasons.
      </Text>

      <View style={s.statRow}>
        <Stat num="12"   label="Leagues" />
        <Stat num="60%" label="Backtest" />
        <Stat num="₦0"   label="To join" />
      </View>

      <Link href="/signup" asChild>
        <Pressable style={s.cta}>
          <Text style={s.ctaText}>🚀 Join the waitlist</Text>
        </Pressable>
      </Link>

      <Text style={s.section}>Try the prototype</Text>

      <NavCard title="🔥 My Picks" description="Personalized weekend picks — no two users see the same feed" href="/picks" />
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
