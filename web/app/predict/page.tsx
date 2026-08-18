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
  title: "Match predictor · BankerAI",
  description: "Pick a scheduled fixture and see what the model makes of it.",
};

export default function PredictPage() {
  return <Predictor />;
}
