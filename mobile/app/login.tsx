import { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { useSession } from "@/lib/session";

/** Same flow as bankerai.ng/login: email, then the 6-digit code from the email. */
export default function Login() {
  const router = useRouter();
  const { session } = useSession();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // Signed in (now, or already when the screen opened): go back to where the
  // member came from, or Home if this was the first screen.
  useEffect(() => {
    if (!session) return;
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, [session, router]);

  async function requestCode() {
    const normalized = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setError("That email address doesn't look right — double-check the spelling.");
      return;
    }
    setBusy(true); setError(null); setInfo(null);
    try {
      const { error: e } = await supabase.auth.signInWithOtp({
        email: normalized,
        options: { shouldCreateUser: true },
      });
      if (e) throw e;
      setEmail(normalized);
      setStep("code");
      setInfo(`We sent a 6-digit code to ${normalized}. Enter it below to sign in.`);
    } catch (e) {
      setError(friendlyAuthError(e));
    } finally { setBusy(false); }
  }

  async function verifyCode() {
    const token = code.trim();
    if (!/^\d{6}$/.test(token)) {
      setError("Enter the 6-digit code from your email.");
      return;
    }
    setBusy(true); setError(null);
    try {
      const { error: e } = await supabase.auth.verifyOtp({ email, token, type: "email" });
      if (e) throw e;
      setInfo("Signed in.");
    } catch (e) {
      setError(friendlyAuthError(e));
    } finally { setBusy(false); }
  }

  if (!supabaseConfigured) {
    return (
      <View style={s.container}>
        <Text style={s.body}>Sign-in isn&apos;t configured in this build.</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={s.container} keyboardShouldPersistTaps="handled">
        <Text style={s.h1}>{step === "email" ? "Log in or sign up" : "Enter your code"}</Text>
        <Text style={s.body}>
          {step === "email"
            ? "Use the same email as on bankerai.ng. We'll email you a 6-digit code. No password."
            : info}
        </Text>

        {step === "email" ? (
          <>
            <Text style={s.label}>Email</Text>
            <TextInput
              style={s.input}
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor="#6E7681"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              keyboardType="email-address"
              textContentType="emailAddress"
              returnKeyType="send"
              onSubmitEditing={requestCode}
              editable={!busy}
            />
            <Pressable style={[s.cta, busy && s.ctaBusy]} onPress={requestCode} disabled={busy}>
              {busy ? <ActivityIndicator color="#08090C" /> : <Text style={s.ctaText}>Send code</Text>}
            </Pressable>
          </>
        ) : (
          <>
            <Text style={s.label}>6-digit code</Text>
            <TextInput
              style={[s.input, s.codeInput]}
              value={code}
              // No maxLength: it truncates a paste before this runs, so
              // "123 456" from the email arrived as "123 45" and failed.
              onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))}
              placeholder="123456"
              placeholderTextColor="#6E7681"
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              returnKeyType="done"
              onSubmitEditing={verifyCode}
              editable={!busy}
              autoFocus
            />
            <Pressable style={[s.cta, busy && s.ctaBusy]} onPress={verifyCode} disabled={busy}>
              {busy ? <ActivityIndicator color="#08090C" /> : <Text style={s.ctaText}>Sign in</Text>}
            </Pressable>
            <View style={s.row}>
              <Pressable onPress={requestCode} disabled={busy} hitSlop={8}>
                <Text style={s.link}>Send a new code</Text>
              </Pressable>
              <Pressable onPress={() => { setStep("email"); setCode(""); setError(null); setInfo(null); }} hitSlop={8}>
                <Text style={s.link}>Use a different email</Text>
              </Pressable>
            </View>
          </>
        )}

        {error && <Text style={s.error} accessibilityRole="alert">{error}</Text>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** The website's wording for the same Supabase errors (web/app/login/page.tsx). */
function friendlyAuthError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e ?? "");
  const lower = raw.toLowerCase();
  if (lower.includes("rate limit") || lower.includes("email rate")) {
    return "Too many login emails to this address in the last hour. Wait a few minutes and try again.";
  }
  if (lower.includes("invalid") && lower.includes("email")) {
    return "That email address doesn't look right — double-check the spelling.";
  }
  if (lower.includes("network") || lower.includes("fetch") || lower === "load failed") {
    return "Connection dropped mid-request. Check your internet and try again in a few seconds.";
  }
  if ((lower.includes("otp") || lower.includes("token") || lower.includes("code")) && lower.includes("expired")) {
    return "That sign-in code has expired or is wrong. Check it, or request a fresh one.";
  }
  return raw || "Something went wrong. Try again.";
}

const s = StyleSheet.create({
  container: { padding: 20, gap: 12 },
  h1: { color: "#F5F7FA", fontSize: 24, fontWeight: "800" },
  body: { color: "#A8B0BA", fontSize: 15, lineHeight: 22 },
  label: { color: "#A8B0BA", fontSize: 13, fontWeight: "600", marginTop: 8 },
  input: {
    backgroundColor: "#0d1117", borderColor: "#30363d", borderWidth: 1, borderRadius: 10,
    color: "#F5F7FA", fontSize: 16, paddingHorizontal: 14, minHeight: 48,
  },
  codeInput: { fontSize: 22, letterSpacing: 6, fontVariant: ["tabular-nums"] },
  cta: { backgroundColor: "#00A19B", borderRadius: 10, minHeight: 48, alignItems: "center", justifyContent: "center", marginTop: 8 },
  ctaBusy: { opacity: 0.7 },
  ctaText: { color: "#08090C", fontSize: 16, fontWeight: "800" },
  row: { flexDirection: "row", justifyContent: "space-between", marginTop: 8 },
  link: { color: "#00A19B", fontSize: 14, fontWeight: "600", paddingVertical: 8 },
  error: { color: "#FF7B72", fontSize: 14, lineHeight: 20, marginTop: 4 },
});
