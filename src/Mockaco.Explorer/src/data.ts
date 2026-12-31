import type { ActivityGrid, GeoGrid, Snapshot } from './api.ts';
import { dayOf, parseNaive } from './format.ts';
import { familyIndex } from './theme.ts';

export interface Geo {
  lat: number | null;
  lon: number | null;
  cc: string | null;
  country: string | null;
  city: string | null;
  org: string | null;
  asn: string | null;
  cves: number;
  tags: string[];
}

/** One attacking source host, joined across the snapshot, Shodan geo and activity grid. */
export interface Source {
  index: number;
  id: number;
  ip: string;
  requests: number;
  first: number;
  last: number;
  firstDay: number;
  lastDay: number;
  family: number;
  families: number[];
  services: string[];
  pathCount: number;
  fingerprint: string;
  fpLabel: string;
  x: number;
  y: number;
  geo: Geo | null;
}

/** Sources sharing the exact same set of normalized method+path requests. */
export interface Campaign {
  fingerprint: string;
  label: string;
  members: number[];
  requests: number;
  first: number;
  last: number;
  family: number;
}

export interface Dataset {
  sources: Source[];
  byId: Map<number, number>;
  campaigns: Map<string, Campaign>;
  activity: {
    source: Int32Array; // source index, or -1 if the host is not in the snapshot
    day: Int32Array;
    hour: Uint8Array;
    count: Float64Array;
  };
  firstDay: number;
  lastDay: number;
  requestCount: number;
  explainedVariance: number;
  unattributed: number;
  hasGeo: boolean;
  loadedAt: string;
}

export function buildDataset(snapshot: Snapshot, activity: ActivityGrid, geo: GeoGrid | null): Dataset {
  const geoById = new Map<number, Geo>();
  if (geo) {
    for (let i = 0; i < geo.hosts.length; i++) {
      geoById.set(geo.hosts[i], {
        lat: geo.lat[i],
        lon: geo.lon[i],
        cc: geo.countryCode[i],
        country: geo.country[i],
        city: geo.city[i],
        org: geo.org[i],
        asn: geo.asn[i],
        cves: geo.cves[i],
        tags: geo.tags[i] ? geo.tags[i]!.split(',') : [],
      });
    }
  }

  const byId = new Map<number, number>();
  const sources: Source[] = snapshot.sources.map((s, index) => {
    byId.set(s.hostId, index);
    const first = parseNaive(s.firstSeen);
    const last = parseNaive(s.lastSeen);
    return {
      index,
      id: s.hostId,
      ip: s.ipAddress,
      requests: s.requests,
      first,
      last,
      firstDay: dayOf(first),
      lastDay: dayOf(last),
      family: familyIndex(s.dominantFamily),
      families: [...new Set(s.families.map(familyIndex))],
      services: s.services,
      pathCount: s.pathCount,
      fingerprint: s.fingerprint,
      fpLabel: s.fingerprintLabel,
      x: s.x,
      y: s.y,
      geo: geoById.get(s.hostId) ?? null,
    };
  });

  const campaigns = new Map<string, Campaign>();
  for (const s of sources) {
    let c = campaigns.get(s.fingerprint);
    if (!c) {
      c = { fingerprint: s.fingerprint, label: s.fpLabel, members: [], requests: 0, first: s.first, last: s.last, family: s.family };
      campaigns.set(s.fingerprint, c);
    }
    c.members.push(s.index);
    c.requests += s.requests;
    c.first = Math.min(c.first, s.first);
    c.last = Math.max(c.last, s.last);
  }

  const n = activity.hosts.length;
  const act = {
    source: new Int32Array(n),
    day: Int32Array.from(activity.days),
    hour: Uint8Array.from(activity.hours),
    count: Float64Array.from(activity.counts),
  };
  let firstDay = Infinity;
  let lastDay = -Infinity;
  for (let i = 0; i < n; i++) {
    act.source[i] = byId.get(activity.hosts[i]) ?? -1;
    if (act.day[i] < firstDay) firstDay = act.day[i];
    if (act.day[i] > lastDay) lastDay = act.day[i];
  }
  if (!Number.isFinite(firstDay)) {
    firstDay = lastDay = dayOf(Date.now());
  }

  return {
    sources,
    byId,
    campaigns,
    activity: act,
    firstDay,
    lastDay,
    requestCount: snapshot.requestCount,
    explainedVariance: snapshot.explainedVariance,
    unattributed: snapshot.unattributedRequests,
    hasGeo: geo !== null,
    loadedAt: snapshot.loadedAt,
  };
}

/* ------------------------------------------------------------------ filters */

