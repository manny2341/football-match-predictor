import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { View } from "react-native";
import { PrototypeBanner } from "@/components/PrototypeBanner";
import { BottomTabBar } from "@/components/BottomTabBar";

export default function RootLayout() {
  return (
    <View style={{ flex: 1, backgroundColor: "#08090C" }}>
      <StatusBar style="light" />
      <PrototypeBanner />
      <View style={{ flex: 1, paddingBottom: 74 }}>
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: "#08090C" },
            headerTintColor: "#F5F7FA",
            headerTitleStyle: { fontWeight: "700" },
            contentStyle: { backgroundColor: "#08090C" },
            headerShadowVisible: false,
          }}
        >
          <Stack.Screen name="index" options={{ title: "BankerAI" }} />
          <Stack.Screen name="picks" options={{ title: "Top Picks" }} />
          <Stack.Screen name="predict" options={{ title: "Predict a match" }} />
          <Stack.Screen name="leaderboard" options={{ title: "Leaderboard" }} />
          <Stack.Screen name="signup" options={{ title: "Join waitlist" }} />
          <Stack.Screen name="settings" options={{ title: "Preferences" }} />
          <Stack.Screen name="login"    options={{ title: "Sign in" }} />
          <Stack.Screen name="track-record" options={{ title: "Track record" }} />
          <Stack.Screen name="accumulator"  options={{ title: "Accumulator" }} />
          <Stack.Screen name="injuries"     options={{ title: "Injuries" }} />
          <Stack.Screen name="tracker"      options={{ title: "My Bets" }} />
        </Stack>
      </View>
      <BottomTabBar />
    </View>
  );
}
