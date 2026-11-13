/**
 * The UEFA club competitions, declared once.
 *
 * Its own module, with no imports, so server code (the international-break
 * notice) can use it without pulling in lib/api.ts and the browser Supabase
 * client. tests/test_league_counting.py fails if a second copy appears.
 */
export const UEFA_COMPETITIONS = new Set(["UCL", "UEL", "UECL", "UCLQ", "UELQ"]);
