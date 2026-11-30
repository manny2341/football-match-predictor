import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import { completeGoogleSignIn } from "@/lib/googleSignIn";

/**
 * Where Continue with Google returns: bankerai://auth-callback#access_token=…
 * Expo Router opens this screen for the link; it signs in from the link and
 * goes Home. See lib/googleSignIn.ts.
 */
export default function AuthCallback() {
  const router = useRouter();
  const url = Linking.useURL();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    completeGoogleSignIn(url)
      .then(() => { if (!cancelled) router.replace("/"); })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Google sign-in didn't finish.");
      });
    return () => { cancelled = true; };
  }, [url, router]);

  return (
    <View style={s.wrap}>
      {error ? (
        <>
          <Text style={s.title}>Couldn&apos;t sign you in</Text>
          <Text style={s.body}>{error}</Text>
          <Pressable style={s.cta} onPress={() => router.replace("/login")}>
            <Text style={s.ctaText}>Back to sign in</Text>
          </Pressable>
        </>
      ) : (
        <>
          <ActivityIndicator color="#00A19B" />
          <Text style={s.body}>Signing you in…</Text>
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12, backgroundColor: "#08090C" },
  title: { color: "#F5F7FA", fontSize: 20, fontWeight: "800" },
  body: { color: "#A8B0BA", fontSize: 15, textAlign: "center" },
  cta: { backgroundColor: "#00A19B", borderRadius: 10, minHeight: 48, paddingHorizontal: 20, alignItems: "center", justifyContent: "center" },
  ctaText: { color: "#08090C", fontSize: 16, fontWeight: "800" },
});
