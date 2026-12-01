// Calendar-day helpers in a fixed IANA time zone (env.APP_TIMEZONE), independent
// of the server's own TZ. Days are 'YYYY-MM-DD' strings.

const YMD = /^\d{4}-\d{2}-\d{2}$/;

export const isYmd = (s) => typeof s === 'string' && YMD.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** Offset of `timeZone` from UTC at `date`, in minutes (Algiers: +60). */
export function tzOffsetMinutes(date, timeZone) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(date)
    .find((p) => p.type === 'timeZoneName').value; // "GMT+01:00" or "GMT"
  const m = name.match(/GMT([+-])(\d{2}):?(\d{2})?/);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
}

/** 'YYYY-MM-DD' + n days. */
export function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The instant local midnight starts on `ymd` in `timeZone`. */
export function startOfDay(ymd, timeZone) {
  const utcMidnight = new Date(`${ymd}T00:00:00Z`);
  const first = new Date(utcMidnight.getTime() - tzOffsetMinutes(utcMidnight, timeZone) * 60_000);
  // Re-check at the found instant in case a DST change sits between the two.
  return new Date(utcMidnight.getTime() - tzOffsetMinutes(first, timeZone) * 60_000);
}

/** [start, end) instants covering the local days from..to (inclusive). */
export function dayRangeInclusive(from, to, timeZone) {
  return { start: startOfDay(from, timeZone), end: startOfDay(addDays(to, 1), timeZone) };
}

/** Local calendar day of `date` as 'YYYY-MM-DD'. */
export function toYmd(date, timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export const todayYmd = (timeZone, now = new Date()) => toYmd(now, timeZone);

/** e.g. "lundi 1 décembre 2026". */
export function formatDayFr(date, timeZone) {
  return new Intl.DateTimeFormat('fr-FR', { timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}

/** e.g. "01/12/2026 08:30". */
export function formatDateTimeFr(date, timeZone) {
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** e.g. "01/12/2026". */
export function formatYmdFr(ymd) {
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}
