import type { Metadata } from "next";
import { LegalDocument, Section, LEGAL_DOCS } from "@/components/legal/LegalDocument";
import { SUPPORT_EMAIL, supportMailto } from "@/lib/site";

const doc = LEGAL_DOCS.find((d) => d.slug === "responsible-use")!;

/**
 * NEW CONTENT — needs your review before it is treated as published policy.
 *
 * Everything on /privacy and /terms is wording you already had. This page did
 * not exist, so the words below are drafted rather than approved. They are
 * deliberately factual and describe how the product actually behaves — the
 * probabilities, the settled-picks track record, the tier limits — because a
 * responsible-use page that overstates its own safeguards is worse than none.
 *
 * Two things are deliberately absent and need a decision from you:
 *   - No specific helpline is named. Nigeria has no single national gambling
 *     helpline equivalent to GamCare, and pointing people at a number that does
 *     not answer would be worse than pointing at nothing. Add one here if you
 *     have a service you have actually verified.
 *   - No claim about self-exclusion or deposit limits, because BankerAI holds
 *     no wagers and cannot enforce either. Saying otherwise would be false.
 */
export const metadata: Metadata = {
  title: "Responsible Use",
  description:
    "What a BankerAI probability does and does not promise, and how to use predictions without harm.",
  alternates: { canonical: "/responsible-use" },
};

export default function ResponsibleUsePage() {
  return (
    <LegalDocument doc={doc}>
      <p>
        BankerAI publishes probabilities. A probability is not a forecast of
        what will happen — it is a statement about how often something like it
        happens. This page explains what that means in practice, because the
        difference is where people lose money.
      </p>

      <Section id="what-a-probability-means" title="What a probability actually means">
        <p>
          When we publish a pick at 76%, we are saying that across many similar
          matches, outcomes like this one land roughly three times in four. It
          is not a claim about the specific match in front of you. A 76% pick
          that loses is not a broken model; it is the one time in four.
        </p>
        <p>
          This matters most on accumulators. Four legs at 76% each do not give
          you a 76% slip — they give you about 33%. Combining picks multiplies
          the ways to be wrong, and the more legs you add, the more certain it
          becomes that one of them fails.
        </p>
      </Section>

      <Section id="what-we-publish" title="What we publish about our own record">
        <p>
          Our <a href="/track-record">Track Record</a> page is computed from
          settled picks only — predictions we published before kick-off and then
          graded against the result. It shows losses as well as wins. We do not
          quote a hit rate anywhere on this site that is not calculated that
          way, and we will not remove a losing period to make the number look
          better.
        </p>
        <p>
          If a figure ever appears in our marketing that you cannot find on that
          page, treat the page as correct and tell us.
        </p>
      </Section>

      <Section id="how-to-use-it" title="Using predictions without harm">
        <ul>
          <li>
            Decide what you are willing to lose before you look at a pick, not
            after. A prediction is information; it is not a reason to change the
            amount.
          </li>
          <li>
            Never stake money you need — rent, school fees, food, anything
            borrowed. No probability is high enough to make that sensible.
          </li>
          <li>
            Do not chase a loss. Increasing a stake to recover the last one is
            the single most reliable way to turn a bad day into a serious one.
          </li>
          <li>
            Treat a losing run as normal rather than as evidence something is
            broken. Long runs of losses happen inside a model that is working
            exactly as intended.
          </li>
          <li>
            Take the daily limits as a pace, not an obstacle. They exist partly
            so that a bad day has an end.
          </li>
        </ul>
      </Section>

      <Section id="warning-signs" title="Signs it has stopped being entertainment">
        <p>
          Betting more than you planned, or more often than you planned. Hiding
          it from people close to you. Borrowing to place a bet, or to cover
          one. Betting to escape stress rather than to enjoy a match. Feeling
          that you cannot stop until you are level.
        </p>
        <p>
          If you recognise any of these, stop using BankerAI. Nothing we
          publish is worth that, and our predictions will still be here later
          if you decide to come back.
        </p>
      </Section>

      <Section id="what-we-cannot-do" title="What we cannot do for you">
        <p>
          BankerAI does not accept, place, hold or settle bets. We have no
          account with your bookmaker, no visibility of your stakes, and no
          ability to set a deposit limit or exclude you from anywhere. Any
          self-exclusion or limit has to be set with the operator you bet with,
          and every licensed operator is required to offer one — ask them.
        </p>
        <p>
          You can close your BankerAI account at any time, and you can ask us to
          delete your data under the <a href="/privacy#your-rights">Privacy
          Policy</a>. Neither of those stops you betting elsewhere, and we would
          not want you to believe it does.
        </p>
      </Section>

      <Section id="age" title="Age">
        <p>
          BankerAI is strictly for people aged 18 and over, as set out in our{" "}
          <a href="/terms#eligibility">Terms of Service</a>.
        </p>
      </Section>

      <Section id="contact" title="Contact">
        <p>
          <a href={supportMailto()}>{SUPPORT_EMAIL}</a>
        </p>
      </Section>
    </LegalDocument>
  );
}
