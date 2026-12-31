const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat('en');

export const fmt = {
  compact: (n: number) => compact.format(n),
  int: (n: number) => whole.format(n),
  pct: (n: number) => `${(n * 100).toFixed(n < 0.1 ? 1 : 0)}%`,
};

const DAY_MS = 86_400_000;

/** Server timestamps are naive (server-local). Treat them as UTC so day math lines up with the API. */
export function parseNaive(value: string): number {
  return Date.parse(value.endsWith('Z') || /[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`);
}

export const dayOf = (ms: number) => Math.floor(ms / DAY_MS);
export const dayToDate = (day: number) => new Date(day * DAY_MS);

const dateFmt = new Intl.DateTimeFormat('en', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthFmt = new Intl.DateTimeFormat('en', { year: 'numeric', month: 'short', timeZone: 'UTC' });
const timeFmt = new Intl.DateTimeFormat('en', {
  year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
  hour12: false, timeZone: 'UTC',
});

export const fmtDay = (day: number) => dateFmt.format(dayToDate(day));
export const fmtMonth = (day: number) => monthFmt.format(dayToDate(day));
export const fmtTime = (ms: number) => timeFmt.format(new Date(ms));

export function fmtSpan(firstMs: number, lastMs: number): string {
  const ms = lastMs - firstMs;
  if (ms < 60_000) return 'a single moment';
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)} min`;
  if (ms < DAY_MS) return `${(ms / 3_600_000).toFixed(1)} h`;
  const days = ms / DAY_MS;
  if (days < 60) return `${Math.round(days)} days`;
  return `${(days / 30.44).toFixed(1)} months`;
}

export function flag(cc: string | null | undefined): string {
  if (!cc || cc.length !== 2) return '';
  return String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));
}

export function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export const isoDay = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** Compact sortable timestamp on the database clock. */
export const fmtStamp = (value: string | number | null | undefined): string =>
  value == null ? 'Not recorded' : new Date(typeof value === 'number' ? value : parseNaive(value)).toISOString().slice(0, 19).replace('T', ' ');

export function fmtRange(first: number, last: number): string {
  return first === last ? dateFmt.format(dayToDate(first)) : dateFmt.formatRange(dayToDate(first), dayToDate(last));
}
