import { useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { api } from "@/lib/api";

const SIGNUP_FORMSPREE_URL = "https://formspree.io/f/xpqvanqa";

export default function Signup() {
  const [form, setForm] = useState({
    name: "", email: "", whatsapp: "",
    state: "", team: "", tier: "", invite: "",
  });
  const [result, setResult] = useState<{ code?: string; error?: string }>({});
  const [loading, setLoading] = useState(false);

  const upd = (k: keyof typeof form) => (v: string) =>
    setForm((f) => ({ ...f, [k]: v }));

  async function submit() {
    if (!form.name.trim() || !form.email.trim() || !form.whatsapp.trim()) {
      setResult({ error: "Name, email, and WhatsApp are required." });
      return;
    }
    setLoading(true); setResult({});
    const payload = {
      name: form.name.trim(),
      email: form.email.trim().toLowerCase(),
      whatsapp: form.whatsapp.trim(),
      state: form.state.trim(),
      favourite_team: form.team.trim(),
      tier_interest: form.tier,
      referral_source: "expo-app",
      invite_code: form.invite.trim() || null,
    };
    try {
      const res = await api.signup(payload);

      // Fire signup to Formspree so it lands in your inbox even when the
      // FastAPI backend isn't up. Silent on failure — tester already has code.
      fetch(SIGNUP_FORMSPREE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          _subject: `🚀 NEW SIGNUP (mobile) · ${payload.name || "(no name)"} · ${payload.tier_interest || "no tier"}`,
          ...payload,
          referral_code: res.referral_code,
          submitted_at: new Date().toISOString(),
          platform: Platform.OS,
        }),
      }).catch(() => {});

      setResult({ code: res.referral_code });
    } catch (e) {
      setResult({ error: e instanceof Error ? e.message : "Signup failed." });
    } finally { setLoading(false); }
  }

  if (result.code) return (
    <View style={s.center}>
      <Text style={s.checkmark}>✅</Text>
      <Text style={s.successHeader}>You're in!</Text>
      <Text style={s.body}>
        Share your invite code — every 3 friends unlocks a free week of Silver.
      </Text>
      <View style={s.codeBox}>
        <Text style={s.code}>{result.code}</Text>
      </View>
    </View>
  );

  return (
    <ScrollView contentContainerStyle={s.container}>
      <Text style={s.h1}>Join the launch waitlist</Text>
      <Text style={s.tag}>
        First 500 signups keep the Silver tier free for 3 months.
      </Text>

      <Field placeholder="Full name *"        value={form.name}     onChangeText={upd("name")} />
      <Field placeholder="Email *"            value={form.email}    onChangeText={upd("email")}    keyboardType="email-address" />
      <Field placeholder="WhatsApp number *"  value={form.whatsapp} onChangeText={upd("whatsapp")} keyboardType="phone-pad" />
      <Field placeholder="State (Lagos, …)"   value={form.state}    onChangeText={upd("state")} />
      <Field placeholder="Favourite team"     value={form.team}     onChangeText={upd("team")} />
      <Field placeholder="Invite code (optional)" value={form.invite} onChangeText={upd("invite")} />

      <Pressable style={s.cta} onPress={submit} disabled={loading}>
        <Text style={s.ctaText}>{loading ? "Sending…" : "Join the waitlist 💰"}</Text>
      </Pressable>

      {result.error && <Text style={s.error}>{result.error}</Text>}

      <Text style={s.disclaimer}>
        18+ only. For entertainment and educational purposes.
      </Text>
    </ScrollView>
  );
}

function Field(props: any) {
  return (
    <TextInput
      placeholderTextColor="#666"
      style={s.input}
      autoCapitalize="none"
      autoCorrect={false}
      {...props}
    />
  );
}

const s = StyleSheet.create({
  container: { padding: 20, gap: 12 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 30 },
  h1: { color: "#fff", fontSize: 22, fontWeight: "700" },
  tag: { color: "#8b949e", marginBottom: 12 },
  input: {
    backgroundColor: "#161b22",
    borderColor: "#30363d", borderWidth: 1, borderRadius: 8,
    padding: 12, color: "#fff", fontSize: 14,
  },
  cta: {
    backgroundColor: "#008751", padding: 14,
    borderRadius: 10, alignItems: "center", marginTop: 8,
  },
  ctaText: { color: "#fff", fontWeight: "700" },
  error: { color: "#f85149", textAlign: "center", marginTop: 8 },
  disclaimer: { color: "#666", fontSize: 11, textAlign: "center", marginTop: 20 },
  checkmark: { fontSize: 64 },
  successHeader: { color: "#fff", fontSize: 26, fontWeight: "800", marginTop: 12 },
  body: { color: "#8b949e", textAlign: "center", marginTop: 8, lineHeight: 20 },
  codeBox: {
    backgroundColor: "#161b22", borderColor: "#008751", borderWidth: 1,
    padding: 16, borderRadius: 10, marginTop: 20,
  },
  code: { color: "#00b871", fontSize: 28, fontFamily: "monospace", letterSpacing: 4 },
});
