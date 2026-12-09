// [v2] "Arrives by" calculator: proof window + provider production + USPS transit,
// counted in business days (no weekends, no US federal holidays).
//
// Every number below is UNVERIFIED until it is read from the chosen Printify
// provider. While `verified` is false the site labels the estimate UNVERIFIED.

export const DELIVERY = {
  // Same-day proof review after the change window → adds at most one business day.
  proofBusinessDays: 1,
  // UNVERIFIED — plan says "production 2-7 business days"; replace with the provider's figure.
  productionBusinessDays: [2, 7] as [number, number],
  // UNVERIFIED — USPS domestic transit for the provider's shipping method.
  usTransitBusinessDays: [2, 5] as [number, number],
  // UNVERIFIED — plan says APO/FPO/DPO 15-30 business days; confirm with provider.
  apoTransitBusinessDays: [15, 30] as [number, number],
  verified: false,
};

export interface YMD {
  y: number;
  m: number; // 1-12
  d: number;
}

const toUtc = (x: YMD) => new Date(Date.UTC(x.y, x.m - 1, x.d));
const fromUtc = (dt: Date): YMD => ({ y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() });
const key = (x: YMD) => `${x.y}-${x.m}-${x.d}`;

function nthWeekday(y: number, m: number, weekday: number, n: number): YMD {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const d = 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
  return { y, m, d };
}
function lastWeekday(y: number, m: number, weekday: number): YMD {
  const last = new Date(Date.UTC(y, m, 0));
  const diff = (last.getUTCDay() - weekday + 7) % 7;
  return { y, m, d: last.getUTCDate() - diff };
}
/** Fixed-date holidays move to Friday/Monday when they fall on a weekend. */
function observed(x: YMD): YMD {
  const dt = toUtc(x);
  const wd = dt.getUTCDay();
  if (wd === 6) dt.setUTCDate(dt.getUTCDate() - 1);
  if (wd === 0) dt.setUTCDate(dt.getUTCDate() + 1);
  return fromUtc(dt);
}

/** US federal holidays (USPS does not deliver on these), computed by rule for any year. */
export function federalHolidays(y: number): Set<string> {
  const list: YMD[] = [
    observed({ y, m: 1, d: 1 }),
    nthWeekday(y, 1, 1, 3), // MLK Day
    nthWeekday(y, 2, 1, 3), // Presidents Day
    lastWeekday(y, 5, 1), // Memorial Day
    observed({ y, m: 6, d: 19 }),
    observed({ y, m: 7, d: 4 }),
    nthWeekday(y, 9, 1, 1), // Labor Day
    nthWeekday(y, 10, 1, 2), // Columbus Day
    observed({ y, m: 11, d: 11 }),
    nthWeekday(y, 11, 4, 4), // Thanksgiving
    observed({ y, m: 12, d: 25 }),
    observed({ y: y + 1, m: 1, d: 1 }), // next New Year observed may fall on Dec 31
  ];
  return new Set(list.map(key));
}

export function isBusinessDay(x: YMD): boolean {
  const wd = toUtc(x).getUTCDay();
  if (wd === 0 || wd === 6) return false;
  return !federalHolidays(x.y).has(key(x));
}

export function addBusinessDays(start: YMD, n: number): YMD {
  const dt = toUtc(start);
  let left = n;
  while (left > 0) {
    dt.setUTCDate(dt.getUTCDate() + 1);
    if (isBusinessDay(fromUtc(dt))) left--;
  }
  return fromUtc(dt);
}

/** Today's calendar date in the given IANA time zone. */
export function todayIn(timeZone: string, now: Date = new Date()): YMD {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

export interface ArrivalEstimate {
  earliest: YMD;
  latest: YMD;
  verified: boolean;
}

/**
 * Orders count from the next business day (an order on a Saturday starts Monday).
 * earliest = start + proof + min production + min transit; latest = max of each.
 */
export function estimateArrival(orderDay: YMD, destination: 'us' | 'apo'): ArrivalEstimate {
  const transit = destination === 'us' ? DELIVERY.usTransitBusinessDays : DELIVERY.apoTransitBusinessDays;
  const lo = DELIVERY.proofBusinessDays + DELIVERY.productionBusinessDays[0] + transit[0];
  const hi = DELIVERY.proofBusinessDays + DELIVERY.productionBusinessDays[1] + transit[1];
  return { earliest: addBusinessDays(orderDay, lo), latest: addBusinessDays(orderDay, hi), verified: DELIVERY.verified };
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function formatYmd(x: YMD): string {
  return `${MON[x.m - 1]} ${x.d}`;
}
export function formatRange(e: ArrivalEstimate): string {
  return `${formatYmd(e.earliest)} – ${formatYmd(e.latest)}`;
}
