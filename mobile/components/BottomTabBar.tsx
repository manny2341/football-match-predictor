import { Pressable, StyleSheet, Text, View, Platform } from "react-native";
import { useRouter, usePathname } from "expo-router";

const BRAND = "#2FCC7F";
const INK_TERTIARY = "#676C74";
const SURFACE_RAISED = "#14161B";
const OUTLINE_SUBTLE = "#232830";

const TABS: { href: string; label: string; icon: string }[] = [
  { href: "/",         label: "Home",    icon: "🏠" },
  { href: "/picks",    label: "Picks",   icon: "🔥" },
  { href: "/predict",  label: "Predict", icon: "🎯" },
  { href: "/tracker",  label: "Bets",    icon: "📊" },
  { href: "/settings", label: "More",    icon: "☰"  },
];

export function BottomTabBar() {
  const router = useRouter();
  const path = usePathname();

  return (
    <View style={styles.bar} pointerEvents="box-none">
      <View style={styles.inner}>
        {TABS.map((t) => {
          const active = t.href === "/" ? path === "/" : path.startsWith(t.href);
          return (
            <Pressable
              key={t.href}
              onPress={() => router.push(t.href as any)}
              style={styles.tab}
              hitSlop={8}
            >
              <View style={styles.iconWrap}>
                {active && <View style={styles.dot} />}
                <Text style={[styles.icon, active && styles.iconActive]}>{t.icon}</Text>
              </View>
              <Text style={[styles.label, active && styles.labelActive]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: SURFACE_RAISED + "F0",
    borderTopWidth: 1,
    borderTopColor: OUTLINE_SUBTLE,
    paddingBottom: Platform.OS === "ios" ? 20 : 8,
    paddingTop: 6,
  },
  inner: { flexDirection: "row" },
  tab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
    gap: 2,
  },
  iconWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    position: "absolute",
    top: -6,
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: BRAND,
  },
  icon: { fontSize: 20, color: INK_TERTIARY, opacity: 0.7 },
  iconActive: { opacity: 1 },
  label: { fontSize: 10, color: INK_TERTIARY, fontWeight: "500", letterSpacing: 0.2 },
  labelActive: { color: BRAND, fontWeight: "700" },
});
