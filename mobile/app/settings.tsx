import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";
import { api, type League } from "@/lib/api";
import { signOut, signOutEverywhere, useSession } from "@/lib/session";
import {
  loadPreferences, savePreferences,
  RISK_BANDS, MARKET_LABELS, DEFAULT_PREFS,
  type UserPreferences, type RiskTolerance, type Market,
} from "@/lib/preferences";

export default function Settings() {
  const account = useSession();
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFS);
  const [leagues, setLeagues] = useState<League[]>([]);
  const [teamsByLeague, setTeamsByLeague] = useState<Record<string, string[]>>({});
  const [saved, setSaved] = useState(false);
  const [teamQuery, setTeamQuery] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    loadPreferences().then(setPrefs);
    api.leagues().then(setLeagues).catch(() => {});
  }, []);

  useEffect(() => {
    const codes = prefs.favourite_leagues.length > 0
      ? prefs.favourite_leagues
      : leagues.map((l) => l.code);
    (async () => {
      const map: Record<string, string[]> = { ...teamsByLeague };
      for (const c of codes) {
        if (map[c]) continue;
        try { map[c] = await api.teams(c); } catch { map[c] = []; }
      }
      setTeamsByLeague(map);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leagues, prefs.favourite_leagues.join(",")]);

  function update<K extends keyof UserPreferences>(k: K, v: UserPreferences[K]) {
    setPrefs((p) => ({ ...p, [k]: v }));
    setSaved(false);
  }
  function toggle<T extends string>(list: T[], val: T): T[] {
    return list.includes(val) ? list.filter((x) => x !== val) : [...list, val];
  }
  async function deleteAccount() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteAccount();
      // The server cannot erase what only this phone holds: preferences and
      // the signed-out tracker. Clear BankerAI's own keys, then the session.
      try {
        const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith("bankerai"));
        if (keys.length) await AsyncStorage.multiRemove(keys);
      } catch { /* the account is already gone; local leftovers are not a reason to fail */ }
      await signOut();
      setConfirmText("");
      Alert.alert("Account deleted", "Your BankerAI account has been deleted.");
      router.replace("/");
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : "Could not delete the account.");
    } finally {
      setDeleting(false);
    }
  }

  async function submit() {
    await savePreferences(prefs);
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  }

  const allTeams = Object.entries(teamsByLeague)
    .flatMap(([lg, ts]) => ts.map((t) => ({ league: lg, name: t })))
    .filter((t) => !teamQuery ||
      t.name.toLowerCase().includes(teamQuery.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <ScrollView contentContainerStyle={s.container}>
      {/* Account first: signing in is what turns on a member's own plan. */}
      <View style={s.accountCard}>
        {account.session ? (
          <>
            <Text style={s.accountLabel}>Signed in</Text>
            <Text style={s.accountEmail}>{account.email}</Text>
            {account.tier && <Text style={s.accountTier}>Plan: {account.tier[0].toUpperCase() + account.tier.slice(1)}</Text>}
            <Pressable style={s.accountBtnSecondary} onPress={() => { void signOut(); }}>
              <Text style={s.accountBtnSecondaryText}>Sign out</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={s.linkBtn}
              onPress={() => Alert.alert(
                "Sign out of all devices?",
                "This signs you out on every phone and browser, including this one. Other devices lose access within the hour. Use it if you lost a phone or shared your password.",
                [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Sign out everywhere",
                    style: "destructive",
                    onPress: () => {
                      signOutEverywhere().catch(() =>
                        Alert.alert("Not signed out", "Could not sign out other devices. Check your connection and try again."));
                    },
                  },
                ],
              )}
            >
              <Text style={s.linkBtnText}>Sign out of all devices</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Text style={s.accountLabel}>Not signed in</Text>
            <Text style={s.accountBody}>Sign in with your bankerai.ng email to use your plan in the app.</Text>
            <Pressable style={s.accountBtn} onPress={() => router.push("/login")}>
              <Text style={s.accountBtnText}>Sign in</Text>
            </Pressable>
          </>
        )}
      </View>
      <Text style={s.title}>⚙️ Your preferences</Text>
      <Text style={s.subtitle}>
        Personalises which published picks appear first without changing the model prediction.
      </Text>

      {/* Risk */}
      <View style={s.card}>
        <Text style={s.h2}>Risk tolerance</Text>
        <Text style={s.subtle}>Controls how much variance we surface.</Text>
        {(Object.keys(RISK_BANDS) as RiskTolerance[]).map((r) => {
          const info = RISK_BANDS[r];
          const on = prefs.risk_tolerance === r;
          return (
            <Pressable key={r} onPress={() => update("risk_tolerance", r)}
              style={[s.option, on && s.optionActive]}>
              <Text style={[s.optionTitle, on && s.optionTitleActive]}>{info.label}</Text>
              <Text style={s.optionDesc}>{info.desc}</Text>
              <Text style={s.optionRange}>
                {Math.round(info.min * 100)}%–{Math.round(info.max * 100)}% estimated chance
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Leagues */}
      <View style={s.card}>
        <Text style={s.h2}>Favourite leagues</Text>
        <Text style={s.subtle}>Empty = every league BankerAI covers.</Text>
        <View style={s.pillRow}>
          {leagues.map((l) => {
            const on = prefs.favourite_leagues.includes(l.code);
            return (
              <Pressable key={l.code}
                onPress={() => update("favourite_leagues",
                                     toggle(prefs.favourite_leagues, l.code))}
                style={[s.pill, on && s.pillActive]}>
                <Text style={on ? s.pillTextActive : s.pillText}>
                  {l.flag} {l.name}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Teams */}
      <View style={s.card}>
        <Text style={s.h2}>Favourite teams</Text>
        <Text style={s.subtle}>We'll boost picks that feature them.</Text>
        <TextInput
          value={teamQuery} onChangeText={setTeamQuery}
          placeholder="Search Man City, Barcelona, …"
          placeholderTextColor="#666"
          style={s.input}
        />
        <View style={s.pillRow}>
          {prefs.favourite_teams.map((t) => (
            <Pressable key={t}
              onPress={() => update("favourite_teams",
                                   prefs.favourite_teams.filter((x) => x !== t))}
              style={[s.pill, s.pillActive]}>
              <Text style={s.pillTextActive}>{t} ×</Text>
            </Pressable>
          ))}
        </View>
        {teamQuery.length > 0 && (
          <View style={[s.pillRow, { marginTop: 12 }]}>
            {allTeams
              .filter((t) => !prefs.favourite_teams.includes(t.name))
              .slice(0, 30)
              .map((t) => (
                <Pressable key={`${t.league}-${t.name}`}
                  onPress={() => {
                    update("favourite_teams", [...prefs.favourite_teams, t.name]);
                    setTeamQuery("");
                  }}
                  style={s.pill}>
                  <Text style={s.pillText}>+ {t.name}</Text>
                </Pressable>
              ))}
          </View>
        )}
      </View>

      {/* Markets */}
      <View style={s.card}>
        <Text style={s.h2}>Preferred markets</Text>
        <View style={s.pillRow}>
          {(Object.keys(MARKET_LABELS) as Market[]).map((m) => {
            const on = prefs.preferred_markets.includes(m);
            return (
              <Pressable key={m}
                onPress={() => update("preferred_markets",
                                     toggle(prefs.preferred_markets, m))}
                style={[s.pill, on && s.pillActive]}>
                <Text style={on ? s.pillTextActive : s.pillText}>
                  {MARKET_LABELS[m]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <Pressable style={s.cta} onPress={submit}>
        <Text style={s.ctaText}>Save preferences</Text>
      </Pressable>
      {saved && <Text style={s.savedText}>✓ Saved — go to Top Picks to see your feed</Text>}

      <Pressable style={s.secondary} onPress={() => router.push("/picks")}>
        <Text style={s.secondaryText}>See personalized picks →</Text>
      </Pressable>
      {account.session && (
        <View style={s.dangerCard}>
          <Text style={s.dangerTitle}>Delete my account</Text>
          <Text style={s.dangerBody}>
            This removes your account, saved picks, saved slips, tracker and preferences, and
            strips your email from everything else we hold. Payment receipts may be kept for up
            to seven years under our accounting schedule, no longer linked to you. Any
            subscription is cancelled first. This cannot be undone.
          </Text>
          <Text style={s.dangerLabel}>Type DELETE to confirm</Text>
          <TextInput
            value={confirmText}
            onChangeText={setConfirmText}
            placeholder="DELETE"
            placeholderTextColor="#666"
            autoCapitalize="characters"
            autoCorrect={false}
            accessibilityLabel="Type DELETE to confirm account deletion"
            style={s.input}
          />
          {deleteError && <Text style={s.dangerError}>{deleteError}</Text>}
          <Pressable
            accessibilityRole="button"
            disabled={confirmText !== "DELETE" || deleting}
            onPress={() => { void deleteAccount(); }}
            style={[s.dangerBtn, (confirmText !== "DELETE" || deleting) && s.dangerBtnDisabled]}
          >
            <Text style={s.dangerBtnText}>{deleting ? "Deleting…" : "Delete my account"}</Text>
          </Pressable>
        </View>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  accountCard: {
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 10, padding: 14, gap: 6, marginBottom: 8,
  },
  accountLabel: { color: "#8b949e", fontSize: 12, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.8 },
  accountEmail: { color: "#F5F7FA", fontSize: 16, fontWeight: "700" },
  accountTier: { color: "#A8B0BA", fontSize: 14 },
  accountBody: { color: "#A8B0BA", fontSize: 14, lineHeight: 20 },
  accountBtn: { backgroundColor: "#00A19B", borderRadius: 10, minHeight: 44, alignItems: "center", justifyContent: "center", marginTop: 6 },
  accountBtnText: { color: "#08090C", fontSize: 15, fontWeight: "800" },
  accountBtnSecondary: { borderColor: "#30363d", borderWidth: 1, borderRadius: 10, minHeight: 44, alignItems: "center", justifyContent: "center", marginTop: 6 },
  linkBtn: { minHeight: 44, alignItems: "center", justifyContent: "center", marginTop: 2 },
  linkBtnText: { color: "#8b949e", fontSize: 14, textDecorationLine: "underline" },
  dangerCard: { marginTop: 24, padding: 16, borderRadius: 12, borderWidth: 1, borderColor: "rgba(248,81,73,0.45)", backgroundColor: "rgba(248,81,73,0.06)" },
  dangerTitle: { color: "#F5F7FA", fontSize: 17, fontWeight: "700" },
  dangerBody: { color: "#c9d1d9", fontSize: 13, lineHeight: 19, marginTop: 6 },
  dangerLabel: { color: "#8b949e", fontSize: 12, marginTop: 12, marginBottom: 6 },
  dangerError: { color: "#f85149", fontSize: 13, marginTop: 8 },
  dangerBtn: { backgroundColor: "#da3633", borderRadius: 10, minHeight: 44, alignItems: "center", justifyContent: "center", marginTop: 12 },
  dangerBtnDisabled: { opacity: 0.4 },
  dangerBtnText: { color: "#fff", fontSize: 15, fontWeight: "700" },
  accountBtnSecondaryText: { color: "#F5F7FA", fontSize: 15, fontWeight: "700" },
  container: { padding: 16, paddingBottom: 40 },
  title: { color: "#fff", fontSize: 22, fontWeight: "700" },
  subtitle: { color: "#8b949e", marginTop: 4, marginBottom: 20 },
  card: {
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 10, padding: 14, marginBottom: 14,
  },
  h2: { color: "#fff", fontSize: 16, fontWeight: "700" },
  subtle: { color: "#8b949e", fontSize: 12, marginTop: 4, marginBottom: 12 },
  option: {
    borderColor: "#30363d", borderWidth: 1, borderRadius: 8,
    padding: 12, marginBottom: 8,
  },
  optionActive: { borderColor: "#008751", backgroundColor: "rgba(0, 135, 81, 0.15)" },
  optionTitle: { color: "#c9d1d9", fontWeight: "700" },
  optionTitleActive: { color: "#00b871" },
  optionDesc: { color: "#c9d1d9", fontSize: 13, marginTop: 4 },
  optionRange: { color: "#8b949e", fontSize: 11, marginTop: 4 },
  pillRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: {
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999,
    backgroundColor: "#0d1117", borderColor: "#30363d", borderWidth: 1,
  },
  pillActive: { backgroundColor: "#008751", borderColor: "#008751" },
  pillText: { color: "#8b949e", fontSize: 13 },
  pillTextActive: { color: "#fff", fontSize: 13, fontWeight: "600" },
  input: {
    backgroundColor: "#0d1117", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 8, padding: 12, color: "#fff", fontSize: 14, marginBottom: 4,
  },
  cta: {
    backgroundColor: "#008751", padding: 14, borderRadius: 10,
    alignItems: "center", marginTop: 8,
  },
  ctaText: { color: "#fff", fontWeight: "700" },
  savedText: { color: "#00b871", textAlign: "center", marginTop: 10 },
  secondary: { padding: 14, alignItems: "center", marginTop: 4 },
  secondaryText: { color: "#8b949e" },
});
