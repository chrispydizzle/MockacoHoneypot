import type { TrafficPayload } from './api.ts';
import { parseNaive } from './format.ts';
import { FAMILIES, familyIndex } from './theme.ts';

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export interface Range { start: number; end: number }
export interface Hour { route: number; source: number | null; requests: number; first: number; last: number }
export interface Capture {
  loadedAt: string;
  range: Range;
  routes: { method: string; target: string; family: number }[];
  sources: { hostId: number; ipAddress: string }[];
  hours: Hour[];
}
interface Counts { requests: number; sources: number }
export interface Lane extends Counts { family: number; bins: Counts[] }
export interface Terrain extends Counts {
  range: Range;
  step: number;
  count: number;
  lanes: Lane[];
  routes: number;
  methods: string[];
  unattributed: number;
  hours: Hour[];
}

export function prepare({ window, loadedAt, routes, sources, hours }: TrafficPayload): Capture {
  let first = Infinity;
  let last = -Infinity;
  const records = hours.map(({ route, source, requests, firstSeen, lastSeen }) => {
    if (!routes[route] || (source !== null && !sources[source]) || !Number.isSafeInteger(requests) || requests < 1)
      throw new Error('The traffic snapshot contains an invalid route, source, or request count.');
    const start = parseNaive(firstSeen);
    const end = parseNaive(lastSeen);
    if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error('The traffic snapshot contains an invalid time.');
    first = Math.min(first, start);
    last = Math.max(last, end);
    return { route, source, requests, first: start, last: end };
  });
  const start = window.from ? parseNaive(window.from) : records.length ? Math.floor(first / DAY) * DAY : 0;
  const end = window.before ? parseNaive(window.before) : records.length ? (Math.floor(last / DAY) + 1) * DAY : 0;
  return {
    range: { start, end }, loadedAt, hours: records,
    routes: routes.map((r) => ({ method: r.method, target: r.target, family: familyIndex(r.family) })),
    sources: sources.map((s) => ({ hostId: Number(s.hostId), ipAddress: s.ipAddress })),
  };
}

function binSize(span: number) {
  const target = span / 120;
  const hours = [1, 2, 3, 6, 12, 24].find((size) => size * HOUR >= target);
  return hours ? hours * HOUR : Math.ceil(target / DAY) * DAY;
}

export function zoomTo(plot: Terrain, a: number, b: number): Range {
  return {
    start: plot.range.start + Math.min(a, b) * plot.step,
    end: Math.min(plot.range.end, plot.range.start + (Math.max(a, b) + 1) * plot.step),
  };
}

/**
 * Bins traffic by path family. `keep` holds one flag per source and carries the app's shared filters
 * into this view. Requests with no known source cannot match a source filter, so they only count
 * when `keep` is null.
 */
export function terrain(capture: Capture, range = capture.range, keep: Uint8Array | null = null): Terrain {
  const step = binSize(range.end - range.start);
  const count = Math.max(1, Math.ceil((range.end - range.start) / step));
  const groups = new Map<number, { requests: number; sources: Set<number>; bins: { requests: number; sources: Set<number> }[] }>();
  const routes = new Set<number>();
  const sources = new Set<number>();
  const methods = new Set<string>();
  const hours: Hour[] = [];
  let requests = 0;
  let unattributed = 0;
  for (const hour of capture.hours) {
    if (hour.first < range.start || hour.first >= range.end) continue;
    if (keep && (hour.source === null || !keep[hour.source])) continue;
    hours.push(hour);
    const route = capture.routes[hour.route];
    routes.add(hour.route);
    methods.add(route.method);
    let group = groups.get(route.family);
    if (!group) {
      group = { requests: 0, sources: new Set(), bins: Array.from({ length: count }, () => ({ requests: 0, sources: new Set<number>() })) };
      groups.set(route.family, group);
    }
    const bin = group.bins[Math.floor((hour.first - range.start) / step)];
    requests += hour.requests;
    group.requests += hour.requests;
    bin.requests += hour.requests;
    if (hour.source === null) unattributed += hour.requests;
    else {
      bin.sources.add(hour.source);
      group.sources.add(hour.source);
      sources.add(hour.source);
    }
  }
  const lanes = Array.from(groups, ([family, group]) => ({
    family, requests: group.requests, sources: group.sources.size,
    bins: group.bins.map((bin) => ({ requests: bin.requests, sources: bin.sources.size })),
  })).sort((a, b) => b.requests - a.requests || FAMILIES[a.family].localeCompare(FAMILIES[b.family]));
  return { range, step, count, lanes, hours, requests, unattributed, routes: routes.size, sources: sources.size, methods: [...methods].sort() };
}

export type By = 'route' | 'source';
export type RankSort = 'requests' | 'peers' | 'last';
export interface RouteFilters { query?: string; method?: string; family?: number; route?: number; source?: number }

export function filterHours(capture: Capture, hours: Hour[], filters: RouteFilters) {
  const query = filters.query?.trim().toLowerCase();
  return hours.filter((hour) => {
    const route = capture.routes[hour.route];
    return (filters.family === undefined || route.family === filters.family)
      && (!filters.method || route.method === filters.method)
      && (filters.route === undefined || hour.route === filters.route)
      && (filters.source === undefined || hour.source === filters.source)
      && (!query || route.target.toLowerCase().includes(query)
        || (hour.source !== null && capture.sources[hour.source].ipAddress.toLowerCase().includes(query)));
  });
}

export interface Group { id: number; requests: number; peers: number; first: number; last: number; hours: Hour[] }

export function rank(hours: Hour[], by: By, sort: RankSort, descending = true): Group[] {
  const groups = new Map<number, Group & { seen: Set<number> }>();
  for (const hour of hours) {
    const id = hour[by];
    if (id === null) continue;
    let row = groups.get(id);
    if (!row) {
      row = { id, requests: 0, peers: 0, first: hour.first, last: hour.last, hours: [], seen: new Set() };
      groups.set(id, row);
    }
    row.hours.push(hour);
    row.requests += hour.requests;
    row.first = Math.min(row.first, hour.first);
    row.last = Math.max(row.last, hour.last);
    const peer = by === 'route' ? hour.source : hour.route;
    if (peer !== null) row.seen.add(peer);
    row.peers = row.seen.size;
  }
  const direction = descending ? -1 : 1;
  return [...groups.values()].sort((a, b) => direction * (a[sort] - b[sort]) || b.requests - a.requests || a.id - b.id);
}
