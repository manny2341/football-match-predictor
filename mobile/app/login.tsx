import { useEffect, useState } from "react";
import {
  ActivityIndicator, Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from "react-native";
import { useRouter } from "expo-router";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { useSession } from "@/lib/session";
import { startGoogleSignIn } from "@/lib/googleSignIn";

const SITE = "https://bankerai.ng";
const MIN_PASSWORD = 8;

type Tab = "link" | "password";
type Mode = "login" | "signup";

/**
 * Same two ways in as bankerai.ng/login: a "Magic link" tab (email, then the
 * 6-digit code) and an "Email & password" tab (log in or create an account).
 *
 * A reset link has to be opened in the browser that asked for it, which an
 * app can't be, so "Forgot password?" opens the website's reset screen.
 */
export default function Login() {
  const router = useRouter();
  const { session } = useSession();
  const [tab, setTab] = useState<Tab>("link");
  const [mode, setMode] = useState<Mode>("login");
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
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

  function clearMessages() { setError(null); setInfo(null); }

  // Opens Google in the phone's browser; the session comes back through
  // bankerai://auth-callback (app/auth-callback.tsx).
  async function google() {
    setBusy(true); clearMessages();
    try {
      await startGoogleSignIn();
    } catch {
      setError("Google sign-in didn't start. Try again, or use your email.");
    } finally { setBusy(false); }
  }

  function switchTab(next: Tab) {
    setTab(next); setStep("email"); setCode(""); setPassword(""); clearMessages();
  }

  function switchMode(next: Mode) {
    setMode(next); setPassword(""); clearMessages();
  }

  function validEmail(): string | null {
    const normalized = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setError("That email address doesn't look right — double-check the spelling.");
      return null;
    }
    return normalized;
  }

  async function requestCode() {
    const normalized = validEmail();
    if (!normalized) return;
    setBusy(true); clearMessages();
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

  async function submitPassword() {
    const normalized = validEmail();
    if (!normalized) return;
    if (!password) { setError("Enter your password."); return; }
    if (mode === "signup" && password.length < MIN_PASSWORD) {
      setError(`Use at least ${MIN_PASSWORD} characters for your password.`);
      return;
    }
    setBusy(true); clearMessages();
    try {
      if (mode === "login") {
        const { error: e } = await supabase.auth.signInWithPassword({ email: normalized, password });
        if (e) throw e;
        setInfo("Signed in.");
      } else {
        const { data, error: e } = await supabase.auth.signUp({
          email: normalized,
          password,
          // The confirm link opens in the phone's browser. Supabase confirms
          // the address before redirecting, so the website only has to say so.
          options: { emailRedirectTo: `${SITE}/auth/callback?flow=signup&next=/account` },
        });
        if (e) throw e;
        // An address that already has an account comes back with no
        // identities and no email is sent: say so rather than leave the
        // member waiting for one.
        if (data.user && (data.user.identities?.length ?? 0) === 0) {
          setMode("login");
          setPassword("");
          setError("There is already an account for this email. Log in with your password, or if you have only used the magic link, tap \"Forgot password?\" to set one.");
          return;
        }
        setPassword("");
        setMode("login");
        setInfo(`Almost done: we sent a confirmation link to ${normalized}. Open it, then come back here and log in. Can't find it? Check spam.`);
      }
      setEmail(normalized);
    } catch (e) {
      setError(friendlyPasswordError(e));
    } finally { setBusy(false); }
  }

  function openReset() {
    clearMessages();
    void Linking.openURL(`${SITE}/login?tab=password&mode=forgot`);
  }

  if (!supabaseConfigured) {
    return (
      <View style={s.container}>
        <Text style={s.body}>Sign-in isn&apos;t configured in this build.</Text>
      </View>
    );
  }

  const heading = tab === "link"
    ? (step === "email" ? "Log in or sign up" : "Enter your code")
    : (mode === "login" ? "Log in" : "Create your account");
  const intro = tab === "link"
    ? (step === "email" ? "Use the same email as on bankerai.ng. We'll email you a 6-digit code. No password." : info)
    : (mode === "login"
      ? "Log in with your email and password. Same account as bankerai.ng."
      : "Choose a password. We'll email you a link to confirm the address before your first log in.");

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={s.container} keyboardShouldPersistTaps="handled">
        <View style={s.tabs} accessibilityRole="tablist">
          {([["link", "Magic link"], ["password", "Email & password"]] as const).map(([value, label]) => {
            const selected = tab === value;
            return (
              <Pressable
                key={value}
                onPress={() => switchTab(value)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                style={[s.tab, selected && s.tabOn]}
              >
                <Text style={[s.tabText, selected && s.tabTextOn]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={s.h1}>{heading}</Text>
        <Text style={s.body}>{intro}</Text>

        {step === "email" && (
          <>
            <Pressable
              style={[s.google, busy && s.ctaBusy]}
              onPress={google}
              disabled={busy}
              accessibilityRole="button"
            >
              <Image source={require("../assets/google-g.png")} style={s.googleG} accessibilityIgnoresInvertColors />
              <Text style={s.googleText}>Continue with Google</Text>
            </Pressable>
            <Text style={s.or}>or use your email</Text>
          </>
        )}

        {tab === "link" && step === "email" && (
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
        )}

        {tab === "link" && step === "code" && (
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
              <Pressable onPress={() => { setStep("email"); setCode(""); clearMessages(); }} hitSlop={8}>
                <Text style={s.link}>Use a different email</Text>
              </Pressable>
            </View>
          </>
        )}

        {tab === "password" && (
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
              autoComplete={mode === "signup" ? "email" : "username"}
              keyboardType="email-address"
              textContentType={mode === "signup" ? "emailAddress" : "username"}
              returnKeyType="next"
              editable={!busy}
            />
            <View style={s.labelRow}>
              <Text style={s.label}>Password</Text>
              {mode === "login" && (
                <Pressable onPress={openReset} hitSlop={8} accessibilityRole="link">
                  <Text style={s.link}>Forgot password?</Text>
                </Pressable>
              )}
            </View>
            <View>
              <TextInput
                style={[s.input, s.passwordInput]}
                value={password}
                onChangeText={setPassword}
                placeholder={mode === "signup" ? `At least ${MIN_PASSWORD} characters` : "Your password"}
                placeholderTextColor="#6E7681"
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                textContentType={mode === "signup" ? "newPassword" : "password"}
                returnKeyType="go"
                onSubmitEditing={submitPassword}
                editable={!busy}
              />
              <Pressable
                onPress={() => setShowPassword((v) => !v)}
                style={s.showToggle}
                accessibilityRole="button"
                accessibilityLabel={showPassword ? "Hide password" : "Show password"}
              >
                <Text style={s.link}>{showPassword ? "Hide" : "Show"}</Text>
              </Pressable>
            </View>
            <Pressable style={[s.cta, busy && s.ctaBusy]} onPress={submitPassword} disabled={busy}>
              {busy
                ? <ActivityIndicator color="#08090C" />
                : <Text style={s.ctaText}>{mode === "login" ? "Log in" : "Create account"}</Text>}
            </Pressable>
            <View style={s.switchRow}>
              <Text style={s.body}>{mode === "login" ? "New to BankerAI?" : "Already have an account?"}</Text>
              <Pressable onPress={() => switchMode(mode === "login" ? "signup" : "login")} hitSlop={8}>
                <Text style={s.link}>{mode === "login" ? "Create an account" : "Log in"}</Text>
              </Pressable>
            </View>
          </>
        )}

        {tab === "password" && info && <Text style={s.info} accessibilityRole="alert">{info}</Text>}
        {error && <Text style={s.error} accessibilityRole="alert">{error}</Text>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/**
 * Password errors first. "Invalid login credentials" is also what an account
 * made with the magic link gets, because it has no password yet.
 */
function friendlyPasswordError(e: unknown): string {
  const lower = (e instanceof Error ? e.message : String(e ?? "")).toLowerCase();
  if (lower.includes("invalid login credentials")) {
    return "Wrong email or password. If you have always signed in with the magic link, you don't have a password yet: tap \"Forgot password?\" to set one, or use the Magic link tab.";
  }
  if (lower.includes("email not confirmed")) {
    return "This email isn't confirmed yet. Open the confirmation link we sent when you created the account, or sign in with the Magic link tab instead.";
  }
  if (lower.includes("pwned") || lower.includes("leaked") || lower.includes("breach")) {
    return "That password has appeared in a known data leak. Choose a different one.";
  }
  if (lower.includes("password") && (lower.includes("weak") || lower.includes("at least") || lower.includes("short"))) {
    return `That password is too weak. Use at least ${MIN_PASSWORD} characters, mixing letters and numbers.`;
  }
  return friendlyAuthError(e);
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
  google: {
    flexDirection: "row", gap: 10, backgroundColor: "#FFFFFF", borderColor: "#DADCE0", borderWidth: 1,
    borderRadius: 10, minHeight: 48, alignItems: "center", justifyContent: "center", marginTop: 4,
  },
  googleG: { width: 18, height: 18 },
  googleText: { color: "#1F1F1F", fontSize: 16, fontWeight: "700" },
  or: { color: "#A8B0BA", fontSize: 13, textAlign: "center", marginVertical: 4 },
  row: { flexDirection: "row", justifyContent: "space-between", marginTop: 8 },
  tabs: {
    flexDirection: "row", backgroundColor: "#0d1117", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 999, padding: 4, marginBottom: 8,
  },
  tab: { flex: 1, minHeight: 44, borderRadius: 999, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  tabOn: { backgroundColor: "#00A19B" },
  tabText: { color: "#A8B0BA", fontSize: 14, fontWeight: "700" },
  tabTextOn: { color: "#08090C" },
  labelRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" },
  passwordInput: { paddingRight: 72 },
  showToggle: { position: "absolute", right: 0, top: 0, bottom: 0, minWidth: 64, alignItems: "center", justifyContent: "center" },
  switchRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 6, marginTop: 4 },
  info: { color: "#58A6FF", fontSize: 14, lineHeight: 20, marginTop: 4 },
  link: { color: "#00A19B", fontSize: 14, fontWeight: "600", paddingVertical: 8 },
  error: { color: "#FF7B72", fontSize: 14, lineHeight: 20, marginTop: 4 },
});
