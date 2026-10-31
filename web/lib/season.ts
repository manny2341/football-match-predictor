/**
 * Seasonal homepage themes, switched by date so none needs a deploy to turn
 * on or off. Dates are read in Lagos time (UTC+1 all year, no daylight
 * saving), the clock our users kick off by.
 */
const LAGOS_OFFSET_MS = 60 * 60 * 1000;

function lagosMonthDay(now: Date): { month: number; day: number } {
  const lagos = new Date(now.getTime() + LAGOS_OFFSET_MS);
  return { month: lagos.getUTCMonth() + 1, day: lagos.getUTCDate() };
}

/** Halloween week: 24–31 October, ending at midnight on the 31st. */
export function isHalloween(now: Date = new Date()): boolean {
  const { month, day } = lagosMonthDay(now);
  return month === 10 && day >= 24;
}
