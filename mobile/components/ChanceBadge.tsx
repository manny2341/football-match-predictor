import { StyleSheet, Text, View } from "react-native";
import { chanceBand } from "@/lib/confidence";

/** A chance as a band-coloured badge: "84% HIGH". Used on pick cards (large)
 *  and accumulator legs (small) so a pick reads the same in both places. */
export function ChanceBadge({ probability, size = "large" }: { probability: number; size?: "large" | "small" }) {
  const band = chanceBand(probability);
  const pct = Math.round(probability * 100);
  const small = size === "small";
  return (
    <View
      accessible
      accessibilityLabel={`${pct}% estimated chance (${band.label})`}
      style={[small ? s.badgeSmall : s.badge, { backgroundColor: band.bg, borderColor: band.border }]}
    >
      <Text style={[small ? s.pctSmall : s.pct, { color: band.fg }]}>{pct}%</Text>
      <Text style={small ? s.bandSmall : s.band}>{band.label.toUpperCase()}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  badge: {
    minWidth: 72, alignItems: "center", borderWidth: 1, borderRadius: 8,
    paddingHorizontal: 8, paddingVertical: 6,
  },
  pct: { fontSize: 22, fontWeight: "800", lineHeight: 24, fontVariant: ["tabular-nums"] },
  band: { color: "#c9d1d9", fontSize: 10, fontWeight: "700", letterSpacing: 0.5, marginTop: 2 },
  badgeSmall: {
    minWidth: 56, alignItems: "center", borderWidth: 1, borderRadius: 6,
    paddingHorizontal: 6, paddingVertical: 3,
  },
  pctSmall: { fontSize: 15, fontWeight: "800", lineHeight: 17, fontVariant: ["tabular-nums"] },
  bandSmall: { color: "#c9d1d9", fontSize: 8, fontWeight: "700", letterSpacing: 0.4, marginTop: 1 },
});
