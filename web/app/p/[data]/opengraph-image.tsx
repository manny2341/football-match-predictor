import { ImageResponse } from "next/og";
import { decodeVerifiedPickParam } from "@/lib/shareSignature";
import { bookmakerMarketLabel, bookmakerSelectionLabel } from "@/lib/marketTerms";

export const runtime = "edge";
export const alt = "Verified BankerAI pick snapshot";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

interface Props {
  params: Promise<{ data: string }>;
}

export default async function Image({ params }: Props) {
  const { data } = await params;
  const pick = await decodeVerifiedPickParam(data);

  if (!pick) {
    return new ImageResponse(
      (
        <div
          style={{
            width: "100%", height: "100%",
            background: "linear-gradient(135deg, #0a1a12 0%, #0f2a1e 100%)",
            display: "flex", alignItems: "center", justifyContent: "center",
            color: "white", fontSize: 72, fontWeight: 800,
          }}
        >
          BankerAI
        </div>
      ),
      { ...size },
    );
  }

  const conf = Math.round(pick.p * 100);
  const pickText = bookmakerSelectionLabel(pick.s, pick.m) || bookmakerMarketLabel(pick.m) || "Value pick";
  const teamSize = Math.max(pick.h.length, pick.a.length) > 45 ? 40
    : Math.max(pick.h.length, pick.a.length) > 26 ? 52 : 68;
  const selectionSize = pickText.length > 55 ? 28 : pickText.length > 35 ? 36 : 46;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%",
          background: "linear-gradient(135deg, #0a1a12 0%, #0f2a1e 55%, #103924 100%)",
          display: "flex", flexDirection: "column",
          padding: 60, color: "white",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        {/* Top brand row */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div
              style={{
                width: 44, height: 44, borderRadius: 12,
                background: "linear-gradient(135deg, #12b981 0%, #059669 100%)",
                display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: 24, fontWeight: 900,
              }}
            >
              B
            </div>
            <div style={{ fontSize: 32, fontWeight: 800, letterSpacing: -0.5 }}>BankerAI</div>
          </div>
          <div style={{ fontSize: 24, color: "#94a3b8", display: "flex", gap: 12 }}>
            <span>{pick.f}</span>
            <span>{pick.ln}</span>
          </div>
        </div>

        {/* Match teams */}
        <div style={{ marginTop: 70, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontSize: 24, color: "#12b981", textTransform: "uppercase", letterSpacing: 3, fontWeight: 700 }}>
            Verified share snapshot
          </div>
          <div style={{ fontSize: teamSize, fontWeight: 900, lineHeight: 1.05, letterSpacing: -1.5 }}>
            {pick.h}
          </div>
          <div style={{ fontSize: 28, color: "#94a3b8", fontWeight: 600 }}>vs</div>
          <div style={{ fontSize: teamSize, fontWeight: 900, lineHeight: 1.05, letterSpacing: -1.5 }}>
            {pick.a}
          </div>
        </div>

        {/* Bottom pick + confidence row */}
        <div
          style={{
            marginTop: "auto",
            display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 30,
            paddingTop: 40, borderTop: "2px solid rgba(255,255,255,0.1)",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxWidth: 700 }}>
            {pick.m && (
              <div style={{ fontSize: 22, color: "#94a3b8", textTransform: "uppercase", letterSpacing: 2, fontWeight: 700 }}>
                {bookmakerMarketLabel(pick.m)}
              </div>
            )}
            <div
              style={{
                fontSize: selectionSize, fontWeight: 900, color: "#12b981",
                padding: "12px 22px",
                background: "rgba(18, 185, 129, 0.15)",
                border: "2px solid rgba(18, 185, 129, 0.4)",
                borderRadius: 14,
                alignSelf: "flex-start",
              }}
            >
              {pickText}
            </div>
            <div style={{ display: "flex", fontSize: 28, color: "#cbd5e1", marginTop: 6 }}>
              Fair odds {pick.o.toFixed(2)}{pick.b != null ? ` · Book ${pick.b.toFixed(2)}` : ""}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
            <div style={{ fontSize: 22, color: "#94a3b8", textTransform: "uppercase", letterSpacing: 2, fontWeight: 700 }}>
              Estimated chance
            </div>
            <div style={{ display: "flex", fontSize: 140, fontWeight: 900, color: "#facc15", lineHeight: 1, letterSpacing: -4 }}>
              {conf}%
            </div>
            <div style={{ fontSize: 22, color: "#94a3b8", marginTop: 4 }}>bankerai.ng</div>
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
