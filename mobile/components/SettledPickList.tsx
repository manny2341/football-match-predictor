import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import type { Pick } from "@/lib/api";
import { displayPickTerms } from "@/lib/marketTerms";
import { splitByResult } from "@/lib/trackRecord";

const PAGE = 20;
const count = (n: number) => n.toLocaleString("en-GB");

/** Every settled pick under Won and Lost tabs, as on the website. Both totals
 *  are for the whole record and stay in view, so opening on the wins never
 *  hides how many losses there are. */
export function SettledPickList({ picks, totals, hasOlder, loadingOlder, olderFailed, onLoadOlder }: {
  /** Settled picks, newest first. */
  picks: Pick[];
  /** Whole-record counts, or null when the server could not say. */
  totals: { won: number; lost: number } | null;
  /** The record goes back further than `picks`. */
  hasOlder: boolean;
  loadingOlder: boolean;
  olderFailed: boolean;
  onLoadOlder: () => void;
}) {
  const [tab, setTab] = useState<"won" | "lost">("won");
  const [shown, setShown] = useState({ won: PAGE, lost: PAGE });
  const byResult = useMemo(() => splitByResult(picks), [picks]);
  const rows = byResult[tab];
  const visible = rows.slice(0, shown[tab]);
  const more = rows.length > visible.length;

  return (
    <View style={s.wrap}>
      <Text style={s.h2} accessibilityRole="header">Every settled pick</Text>
      <View style={s.tabs} accessibilityRole="tablist">
        {(["won", "lost"] as const).map((value) => {
          const selected = tab === value;
          return (
            <Pressable key={value} onPress={() => setTab(value)} accessibilityRole="tab"
              accessibilityState={{ selected }} style={[s.tab, selected && s.tabOn]}>
              <Text style={[s.tabText, selected && s.tabTextOn]}>
                {value === "won" ? "Won" : "Lost"}{totals ? ` (${count(totals[value])})` : ""}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {visible.map((p, i) => <Row key={`${p.selection_id ?? p.fixture_id}-${p.pick_label}-${i}`} pick={p} />)}
      {visible.length === 0 && !hasOlder && (
        <Text style={s.empty}>No {tab} picks yet. They appear here once matches finish.</Text>
      )}

      {olderFailed && !more && (
        <Text style={s.empty} accessibilityRole="alert">The older picks didn&apos;t load. Check your connection and try again.</Text>
      )}
      {(more || hasOlder) && (
        <Pressable style={s.button} accessibilityRole="button" disabled={!more && loadingOlder}
          accessibilityState={{ busy: !more && loadingOlder }}
          onPress={() => {
            // A retry after a failed load has already asked for its next page.
            if (more || !olderFailed) setShown((n) => ({ ...n, [tab]: n[tab] + PAGE }));
            if (!more) onLoadOlder();
          }}>
          {!more && loadingOlder
            ? <ActivityIndicator color="#00b871" />
            : <Text style={s.buttonText}>{more ? `Show ${Math.min(PAGE, rows.length - visible.length)} more` : "Load older picks"}</Text>}
        </Pressable>
      )}
    </View>
  );
}

function Row({ pick: p }: { pick: Pick }) {
  const { selection, market } = displayPickTerms(p);
  const won = p.correct === true;
  return (
    <View style={s.row}>
      <View style={s.rowTop}>
        <Text style={s.match}>
          {p.home} {p.actual_score ? `${p.actual_score.home}–${p.actual_score.away}` : "v"} {p.away}
        </Text>
        <Text style={[s.result, won ? s.won : s.lost]}>{won ? "Won" : "Lost"}</Text>
      </View>
      <Text style={s.selection}>{selection}</Text>
      {!!market && <Text style={s.meta}>{market}</Text>}
      <Text style={s.meta}>{[p.league_name, day(p.date)].filter(Boolean).join(", ")}</Text>
    </View>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The match day as stored, so a phone's time zone cannot shift it. */
function day(iso: string | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "";
}

const s = StyleSheet.create({
  wrap: { gap: 8 },
  h2: { color: "#fff", fontSize: 17, fontWeight: "700", marginTop: 18 },
  tabs: {
    flexDirection: "row", gap: 4, padding: 4, borderRadius: 999,
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1, marginBottom: 4,
  },
  tab: { flex: 1, minHeight: 44, borderRadius: 999, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  tabOn: { backgroundColor: "#00A19B" },
  tabText: { color: "#A8B0BA", fontSize: 14, fontWeight: "700" },
  tabTextOn: { color: "#08090C" },
  row: {
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 10, padding: 12,
  },
  rowTop: { flexDirection: "row", gap: 10, justifyContent: "space-between" },
  match: { color: "#fff", flex: 1, fontSize: 14, fontWeight: "700", lineHeight: 19 },
  result: { fontSize: 13, fontWeight: "700", lineHeight: 19 },
  won: { color: "#00b871" },
  lost: { color: "#ff7b72" },
  selection: { color: "#c9d1d9", fontSize: 13, fontWeight: "600", marginTop: 6, lineHeight: 18 },
  meta: { color: "#8b949e", fontSize: 12, marginTop: 2, lineHeight: 17 },
  empty: { color: "#8b949e", fontSize: 13, lineHeight: 18 },
  button: {
    minHeight: 48, alignItems: "center", justifyContent: "center",
    borderRadius: 10, borderColor: "#30363d", borderWidth: 1, marginTop: 4,
  },
  buttonText: { color: "#00b871", fontSize: 14, fontWeight: "700" },
});
