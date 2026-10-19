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
  description: "Pick a scheduled fixture and see what the model makes of it.",
};

export default function PredictPage() {
  return (
    <div className="predict-page-scene relative isolate min-h-screen overflow-hidden bg-surface-base">
      <div className="predict-page-picture absolute inset-x-0 top-0 z-0" aria-hidden="true" />
      <div className="predict-page-atmosphere absolute inset-x-0 top-0 z-[1]" aria-hidden="true" />
      <div className="predict-page-scrim absolute inset-x-0 top-0 z-[2]" aria-hidden="true" />

      <div className="relative z-10 mx-auto max-w-4xl px-3 py-6 sm:px-4 sm:py-10">
        <div className="overflow-hidden rounded-ds-lg border border-ds-border/80 bg-surface-base/95 shadow-card backdrop-blur-md">
          <Predictor />
        </div>
      </div>
    </div>
  );
}