export interface Filters {
  /** Dominant path family: the one that got most of a source's requests. */
  families: number[];
  /** Any path family a source asked for, dominant or not. */
  asked: number[];
  countries: string[];
  services: string[];
  fingerprint: string | null;
  minRequests: number;
  /** Inclusive day range; a source passes if it sent any request inside it. */
  days: [number, number] | null;
  cveOnly: boolean;
  /** Lasso selection from the constellation (not persisted to the URL). */
  selection: number[] | null;
  query: string;
}

export type Dimension = keyof Filters;

export const EMPTY_FILTERS: Filters = {
  families: [],
  asked: [],
  countries: [],
  services: [],
  fingerprint: null,
  minRequests: 1,
  days: null,
  cveOnly: false,
  selection: null,
  query: '',
};

export const UNKNOWN_COUNTRY = 'Unknown';
/** Stands for "no open port recorded" wherever a service name is expected. */
export const NO_SERVICES = '(none observed)';

export function countryOf(s: Source): string {
  return s.geo?.country ?? UNKNOWN_COUNTRY;
}

/** Which sources had any activity inside the day window. Cached per dataset + window. */
const windowCache = new WeakMap<Dataset, { key: string; mask: Uint8Array }>();
function activeInWindow(data: Dataset, days: [number, number]): Uint8Array {
  const key = `${days[0]}:${days[1]}`;
  const cached = windowCache.get(data);
  if (cached?.key === key) return cached.mask;
  const mask = new Uint8Array(data.sources.length);
  const { source, day } = data.activity;
  for (let i = 0; i < day.length; i++) {
    if (day[i] >= days[0] && day[i] <= days[1] && source[i] >= 0) mask[source[i]] = 1;
  }
  windowCache.set(data, { key, mask });
  return mask;
}

function matchesQuery(s: Source, q: string): boolean {
  if (s.ip.includes(q)) return true;
  if (s.fpLabel.toLowerCase().includes(q)) return true;
  const g = s.geo;
  if (g && ((g.org && g.org.toLowerCase().includes(q)) || (g.asn && g.asn.toLowerCase() === q) ||
    (g.city && g.city.toLowerCase().includes(q)) || g.tags.includes(q))) return true;
  return s.services.includes(q);
}

/**
 * Builds a per-source pass mask (1 = passes). `except` leaves dimensions out, so a view can show the
 * context of its own dimension (crossfilter style) while honoring every other filter.
 */
export function computeMask(data: Dataset, f: Filters, ...except: Dimension[]): Uint8Array {
  const n = data.sources.length;
  const mask = new Uint8Array(n);
  const use = (d: Dimension) => !except.includes(d);
  const fam = use('families') && f.families.length ? new Set(f.families) : null;
  const asked = use('asked') && f.asked.length ? f.asked : null;
  const cc = use('countries') && f.countries.length ? new Set(f.countries) : null;
  const svc = use('services') && f.services.length ? f.services : null;
  const fp = use('fingerprint') ? f.fingerprint : null;
  const min = use('minRequests') ? f.minRequests : 1;
  const win = use('days') && f.days ? activeInWindow(data, f.days) : null;
  const cve = use('cveOnly') && f.cveOnly;
  const sel = use('selection') && f.selection ? new Set(f.selection) : null;
  const q = use('query') ? f.query.trim().toLowerCase() : '';
  for (let i = 0; i < n; i++) {
    const s = data.sources[i];
    if (fam && !fam.has(s.family)) continue;
    if (asked && !asked.some((x) => s.families.includes(x))) continue;
    if (cc && !cc.has(countryOf(s))) continue;
    if (svc && !svc.some((x) => (x === NO_SERVICES ? s.services.length === 0 : s.services.includes(x)))) continue;
    if (fp && s.fingerprint !== fp) continue;
    if (s.requests < min) continue;
    if (win && !win[i]) continue;
    if (cve && !(s.geo && s.geo.cves > 0)) continue;
    if (sel && !sel.has(s.id)) continue;
    if (q && !matchesQuery(s, q)) continue;
    mask[i] = 1;
  }
  return mask;
}

export function isFiltered(f: Filters): boolean {
  return (
    f.families.length > 0 || f.asked.length > 0 || f.minRequests > 1 || f.countries.length > 0 || f.services.length > 0 || f.fingerprint !== null ||
    f.days !== null || f.cveOnly || f.selection !== null || f.query.trim() !== ''
  );
}

/* --------------------------------------------------------------- URL state */

export const VIEWS = [
  'overview', 'pulse', 'routes', 'payloads', 'constellation', 'campaigns', 'hosts', 'globe', 'flows', 'exposure',
] as const;
export type View = (typeof VIEWS)[number];

