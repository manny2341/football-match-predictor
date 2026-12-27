import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { api, type LeagueTable } from "@/lib/api";
import {
  COMPARISON_ROWS, DOMESTIC_NOTE, FORM_LABEL, compareInTable, describeDomestic,
  type DomesticPosition, type DomesticTables, type LeagueRow,
} from "../../shared/leagueTable";

/** One request per league while the reader tries different teams in it. Only
 *  successes are kept, so a failure is always asked again. */
const FRESH_MS = 5 * 60_000;
const cache = new Map<string, { at: number; data: LeagueTable }>();
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
const RESULT = { W: "won", D: "drew", L: "lost" } as const;

function Form({ form }: { form: LeagueRow["form"] }) {
  return (
    <Text style={s.value} accessibilityLabel={form.map((r) => RESULT[r]).join(", ")}>
      {form.map((r, i) => <Text key={i} style={s[r]}>{i ? " " : ""}{r}</Text>)}
    </Text>
  );
}

type Pair<T> = [T | null, T | null];
interface Row<T> { label: string; text?: (side: T) => string; form?: (side: T) => LeagueRow["form"] }

const ROWS: Row<LeagueRow>[] = [
  ...COMPARISON_ROWS.map(({ label, value }) => ({ label, text: value })),
  { label: FORM_LABEL, form: (r) => r.form },
];
const DOMESTIC_ROWS: Row<DomesticPosition>[] = [
  { label: "League", text: (d) => d.name },
  { label: "Season", text: (d) => d.season.replace("/", "-") },
  ...COMPARISON_ROWS.map(({ label, value }) => ({ label, text: (d: DomesticPosition) => value(d.row) })),
  { label: FORM_LABEL, form: (d) => d.row.form },
  { label: "Results up to", text: (d) => day(d.updated) },
];

function SideBySide<T>({ teams, rows, sides }: { teams: [string, string]; rows: Row<T>[]; sides: Pair<T> }) {
  return (
    <View>
      <View style={s.row}>
        <Text style={s.label} />
        {teams.map((team) => <Text key={team} style={s.team}>{team}</Text>)}
      </View>
      {rows.map(({ label, text, form }) => (
        <View key={label} style={s.row}>
          <Text style={s.label}>{label}</Text>
          {sides.map((side, i) => side && form
            ? <Form key={i} form={form(side)} />
            : <Text key={i} style={s.value}>{side && text ? text(side) : "–"}</Text>)}
        </View>
      ))}
    </View>
  );
}

function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={s.card}>
      <Text style={s.title}>League table</Text>
      <Text style={s.note}>The league table didn&apos;t load.</Text>
      <Pressable style={s.button} accessibilityRole="button" onPress={onRetry}>
        <Text style={s.buttonText}>Try again</Text>
      </Pressable>
    </View>
  );
}

function LoadingCard() {
  return (
    <View style={s.card}>
      <Text style={s.title}>League table</Text>
      <ActivityIndicator color="#00b871" accessibilityLabel="Loading the league table" />
    </View>
  );
}

