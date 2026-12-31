export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export interface Range { start: number; end: number }
export interface Route { method: string; target: string; family: string }
export interface Source { hostId: string; ipAddress: string }
interface Counts { requests: number; sources: number }
interface Sample { route: number; source: number | null; requests: number }
export interface Hour extends Sample { first: number; last: number }

export interface Payload {
    window: { from: string | null; before: string | null };
    loadedAt: string;
    routes: Route[];
    sources: Source[];
    hours: (Sample & { firstSeen: string; lastSeen: string })[];
}

export interface Capture {
    loadedAt: string;
    range: Range;
    routes: Route[];
    sources: Source[];
    hours: Hour[];
}

export interface Family extends Counts {
    name: string;
    bins: Counts[];
}

export interface Terrain extends Counts {
    range: Range;
    step: number;
    count: number;
    families: Family[];
    routes: number;
    methods: string[];
    unattributed: number;
    hours: Hour[];
}

// SQL's GETDATE() has no offset. Use UTC arithmetic as a fixed wall clock, even across DST.
export function clock(value: string): number {
    const timestamp = Date.parse(value + "Z");
    if (!Number.isFinite(timestamp)) throw new Error(`Invalid database time: ${value}`);
    return timestamp;
}

export function prepare({ window, loadedAt, routes, sources, hours }: Payload): Capture {
    let first = Infinity;
    let last = -Infinity;
    const records = hours.map(({ route, source, requests, firstSeen, lastSeen }) => {
        if (!routes[route] || (source !== null && !sources[source]) || !Number.isSafeInteger(requests) || requests < 1)
            throw new Error("The traffic snapshot contains an invalid route, source, or request count.");
        const start = clock(firstSeen);
        const end = clock(lastSeen);
        first = Math.min(first, start);
        last = Math.max(last, end);
        return { route, source, requests, first: start, last: end };
    });
    const start = window.from ? clock(window.from) : records.length ? Math.floor(first / DAY) * DAY : 0;
    const end = window.before ? clock(window.before) : records.length ? (Math.floor(last / DAY) + 1) * DAY : 0;
    return { range: { start, end }, loadedAt, routes, sources, hours: records };
}

function binSize(span: number) {
    const target = span / 120;
    const hours = [1, 2, 3, 6, 12, 24].find(size => size * HOUR >= target);
    return hours ? hours * HOUR : Math.ceil(target / DAY) * DAY;
}

export function zoom(plot: Terrain, a: number, b: number): Range {
    return {
        start: plot.range.start + Math.min(a, b) * plot.step,
        end: Math.min(plot.range.end, plot.range.start + (Math.max(a, b) + 1) * plot.step)
    };
}

export function terrain(capture: Capture, range = capture.range): Terrain {
    const span = range.end - range.start;
    const step = binSize(span);
    const count = Math.ceil(span / step);
    const groups = new Map<string, {
        requests: number;
        sources: Set<number>;
        bins: { requests: number; sources: Set<number> }[];
    }>();
    const routes = new Set<number>();
    const sources = new Set<number>();
    const methods = new Set<string>();
    const hours: Hour[] = [];
    let requests = 0;
    let unattributed = 0;
    for (const hour of capture.hours) {
        if (hour.first < range.start || hour.first >= range.end) continue;
        hours.push(hour);
        const route = capture.routes[hour.route];
        routes.add(hour.route);
        methods.add(route.method);
        let group = groups.get(route.family);
        if (!group) {
            group = {
                requests: 0, sources: new Set(),
                bins: Array.from({ length: count }, () => ({ requests: 0, sources: new Set<number>() }))
            };
            groups.set(route.family, group);
        }
        const bin = group.bins[Math.floor((hour.first - range.start) / step)];
        requests += hour.requests;
        group.requests += hour.requests;
        bin.requests += hour.requests;
        if (hour.source === null) {
            unattributed += hour.requests;
        } else {
            bin.sources.add(hour.source);
            group.sources.add(hour.source);
            sources.add(hour.source);
        }
    }
    const families = Array.from(groups, ([name, group]) => ({
        name, requests: group.requests, sources: group.sources.size,
        bins: group.bins.map(bin => ({ requests: bin.requests, sources: bin.sources.size }))
    })).sort((a, b) => b.requests - a.requests || a.name.localeCompare(b.name));
    return {
        range, step, count, families, hours, requests, unattributed, routes: routes.size,
        sources: sources.size, methods: [...methods].sort()
    };
}

export type Dimension = "route" | "source";
export type Sort = "requests" | "peers" | "last";
export interface Filters {
    query?: string;
    method?: string;
    family?: string;
    route?: number;
    source?: number;
}

export function filterHours(capture: Capture, hours: Hour[], filters: Filters) {
    const query = filters.query?.trim().toLowerCase();
    return hours.filter(hour => {
        const route = capture.routes[hour.route];
        return (!filters.family || route.family === filters.family)
            && (!filters.method || route.method === filters.method)
            && (filters.route === undefined || hour.route === filters.route)
            && (filters.source === undefined || hour.source === filters.source)
            && (!query || route.target.toLowerCase().includes(query)
                || (hour.source !== null && capture.sources[hour.source].ipAddress.toLowerCase().includes(query)));
    });
}

export interface Group {
    id: number;
    requests: number;
    peers: number;
    first: number;
    last: number;
    hours: Hour[];
}

export function rank(hours: Hour[], by: Dimension, sort: Sort, descending = true): Group[] {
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
        const peer = by === "route" ? hour.source : hour.route;
        if (peer !== null) row.seen.add(peer);
        row.peers = row.seen.size;
    }
    const direction = descending ? -1 : 1;
    return [...groups.values()].sort((a, b) => direction * (a[sort] - b[sort]) || b.requests - a.requests || a.id - b.id);
}