/** Payloads and Exposure read their own SQL summaries, so the shared source filters cannot reach them. */
export const UNFILTERED_VIEWS: readonly View[] = ['payloads', 'exposure'];

export interface Location {
  view: View;
  filters: Filters;
  source: number | null;
  /** A search of the full host inventory, or null for the capture table. */
  inventory: string | null;
}

export function parseHash(hash: string): Location {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const list = (k: string) => (p.get(k) ? p.get(k)!.split('|').filter(Boolean) : []);
  const families = (k: string) => list(k).map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x < 9);
  // Links saved before Overview existed carried no view when they meant the constellation.
  const fallback: View = p.size ? 'constellation' : 'overview';
  const view = (VIEWS as readonly string[]).includes(p.get('v') ?? '') ? (p.get('v') as View) : fallback;
  const days = p.get('t')?.split('-').map(Number);
  const min = Number(p.get('min'));
  const source = Number(p.get('src'));
  return {
    view,
    filters: {
      ...EMPTY_FILTERS,
      families: families('fam'),
      asked: families('ask'),
      countries: list('cc'),
      services: list('svc'),
      fingerprint: p.get('fp'),
      minRequests: Number.isInteger(min) && min > 1 ? min : 1,
      days: days && days.length === 2 && days.every(Number.isFinite) && days[0] <= days[1] ? [days[0], days[1]] : null,
      cveOnly: p.get('cve') === '1',
      query: p.get('q') ?? '',
    },
    source: Number.isSafeInteger(source) && source > 0 ? source : null,
    inventory: p.get('inv'),
  };
}

export function formatHash({ view, filters: f, source, inventory }: Location): string {
  const p = new URLSearchParams();
  if (f.families.length) p.set('fam', f.families.join('|'));
  if (f.asked.length) p.set('ask', f.asked.join('|'));
  if (f.countries.length) p.set('cc', f.countries.join('|'));
  if (f.services.length) p.set('svc', f.services.join('|'));
  if (f.fingerprint) p.set('fp', f.fingerprint);
  if (f.minRequests > 1) p.set('min', String(f.minRequests));
  if (f.days) p.set('t', `${f.days[0]}-${f.days[1]}`);
  if (f.cveOnly) p.set('cve', '1');
  if (f.query) p.set('q', f.query);
  if (inventory !== null) p.set('inv', inventory);
  if (source !== null) p.set('src', String(source));
  if (view !== 'overview' || p.size) p.set('v', view);
  return p.toString();
}

/* ------------------------------------------------------------------- utils */

export function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
}

/** Top-N by count with the remainder folded into "Other". */
export function topN<K>(counts: Map<K, number>, n: number): [K, number][] {
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

/** Requests per source inside the time filter, or the all-time totals without one. */
const requestCache = new WeakMap<Dataset, { key: string; totals: Float64Array }>();
export function requestsIn(data: Dataset, days: [number, number] | null): Float64Array {
  const key = days ? `${days[0]}:${days[1]}` : 'all';
  const cached = requestCache.get(data);
  if (cached?.key === key) return cached.totals;
  const totals = new Float64Array(data.sources.length);
  if (!days) data.sources.forEach((s, i) => { totals[i] = s.requests; });
  else {
    const { source, day, count } = data.activity;
    for (let i = 0; i < day.length; i++) {
      if (source[i] >= 0 && day[i] >= days[0] && day[i] <= days[1]) totals[source[i]] += count[i];
    }
  }
  requestCache.set(data, { key, totals });
  return totals;
}

export interface PeriodTotals { sources: number; requests: number; newSources: number; newPlaybooks: string[] }

/** What happened inside one span of days, for the sources in `mask`. "New" means never captured before. */
export function periodTotals(data: Dataset, mask: Uint8Array, [from, to]: [number, number]): PeriodTotals {
  const { source, day, count } = data.activity;
  const seen = new Set<number>();
  let requests = 0;
  for (let i = 0; i < day.length; i++) {
    const s = source[i];
    if (s < 0 || !mask[s] || day[i] < from || day[i] > to) continue;
    seen.add(s);
    requests += count[i];
  }
  let newSources = 0;
  const playbooks = new Set<string>();
  for (const i of seen) {
    const s = data.sources[i];
    if (s.firstDay >= from) newSources++;
    if (dayOf(data.campaigns.get(s.fingerprint)!.first) >= from) playbooks.add(s.fingerprint);
  }
  return { sources: seen.size, requests, newSources, newPlaybooks: [...playbooks] };
}
