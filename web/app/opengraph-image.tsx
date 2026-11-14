import { ImageResponse } from "next/og";
import { SUPPORTED_LEAGUES } from "@/lib/trackRecord";
import { OgBrandIcon, OgWordmark } from "@/lib/ogBrand";

/**
 * The social card. There wasn't one.
 *
 * twitter:card was already declared as "summary_large_image" and openGraph
 * carried no `images` at all, so every link shared to WhatsApp, X or Facebook
 * rendered as bare text — on a product whose growth loop is people forwarding
 * stable BankerAI pages when they are shared. Declaring the large-image card
 * without an image is worse than declaring nothing: the platform reserves the
 * slot and then has nothing to put in it.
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
          background: "linear-gradient(135deg, #090C0C 0%, #102321 55%, #123D39 100%)",
          color: "#E4DDD3", fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <OgBrandIcon size={64} radius={16} />
          <OgWordmark capHeight={30} color="#E4DDD3" />
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ fontSize: 82, fontWeight: 800, lineHeight: 1.05, letterSpacing: -2 }}>
            AI football predictions,
          </div>
          <div style={{ fontSize: 82, fontWeight: 800, lineHeight: 1.05, letterSpacing: -2, color: "#00A19B" }}>
            with the losses shown.
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 28, fontSize: 30, color: "#B8C7C3" }}>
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
