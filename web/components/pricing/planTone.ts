/**
 * Tier emphasis for the plan cards on /pricing and the homepage.
 *
 * Both pages render the four plans from lib/tiers.ts with the same anatomy;
 * the cards differ only in emphasis. Free and Silver are the plain card,
 * Gold is the featured card (Most popular, filled button), and Diamond is
 * the premium card: the same card, refined with the brand teal. The styling
 * lives here and in globals.css (.plan-card--premium) so the two pages cannot
 * drift apart.
 */
export const PREMIUM_PLAN_KEY = "diamond";

/** Card surface: teal hairline on the top edge, a soft teal light behind the
 *  header, a teal-tinted border. Defined in app/globals.css. */
export const PREMIUM_CARD = "plan-card--premium";

/** The plain outline button, tinted teal. Same size, radius and type as
 *  every other plan button; only the colour moves. */
export const PREMIUM_CTA =
  "border border-ds-accent/60 text-ds-fg hover:border-ds-accent hover:bg-ds-accent/10";
