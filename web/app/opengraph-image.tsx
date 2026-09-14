import { ImageResponse } from "next/og";
import { SUPPORTED_LEAGUES } from "@/lib/trackRecord";

/**
 * The social card. There wasn't one.
 *
 * twitter:card was already declared as "summary_large_image" and openGraph
 * carried no `images` at all, so every link shared to WhatsApp, X or Facebook
 * rendered as bare text — on a product whose growth loop is people forwarding
 * /p/ pick links to group chats. Declaring the large-image card without an
 * image is worse than declaring nothing: the platform reserves the slot and
 * then has nothing to put in it.
 *
 * Generated rather than committed as a PNG so the league count and the strap
 * can never drift from the site copy, and drawn with flexbox only — Satori
 * (what next/og renders with) supports no grid, no floats, and no external
 * fonts under our CSP.
 */
export const alt = "BankerAI — AI football predictions for Nigeria";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", flexDirection: "column",
          justifyContent: "space-between", padding: 72,
          background: "linear-gradient(135deg, #04120C 0%, #0A2A1C 55%, #08361F 100%)",
          color: "#F2F7F4", fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div
            style={{
              display: "flex", alignItems: "center", justifyContent: "center",
              width: 64, height: 64, borderRadius: 16, background: "#14E06E",
              color: "#04120C", fontSize: 38, fontWeight: 800,
            }}
          >
            B
          </div>
          <div style={{ fontSize: 38, fontWeight: 700, letterSpacing: -0.5 }}>
            BankerAI
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ fontSize: 82, fontWeight: 800, lineHeight: 1.05, letterSpacing: -2 }}>
            AI football predictions,
          </div>
          <div style={{ fontSize: 82, fontWeight: 800, lineHeight: 1.05, letterSpacing: -2, color: "#14E06E" }}>
            with the losses shown.
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 28, fontSize: 30, color: "#9FB8AC" }}>
          <div style={{ display: "flex" }}>{SUPPORTED_LEAGUES} leagues</div>
          <div style={{ display: "flex" }}>·</div>
          <div style={{ display: "flex" }}>Public track record</div>
          <div style={{ display: "flex" }}>·</div>
          <div style={{ display: "flex" }}>bankerai.ng</div>
        </div>
      </div>
    ),
    { ...size },
  );
}
