import { Predictor } from "@/components/predict/Predictor";

/**
 * /predict still exists and still works.
 *
 * The predictor is now also the homepage, so the component lives in
 * components/predict/ and both routes render it. Keeping this route means
 * every existing link, the tab bar entry and anything a user bookmarked
 * carries on working rather than 404ing after the move.
 */
export const metadata = {
  title: "Match predictor",
  description: "Pick a scheduled fixture and compare the estimated chances for each result.",
  // Hand-off links add ?ctx=1&league=…&home=…&away=…; every variant is this page.
  alternates: { canonical: "/predict" },
};

export default function PredictPage() {
  return (
    <div className="predict-page-scene relative isolate min-h-screen bg-surface-base">
      <div className="predict-page-picture fixed inset-0 z-0" aria-hidden="true" />
      <div className="predict-page-atmosphere fixed inset-0 z-[1]" aria-hidden="true" />
      <div className="predict-page-scrim fixed inset-0 z-[2]" aria-hidden="true" />

      <div className="relative z-10 mx-auto max-w-4xl px-3 py-6 sm:px-4 sm:py-10">
        {/* overflow:clip rounds the corners like hidden did, but without
            making the panel a scroll container, so the pinned match bar
            inside it can stick. Browsers without clip keep hidden. */}
        <div className="predict-page-panel relative overflow-hidden [overflow:clip] rounded-ds-lg border shadow-card">
          <Predictor />
        </div>
      </div>
    </div>
  );
}
