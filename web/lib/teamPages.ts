/**
 * A team page with no scheduled fixture and fewer recent results than this is
 * too thin to index: it asks not to be (team page metadata) and stays out of
 * the sitemap. Clubs with no fixture are never indexed, whatever their count.
 */
export const TEAM_PAGE_MIN_RESULTS = 3;
