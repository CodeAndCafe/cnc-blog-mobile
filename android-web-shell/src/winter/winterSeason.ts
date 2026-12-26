export const WINTER_SNOW_START_MONTH = 12;
export const WINTER_SNOW_START_DAY = 10;
export const WINTER_SNOW_END_MONTH = 1;
export const WINTER_SNOW_END_DAY = 6;

const MAX_MIDNIGHT_DELAY_MS = 24 * 60 * 60 * 1000;
const MIN_MIDNIGHT_DELAY_MS = 1_000;

/**
 * Returns true when the given local date falls inside the annual winter
 * snowfall schedule: December 10 through January 6 (inclusive), every year.
 */
export function isWinterSnowSeason(date: Date = new Date()): boolean {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return false;
  }
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return (
    (month === WINTER_SNOW_START_MONTH && day >= WINTER_SNOW_START_DAY) ||
    (month === WINTER_SNOW_END_MONTH && day <= WINTER_SNOW_END_DAY)
  );
}

/**
 * Milliseconds from `now` until the next local midnight (plus a 1s buffer)
 * so long-lived app sessions refresh the seasonal check right at day rollover.
 */
export function msUntilNextLocalMidnight(now: Date = new Date()): number {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    return MAX_MIDNIGHT_DELAY_MS;
  }
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    1,
    0,
  );
  const diff = nextMidnight.getTime() - now.getTime();
  return Math.max(MIN_MIDNIGHT_DELAY_MS, Math.min(MAX_MIDNIGHT_DELAY_MS, diff));
}
