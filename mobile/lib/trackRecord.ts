/**
 * Track-record maths — identical shape to web/lib/trackRecord.ts.
 * Kept as its own file so the two apps can evolve independently.
 */
import type { Pick } from "@/lib/api";

export interface RollingMetrics {
  hits: number;
  total: number;
  hit_rate: number;
  roi_per_bet: number;
  total_units: number;
  current_streak: { type: "W" | "L"; length: number } | null;
  best_win_streak: number;
  worst_loss_streak: number;
  avg_odds: number;
}

export function computeMetrics(picks: Pick[]): RollingMetrics {
  const scored = picks.filter((p) => p.correct !== null);
  const hits = scored.filter((p) => p.correct).length;
  const total = scored.length;
  const hit_rate = total ? hits / total : 0;

  let total_units = 0;
  let avg_odds_sum = 0;
  for (const p of scored) {
    avg_odds_sum += p.fair_odds || 0;
    if (p.correct) total_units += (p.fair_odds || 1) - 1;
    else total_units -= 1;
  }
  const roi_per_bet = total ? total_units / total : 0;
  const avg_odds = total ? avg_odds_sum / total : 0;

  const sorted = [...scored].sort((a, b) =>
    (a.date || "").localeCompare(b.date || ""),
  );
  let bestW = 0, worstL = 0, curW = 0, curL = 0;
  for (const p of sorted) {
    if (p.correct) { curW += 1; bestW = Math.max(bestW, curW); curL = 0; }
    else           { curL += 1; worstL = Math.max(worstL, curL); curW = 0; }
  }
  const last = sorted[sorted.length - 1];
  const current_streak = last
    ? { type: (last.correct ? "W" : "L") as "W" | "L", length: last.correct ? curW : curL }
    : null;

  return {
    hits, total, hit_rate, roi_per_bet, total_units,
    current_streak, best_win_streak: bestW, worst_loss_streak: worstL, avg_odds,
  };
}

export function filterByWindow(picks: Pick[], days: number): Pick[] {
  const now = Date.now();
  const cutoff = now - days * 86_400_000;
  return picks.filter((p) => {
    if (!p.date) return false;
    const t = new Date(p.date).getTime();
    return t >= cutoff && t <= now;
  });
}

// React Native lacks crypto.subtle; use a small pure-JS SHA-256 (Rosetta-Code style).
function sha256(msg: string): string {
  function ror(n: number, x: number) { return (x >>> n) | (x << (32 - n)); }
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  let H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const bytes = new TextEncoder().encode(msg);
  const bits = bytes.length * 8;
  const padded = new Uint8Array(Math.ceil((bits + 65) / 512) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  new DataView(padded.buffer).setUint32(padded.length - 4, bits);

  for (let chunk = 0; chunk < padded.length; chunk += 64) {
    const w = new Uint32Array(64);
    for (let i = 0; i < 16; i++) w[i] = new DataView(padded.buffer).getUint32(chunk + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = ror(7, w[i-15]) ^ ror(18, w[i-15]) ^ (w[i-15] >>> 3);
      const s1 = ror(17, w[i-2]) ^ ror(19, w[i-2]) ^ (w[i-2] >>> 10);
      w[i] = (w[i-16] + s0 + w[i-7] + s1) >>> 0;
    }
    let [a,b,c,d,e,f,g,h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = ror(6,e) ^ ror(11,e) ^ ror(25,e);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = ror(2,a) ^ ror(13,a) ^ ror(22,a);
      const mj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + mj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H = [(H[0]+a)>>>0,(H[1]+b)>>>0,(H[2]+c)>>>0,(H[3]+d)>>>0,
         (H[4]+e)>>>0,(H[5]+f)>>>0,(H[6]+g)>>>0,(H[7]+h)>>>0];
  }
  return H.map((x) => x.toString(16).padStart(8, "0")).join("");
}

export function computeCommitmentHash(picks: Pick[]): string {
  const rows = picks
    .filter((p) => p.home && p.away)
    .map((p) =>
      [
        p.date || "",
        p.league,
        p.home,
        p.away,
        p.pick_team,
        p.pick_prob.toFixed(4),
        (p.fair_odds || 0).toFixed(2),
      ].join("|"),
    );
  return sha256(rows.join("\n"));
}
