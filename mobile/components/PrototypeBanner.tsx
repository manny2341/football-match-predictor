import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { isPrototypeMode, isShowingSampleData } from "@/lib/api";

export function PrototypeBanner() {
  const [showing, setShowing] = useState<boolean | null>(null);

  // The ping alone was the trigger, so a reachable API that failed on one
  // endpoint served bundled samples with no banner at all. Re-check as calls
  // complete, so the banner tracks the data actually on screen.
  useEffect(() => {
    let alive = true;
    const check = () =>
      isPrototypeMode().then((offline) => {
        if (alive) setShowing(offline || isShowingSampleData());
      });
    check();
    const id = setInterval(check, 5000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  if (!showing) return null;

  return (
    <View style={styles.wrap}>
      <Text style={styles.text}>
        ⚠️ Live model temporarily offline — showing cached data. Full service back in a few minutes.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: "rgba(240, 195, 74, 0.15)",
    borderBottomColor: "rgba(240, 195, 74, 0.4)",
    borderBottomWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  text: { color: "#f0c34a", fontSize: 11, textAlign: "center" },
});