/** A European tie: each club in its own league. Mount with a key per match. */
export function DomesticTableCard({ home, away }: { home: string; away: string }) {
  const [data, setData] = useState<DomesticTables | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    api.domesticTables(home, away)
      .then((next) => { if (!cancelled) setData(next); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [home, away, attempt]);

  if (failed) return <LoadFailed onRetry={() => setAttempt((n) => n + 1)} />;
  if (!data) return <LoadingCard />;
  return (
    <View style={s.card}>
      <Text style={s.title}>Domestic league form</Text>
      <Text style={s.summary}>{describeDomestic(home, away, data)}</Text>
      {(data.home || data.away) && (
        <>
          <SideBySide teams={[home, away]} rows={DOMESTIC_ROWS} sides={[data.home, data.away]} />
          <Text style={s.note}>{DOMESTIC_NOTE}</Text>
        </>
      )}
    </View>
  );
}

/** Where the two teams stand in their league. Same content as the website's
 *  Match Predictor (web/components/predict/TableComparison.tsx). */
export function LeagueTableCard({ league, home, away }: { league: string; home: string; away: string }) {
  const [data, setData] = useState<LeagueTable | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    const hit = cache.get(league);
    if (hit && Date.now() - hit.at < FRESH_MS) { setData(hit.data); return; }
    setData(null);
    api.standings(league)
      .then((next) => {
        cache.set(league, { at: Date.now(), data: next });
        if (!cancelled) setData(next);
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [league, attempt]);

  if (failed) return <LoadFailed onRetry={() => setAttempt((n) => n + 1)} />;
  if (!data) return <LoadingCard />;

  const compared = compareInTable(data.table, home, away);
  const sides: Pair<LeagueRow> = [compared.home, compared.away];
  return (
    <View style={s.card}>
      <Text style={s.title}>League table · {data.season}</Text>
      <Text style={s.summary}>{compared.summary}</Text>

      {(compared.home || compared.away) && (
        <SideBySide teams={[home, away]} rows={ROWS} sides={sides} />
      )}

      <Pressable style={s.button} accessibilityRole="button" accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}>
        <Text style={s.buttonText}>{open ? "Hide the full table" : `See the full ${data.name} table`}</Text>
      </Pressable>
      {open && (
        <View>
          <TableRow cells={["#", "Team", "P", "GD", "Pts"]} head />
          {data.table.map((r) => (
            <TableRow key={r.team} marked={r.team === home || r.team === away}
              cells={[r.position, r.team, r.played, `${r.goal_difference > 0 ? "+" : ""}${r.goal_difference}`, r.points].map(String)} />
          ))}
        </View>
      )}

      <Text style={s.note}>
        Worked out from results up to {day(data.updated)}. Official points deductions and
        tie-breaks may differ. League position is not an input to the prediction.
      </Text>
    </View>
  );
}

function TableRow({ cells, head = false, marked = false }: { cells: string[]; head?: boolean; marked?: boolean }) {
  return (
    <View style={[s.tableRow, marked && s.marked]}>
      {cells.map((cell, i) => (
        <Text key={i} numberOfLines={1}
          style={[s.cell, i === 1 ? s.cellTeam : i === 0 ? s.cellPos : s.cellNum, head && s.cellHead, marked && s.cellMarked]}>
          {cell}
        </Text>
      ))}
    </View>
  );
}

const line = { borderBottomColor: "#30363d", borderBottomWidth: StyleSheet.hairlineWidth } as const;
const s = StyleSheet.create({
  card: {
    backgroundColor: "#161b22", borderColor: "#30363d", borderWidth: 1,
    borderRadius: 10, padding: 14, gap: 10, marginTop: 16,
  },
  title: { color: "#8b949e", fontSize: 12 },
  summary: { color: "#fff", fontSize: 15, fontWeight: "600", lineHeight: 21 },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 8, gap: 6, ...line },
  label: { flex: 1.1, color: "#8b949e", fontSize: 12 },
  team: { flex: 1, color: "#fff", fontSize: 13, fontWeight: "700", textAlign: "center" },
  value: { flex: 1, color: "#fff", fontSize: 14, fontWeight: "600", textAlign: "center" },
  W: { color: "#00b871" }, D: { color: "#F0C34A" }, L: { color: "#F0555D" },
  button: {
    minHeight: 44, borderColor: "#30363d", borderWidth: 1, borderRadius: 8,
    alignItems: "center", justifyContent: "center", paddingHorizontal: 12,
  },
  buttonText: { color: "#00b871", fontSize: 13, fontWeight: "600" },
  tableRow: { flexDirection: "row", alignItems: "center", paddingVertical: 8, paddingHorizontal: 4, ...line },
  marked: { backgroundColor: "rgba(0, 184, 113, 0.18)" },
  cell: { color: "#c9d1d9", fontSize: 13 },
  cellPos: { width: 26, textAlign: "right", marginRight: 10 },
  cellTeam: { flex: 1 },
  cellNum: { width: 38, textAlign: "right" },
  cellHead: { color: "#8b949e", fontSize: 11 },
  cellMarked: { color: "#fff", fontWeight: "700" },
  note: { color: "#8b949e", fontSize: 11, lineHeight: 16 },
});
