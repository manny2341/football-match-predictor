/**
 * Supabase auth for the app: the same project and the same 6-digit email code
 * as bankerai.ng, so one account works in both.
 *
 * The API grants a tier only for a verified Supabase token (api/main.py
 * caller_identity), so without this every request was anonymous: paid members
 * saw the free slate and no market list. The key is the publishable one the
 * website already ships; it is safe in a client.
 */
import "react-native-url-polyfill/auto";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { createClient, type Session } from "@supabase/supabase-js";
import { AppState, Platform } from "react-native";

const extra = (Constants.expoConfig?.extra || {}) as { supabaseUrl?: string; supabaseAnonKey?: string };
const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || extra.supabaseUrl || "";
const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || extra.supabaseAnonKey || "";

export const supabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

export const supabase = createClient(SUPABASE_URL || "https://invalid.supabase.co", SUPABASE_KEY || "missing", {
  auth: {
    // The web export runs where window storage exists; native needs AsyncStorage.
    storage: Platform.OS === "web" ? undefined : AsyncStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

// Refresh the token only while the app is in the foreground, as Supabase
// recommends for React Native; a background timer is killed by the OS anyway.
if (Platform.OS !== "web") {
  AppState.addEventListener("change", (state) => {
    if (state === "active") supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

/** Authorization header for API calls, or {} when signed out. */
export async function authHeader(): Promise<Record<string, string>> {
  if (!supabaseConfigured) return {};
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export type { Session };
