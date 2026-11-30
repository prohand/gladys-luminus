// -----------------------------------------------------------------------------
// Belgian clock helpers.
//
// Luminus supplies Belgium only and the day-ahead market publishes its prices
// per Belgian day, whatever the timezone of the container (often UTC). Every
// "today", "tomorrow" and "14:00" of the integration is therefore read on the
// Europe/Brussels clock, through Intl (no dependency, DST handled).
// -----------------------------------------------------------------------------

export const TIMEZONE = 'Europe/Brussels';

const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
export { HOUR_MS };

const partsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/**
 * Calendar parts of an instant on the Belgian clock.
 * @param {number} ms epoch milliseconds
 * @returns {{ date: string, hour: number, minute: number, time: string }}
 */
export function brusselsParts(ms) {
  const parts = Object.fromEntries(
    partsFormatter.formatToParts(new Date(ms)).map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    time: `${parts.hour}:${parts.minute}`,
  };
}

/** Belgian date (`YYYY-MM-DD`) of an instant. */
export function brusselsDate(ms) {
  return brusselsParts(ms).date;
}

/** Belgian date of the day after the one of `ms` (DST-safe: noon + 24 h). */
export function nextBrusselsDate(ms) {
  const [year, month, day] = brusselsDate(ms).split('-').map(Number);
  return brusselsDate(Date.UTC(year, month - 1, day, 12) + DAY_MS);
}

/** Start of the hour containing `ms` (Belgium is on whole-hour offsets). */
export function hourStart(ms) {
  return Math.floor(ms / HOUR_MS) * HOUR_MS;
}
