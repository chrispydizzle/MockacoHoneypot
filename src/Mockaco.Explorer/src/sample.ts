import type {
  ActivityGrid, CleanupPreview, GeoGrid, HostAttack, IntelligenceCollection, IntelligenceHost, PayloadCollection,
  RequestBody, SimilarSource, Snapshot, SourceDetail, Surface, Timeline, TrafficPayload,
} from './api';

// A made-up capture. One list of events feeds every endpoint, so counts agree from view to view.
// Addresses come from 198.18.0.0/15, a range reserved for benchmarks, and never belong to a real host.

const DAY = 86_400_000;
const LOST = 14;
const LAST = Date.UTC(2026, 11, 18) / DAY;
const FIRST = LAST - 215;
const GAP: [number, number] = [LAST - 150, LAST - 112];

let seed = 20261218;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (n: number) => Math.floor(random() * n);
function weighted<T>(items: readonly T[], weight: (item: T) => number): T {
  let r = random() * items.reduce((sum, item) => sum + weight(item), 0);
  for (const item of items) if ((r -= weight(item)) <= 0) return item;
  return items[items.length - 1];
}

type RouteDef = [method: string, target: string, family: string];
interface Playbook { routes: RouteDef[]; weight: number; from: number; to: number; volume: number; x: number; y: number }

const R: Record<string, RouteDef> = {
  root: ['GET', '/', 'Site discovery'], robots: ['GET', '/robots.txt', 'Site discovery'], icon: ['GET', '/favicon.ico', 'Site discovery'],
  env: ['GET', '/.env', 'Secrets & config'], envprod: ['GET', '/.env.production', 'Secrets & config'], git: ['GET', '/.git/config', 'Secrets & config'],
  aws: ['GET', '/.aws/credentials', 'Secrets & config'], cfg: ['GET', '/config.json', 'Secrets & config'],
  wp: ['GET', '/wp-login.php', 'WordPress'], wppost: ['POST', '/wp-login.php', 'WordPress'], xmlrpc: ['POST', '/xmlrpc.php', 'WordPress'],
  manifest: ['GET', '/wp-includes/wlwmanifest.xml', 'WordPress'],
  boa: ['POST', '/boaform/admin/formLogin', 'Device interfaces'], hnap: ['GET', '/HNAP1', 'Device interfaces'], gpon: ['POST', '/GponForm/diag_Form', 'Device interfaces'],
  login: ['GET', '/login', 'Authentication'], loginpost: ['POST', '/login', 'Authentication'],
  geo: ['GET', '/geoserver/web/', 'Other paths'], sdk: ['PUT', '/SDK/webLanguage', 'Other paths'], news: ['GET', '/news', 'Other paths'],
  act: ['GET', '/actuator/health', 'APIs & applications'], gql: ['POST', '/graphql', 'APIs & applications'], solr: ['GET', '/solr/admin/info/system', 'APIs & applications'],
  jenkins: ['POST', '/jenkins/cli', 'APIs & applications'],
  unit: ['POST', '/vendor/phpunit/phpunit/src/Util/PHP/eval-stdin.php', 'PHP endpoints'], info: ['GET', '/phpinfo.php', 'PHP endpoints'],
  pma: ['GET', '/phpmyadmin/', 'Control panels'], admin: ['GET', '/admin/', 'Control panels'], cp: ['GET', '/cgi-sys/defaultwebpage.cgi', 'Control panels'],
  connect: ['CONNECT', 'example.com:443', 'Other paths'],
};
const P = (keys: string, weight: number, from: number, to: number, volume: number, x: number, y: number): Playbook =>
  ({ routes: keys.split(' ').map((k) => R[k]), weight, from: FIRST + from, to: FIRST + to, volume, x, y });
const PLAYBOOKS: Playbook[] = [
  P('root', 42, 0, 215, 2, -0.55, -0.08), P('root icon', 9, 0, 215, 3, -0.42, 0.1), P('root robots', 5, 0, 215, 2, -0.38, -0.24),
  P('env', 7, 0, 215, 4, 0.52, 0.42), P('env git', 5, 120, 215, 6, 0.44, 0.52), P('env envprod aws cfg', 3, 170, 215, 24, 0.66, 0.36),
  P('wp', 4, 0, 215, 5, 0.18, -0.5), P('wp wppost xmlrpc manifest', 2.4, 140, 208, 60, 0.3, -0.58), P('boa', 5, 0, 190, 2, -0.12, 0.6),
  P('hnap root', 3, 0, 130, 3, -0.3, 0.48), P('gpon', 2, 150, 215, 2, -0.2, 0.7), P('login loginpost', 2.5, 0, 215, 30, 0.02, -0.25),
  P('act', 3, 60, 215, 5, 0.6, -0.12), P('gql act solr', 1.4, 190, 215, 14, 0.72, -0.2), P('jenkins', 0.8, 160, 215, 6, 0.78, 0.02),
  P('unit', 2.6, 0, 215, 3, 0.34, 0.08), P('unit info pma', 1.4, 100, 215, 12, 0.4, -0.05), P('pma admin', 1.6, 0, 215, 8, 0.24, 0.24),
  P('cp', 1.1, 0, 120, 2, 0.12, 0.34), P('geo', 2, 150, 215, 2, -0.02, 0.18), P('sdk', 1.8, 90, 215, 1, -0.06, 0.3),
  P('connect', 1.4, 0, 215, 3, -0.7, 0.3), P('news root', 1, 0, 215, 4, -0.28, -0.4),
  P('manifest info', 0.6, 209, 215, 9, 0.1, -0.36), P('envprod jenkins', 0.4, 211, 215, 12, 0.56, 0.16), P('robots admin', 0.3, 212, 215, 3, 0, 0.44),
];

const PLACES: [cc: string, country: string, city: string, lat: number, lon: number, weight: number][] = [
  ['US', 'United States', 'North Bergen', 40.8, -74.02, 14], ['US', 'United States', 'Santa Clara', 37.35, -121.95, 12], ['US', 'United States', 'Ashburn', 39.04, -77.49, 9],
  ['DE', 'Germany', 'Frankfurt am Main', 50.11, 8.68, 9], ['GB', 'United Kingdom', 'London', 51.51, -0.13, 8], ['NL', 'Netherlands', 'Amsterdam', 52.37, 4.9, 7],
  ['SG', 'Singapore', 'Singapore', 1.29, 103.85, 6], ['IN', 'India', 'Bengaluru', 12.97, 77.59, 5], ['CN', 'China', 'Shenzhen', 22.55, 114.07, 5], ['HK', 'Hong Kong', 'Hong Kong', 22.32, 114.17, 4],
  ['BR', 'Brazil', 'São Paulo', -23.55, -46.63, 4], ['FR', 'France', 'Paris', 48.86, 2.35, 3], ['JP', 'Japan', 'Tokyo', 35.68, 139.69, 3], ['KR', 'South Korea', 'Seoul', 37.57, 126.98, 3],
  ['CA', 'Canada', 'Toronto', 43.65, -79.38, 2], ['AU', 'Australia', 'Sydney', -33.87, 151.21, 2], ['VN', 'Vietnam', 'Hanoi', 21.03, 105.85, 2], ['ZA', 'South Africa', 'Johannesburg', -26.2, 28.05, 1],
];
const ORGS: [org: string, asn: string, weight: number][] = [
  ['Example Cloud A', 'AS64496', 24], ['Example Cloud B', 'AS64497', 15], ['Example Scanner Co', 'AS64498', 9], ['Example Hosting', 'AS64499', 8],
  ['Example Telecom', 'AS64500', 7], ['Example Broadband', 'AS64501', 6], ['Example VPS', 'AS64502', 6], ['Example University', 'AS64503', 2],
];
const SERVICES: [name: string, port: number, weight: number][] = [
  ['ssh', 22, 60], ['http', 80, 44], ['https', 443, 30], ['http-simple-new', 8080, 16], ['rdp', 3389, 9], ['ftp', 21, 8], ['smtp', 25, 7],
  ['mysql', 3306, 6], ['telnet', 23, 6], ['tcpwrapped', 111, 6], ['redis', 6379, 3], ['ntp', 123, 5], ['dns-udp', 53, 4], ['portmap', 111, 4], ['postgresql', 5432, 2],
];
const CVES: [id: string, cvss: number | null, summary: string][] = [
  ['CVE-2024-6387', 8.1, 'A signal handler race condition in the OpenSSH server.'], ['CVE-2023-44487', 7.5, 'HTTP/2 lets a client reset many streams quickly and exhaust the server.'],
  ['CVE-2021-41773', 9.8, 'Path traversal in Apache HTTP Server 2.4.49.'], ['CVE-2023-38408', 9.8, 'Unsafe search path in the ssh-agent PKCS#11 feature.'],
  ['CVE-2020-15778', 7.8, 'Command injection in the OpenSSH scp client.'], ['CVE-2023-48795', 5.9, 'The Terrapin prefix truncation attack on the SSH transport.'],
  ['CVE-2021-23017', 7.7, 'An off-by-one error in the nginx resolver.'], ['CVE-2016-20012', 5.3, 'OpenSSH can confirm that a user and key pair is known.'], ['CVE-2007-2768', null, ''],
];
const HOSTS = ['honeypot.example', '192.0.2.10', 'www.honeypot.example', 'localhost'];
const BODIES: Record<string, [type: string | null, body: string]> = {
  '/wp-login.php': ['application/x-www-form-urlencoded', 'log=admin&pwd=sample-password&wp-submit=Log+In&testcookie=1'],
  '/xmlrpc.php': ['text/xml', '<?xml version="1.0"?><methodCall><methodName>system.listMethods</methodName><params></params></methodCall>'],
  '/boaform/admin/formLogin': ['application/x-www-form-urlencoded', 'username=user&psd=sample'],
  '/GponForm/diag_Form': [null, 'XWebPageName=diag&diag_action=ping&wan_conlist=0&dest_host=sample&ipv=0'],
  '/login': ['application/json', '{"username":"admin","password":"sample-password","remember":true}'],
  '/graphql': ['application/json', '{"query":"query { __schema { queryType { name } } }"}'],
  '/vendor/phpunit/phpunit/src/Util/PHP/eval-stdin.php': ['text/plain', '<?php echo "sample probe"; ?>'],
  '/jenkins/cli': ['application/octet-stream', '\x00\x00\x00\x06\x00\x00\x04help\x00\x00\x00\x07\x02\x00\x05UTF-8\x00\x00\x00\x07\x01\x00\x05en_US\x00\x00\x00\x00\x03'],
  '/SDK/webLanguage': ['application/xml', '<?xml version="1.0" encoding="UTF-8"?><language>sample</language>'],
};

interface Event { host: number; day: number; hour: number; route: RouteDef; count: number; at: number }
interface Host {
  id: number; ip: string; book: number; events: Event[]; requests: number; services: [string, number][];
  place: (typeof PLACES)[number] | null; org: (typeof ORGS)[number] | null; cves: (typeof CVES)[number][]; tags: string[];
}

function build(count: number) {
  const hosts: Host[] = [];
  const events: Event[] = [];
  for (let i = 0; i < count; i++) {
    const book = weighted(PLAYBOOKS, (p) => p.weight);
    const profiled = random() < 0.36;
    const place = profiled ? weighted(PLACES, (p) => p[5]) : null;
    const services = SERVICES.filter((s) => random() < (s[2] / 100) * (random() < 0.55 ? 1 : 0.15)).map(([name, port]): [string, number] => [name, port]);
    const host: Host = {
      id: 1000 + i, ip: `198.${18 + ((i >> 16) & 1)}.${(i >> 8) & 255}.${i & 255}`, book: PLAYBOOKS.indexOf(book), events: [], requests: 0, services,
      place, org: profiled ? weighted(ORGS, (o) => o[2]) : null, cves: profiled && random() < 0.21 ? CVES.filter(() => random() < 0.4) : [],
      tags: profiled ? ['cloud', 'scanner', 'self-signed', 'vpn'].filter((_, k) => random() < [0.5, 0.2, 0.15, 0.03][k]) : [],
    };
    const visits = 1 + Math.floor(-Math.log(1 - random()) * 1.6);
    // Traffic builds toward the end of the capture. A first visit never lands in the idle gap.
    let day = book.from + Math.floor(Math.sqrt(random()) * (book.to - book.from + 1));
    if (day >= GAP[0] && day <= GAP[1]) day = GAP[1] + 1 + int(12);
    for (let v = 0; v < visits; v++) {
      if (day >= GAP[0] && day <= GAP[1]) day = GAP[1] + 1 + int(12);
      if (day > LAST) break;
      const hour = Math.floor((random() < 0.35 ? 2 + random() * 5 : random() * 24)) % 24;
      for (const route of book.routes) {
        const burst = random() < 0.004 ? 40 + int(200) : 1;
        const n = Math.max(1, Math.round(-Math.log(1 - random()) * book.volume / book.routes.length)) * burst;
        const event: Event = { host: i, day, hour, route, count: n, at: day * DAY + hour * 3_600_000 + int(3000) * 1000 };
        host.events.push(event);
        host.requests += n;
        events.push(event);
      }
      day += 1 + int(9);
    }
    hosts.push(host);
  }
  events.sort((a, b) => a.at - b.at);
  return { hosts, events };
}

const size = Math.min(60_000, Math.max(50, Number(new URLSearchParams(globalThis.location?.search).get('sample')) || 3000));
const { hosts, events } = build(size);
const now = '2026-12-19T01:00:00Z';
const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 19);
const last = (e: Event) => Math.min(e.at + (e.count - 1) * 1000, (Math.floor(e.at / 3_600_000) + 1) * 3_600_000 - 1000);
const byId = (id: number) => hosts[id - 1000];
const label = (routes: RouteDef[]) => {
  const keys = routes.map(([m, t]) => `${m} ${t}`).sort();
  return keys.slice(0, 2).join(' + ') + (keys.length > 2 ? ` + ${keys.length - 2} more` : '');
};
function families(h: Host): [string, number][] {
  const totals = new Map<string, number>();
  for (const e of h.events) totals.set(e.route[2], (totals.get(e.route[2]) ?? 0) + e.count);
  return [...totals].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

function snapshot(): Snapshot {
  return {
    sources: hosts.map((h) => {
      const at = h.events.map((e) => e.at);
      const fam = families(h);
      const book = PLAYBOOKS[h.book];
      return {
        hostId: h.id, ipAddress: h.ip, requests: h.requests, firstSeen: stamp(Math.min(...at)), lastSeen: stamp(Math.max(...h.events.map(last))),
        dominantFamily: fam[0][0], families: fam.map((f) => f[0]).sort(), services: h.services.map((s) => s[0]), pathCount: book.routes.length,
        fingerprint: `SAMPLE${String(h.book).padStart(3, '0')}`, fingerprintLabel: label(book.routes), x: book.x, y: book.y,
      };
    }),
    requestCount: events.reduce((sum, e) => sum + e.count, 0), firstSeen: stamp(events[0].at), lastSeen: stamp(last(events[events.length - 1])),
    explainedVariance: 0.31, loadedAt: now, unattributedRequests: LOST,
  };
}

function activity(): ActivityGrid {
  const cells = new Map<string, [number, number, number, number]>();
  for (const e of events) {
    const key = `${e.host}:${e.day}:${e.hour}`;
    const cell = cells.get(key);
    if (cell) cell[3] += e.count;
    else cells.set(key, [1000 + e.host, e.day, e.hour, e.count]);
  }
  const rows = [...cells.values()];
  return { hosts: rows.map((r) => r[0]), days: rows.map((r) => r[1]), hours: rows.map((r) => r[2]), counts: rows.map((r) => r[3]), loadedAt: now };
}

function geo(): GeoGrid {
  const rows = hosts.filter((h) => h.place);
  return {
    hosts: rows.map((h) => h.id), lat: rows.map((h) => h.place![3]), lon: rows.map((h) => h.place![4]), countryCode: rows.map((h) => h.place![0]),
    country: rows.map((h) => h.place![1]), city: rows.map((h) => h.place![2]), org: rows.map((h) => h.org![0]), asn: rows.map((h) => h.org![1]),
    cves: rows.map((h) => h.cves.length), tags: rows.map((h) => h.tags.join(',') || null), loadedAt: now,
  };
}

function traffic(q: URLSearchParams): TrafficPayload {
  const end = LAST + 1;
  const day = (k: string) => (q.get(k) ? Date.parse(q.get(k)!) / DAY : null);
  const from = q.get('days') ? end - Number(q.get('days')) : day('from');
  const before = q.get('days') ? end : day('before');
  const routes: TrafficPayload['routes'] = [];
  const sources: TrafficPayload['sources'] = [];
  const routeAt = new Map<RouteDef, number>();
  const sourceAt = new Map<number, number>();
  const hours: TrafficPayload['hours'] = [];
  for (const e of events) {
    if ((from !== null && e.day < from) || (before !== null && e.day >= before)) continue;
    if (!routeAt.has(e.route)) routeAt.set(e.route, routes.push({ method: e.route[0], target: e.route[1], family: e.route[2] }) - 1);
    if (!sourceAt.has(e.host)) sourceAt.set(e.host, sources.push({ hostId: String(1000 + e.host), ipAddress: hosts[e.host].ip }) - 1);
    hours.push({ route: routeAt.get(e.route)!, source: sourceAt.get(e.host)!, requests: e.count, firstSeen: stamp(e.at), lastSeen: stamp(last(e)) });
  }
  // A few requests whose host record is gone, as real captures have.
  const lost = LAST - 40;
  if ((from === null || lost >= from) && (before === null || lost < before)) {
    const route = routes.push({ method: 'HEAD', target: '/', family: 'Site discovery' }) - 1;
    hours.push({ route, source: null, requests: LOST, firstSeen: stamp(lost * DAY), lastSeen: stamp(lost * DAY + 60_000) });
  }
  const iso = (d: number | null) => (d === null ? null : stamp(d * DAY));
  return { window: { from: iso(from), before: iso(before) }, loadedAt: now, routes, sources, hours };
}

const providers = (h: Host) => [
  { hostJobId: h.id * 10 + 1, provider: 'Shodan', state: 1, statusCode: h.place ? 200 : 404 },
  { hostJobId: h.id * 10, provider: 'Nmap', state: h.id % 37 === 0 ? 3 : 1, statusCode: null },
];

function source(id: number): SourceDetail {
  const h = byId(id);
  if (!h) throw new Error('Source not found.');
  const at = h.events[h.events.length - 1].at;
  const paths = new Map<RouteDef, SourceDetail['paths'][number]>();
  for (const e of h.events) {
    const p = paths.get(e.route);
    if (p) { p.count += e.count; p.lastSeen = stamp(last(e)); }
    else paths.set(e.route, { method: e.route[0], target: e.route[1], count: e.count, firstSeen: stamp(e.at), lastSeen: stamp(last(e)) });
  }
  const all = requestsOf(h);
  return {
    hostId: id, ipAddress: h.ip, hostnames: h.place ? [`host-${id}.example.net`] : [],
    services: h.services.map(([name, port]) => ({
      portNumber: port, detail: `tcp ${name}\nSample banner for port ${port}`, hostJobId: id * 10, jobUpdatedAt: stamp(at + DAY), provider: 'Nmap', observedAtUtc: null, retrievedAtUtc: null,
    })),
    jobs: providers(h).map((j) => ({
      ...j, updatedAt: stamp(at + DAY), lastError: j.state === 3 ? 'Nmap timed out after 300 seconds.' : null, retrievedAtUtc: j.provider === 'Shodan' ? `${stamp(at + DAY)}Z` : null,
    })),
    paths: [...paths.values()].sort((a, b) => b.count - a.count), requests: all.slice(0, 100), nextCursor: all.length > 100 ? all[99].requestId : null,
  };
}

/** Newest first. An id encodes its event and position, so a body can be looked up from the id alone. */
const eventIndex = new Map(events.map((e, i) => [e, i]));
function requestsOf(h: Host) {
  const out: SourceDetail['requests'] = [];
  for (const e of [...h.events].sort((a, b) => b.at - a.at)) {
    for (let k = Math.min(e.count, 60) - 1; k >= 0; k--) out.push(requestOf(e, k));
  }
  return out.sort((a, b) => b.requestId - a.requestId);
}
function requestOf(e: Event, k: number) {
  const body = e.route[0] === 'POST' || e.route[0] === 'PUT' ? BODIES[e.route[1]] : undefined;
  return {
    requestId: (eventIndex.get(e)! + 1) * 100 + k, method: e.route[0], target: e.route[1], queryString: null, targetHost: HOSTS[(e.host + k) % HOSTS.length],
    createdDate: stamp(Math.min(e.at + k * 1000, last(e))), contentType: body?.[0] ?? null, bodyLength: body?.[1].length ?? 0,
  };
}

function shodan(id: number) {
  const h = byId(id);
  if (!h?.place) return { error: 'No information available for that IP.' };
  return {
    ip_str: h.ip, org: h.org![0], isp: h.org![0], asn: h.org![1], country_name: h.place[1], country_code: h.place[0], city: h.place[2], latitude: h.place[3], longitude: h.place[4],
    os: h.id % 3 ? 'Linux' : null, last_update: '2026-12-17T08:12:00.000000', hostnames: [`host-${id}.example.net`], domains: ['example.net'], tags: h.tags, vulns: h.cves.map((c) => c[0]),
    data: h.services.map(([name, port], i) => ({
      port, transport: 'tcp', product: name === 'ssh' ? 'OpenSSH' : name === 'http' ? 'nginx' : undefined, version: name === 'ssh' ? '8.9p1' : undefined, timestamp: '2026-12-17T08:12:00.000000',
      data: `Sample ${name} banner`, _shodan: { module: name }, http: name === 'http' ? { title: 'Welcome', server: 'nginx' } : undefined,
      vulns: i === 0 ? Object.fromEntries(h.cves.map((c) => [c[0], { cvss: c[1], summary: c[2], verified: false }])) : undefined,
    })),
  };
}

function neighbors(id: number): SimilarSource[] {
  const h = byId(id);
  if (!h) return [];
  const mine = new Set(PLAYBOOKS[h.book].routes);
  return hosts.filter((o) => o !== h).map((o) => {
    const theirs = PLAYBOOKS[o.book].routes;
    const shared = theirs.filter((r) => mine.has(r));
    const spread = 1 - Math.abs(Math.log(h.requests) - Math.log(o.requests)) / 60;
    return { hostId: o.id, ipAddress: o.ip, similarity: (shared.length / Math.sqrt(mine.size * theirs.length)) * spread, sharedPaths: shared.map(([m, t]) => `${m} ${t}`) };
  }).filter((n) => n.similarity > 0).sort((a, b) => b.similarity - a.similarity).slice(0, 10);
}

function groupTotals<K>(key: (e: Event) => K) {
  const map = new Map<K, { requests: number; hosts: Set<number>; bodies: number }>();
  for (const e of events) {
    const k = key(e);
    let g = map.get(k);
    if (!g) map.set(k, (g = { requests: 0, hosts: new Set(), bodies: 0 }));
    g.requests += e.count;
    g.hosts.add(e.host);
    if (e.route[0] !== 'GET' && BODIES[e.route[1]]) g.bodies += e.count;
  }
  return [...map].sort((a, b) => b[1].requests - a[1].requests);
}

function timeline(): Timeline {
  const coverage = (index: number) => {
    const jobs = hosts.map((h) => providers(h)[index]);
    const n = (s: number) => jobs.filter((j) => j.state === s).length;
    return { provider: jobs[0].provider, pending: n(0), completed: n(1), running: n(2), failed: n(3), evidenceRecords: index === 0 ? jobs.length : 0 };
  };
  return {
    methods: groupTotals((e) => e.route[0]).map(([method, g]) => ({ method, requests: g.requests, uniqueHosts: g.hosts.size, bodyRequests: g.bodies })),
    targetHosts: groupTotals((e) => HOSTS[e.host % HOSTS.length]).map(([targetHost, g]) => ({ targetHost, requests: g.requests, uniqueHosts: g.hosts.size })),
    providers: [coverage(0), coverage(1)], loadedAt: now,
  };
}

function surface(): Surface {
  const vulnerabilities = CVES.map(([cveId, maxCvss, summary]) => {
    const with_ = hosts.filter((h) => h.cves.some((c) => c[0] === cveId));
    return { cveId, maxCvss, summary: summary || null, hostCount: with_.length, verifiedHosts: 0, sampleHostIds: with_.slice(0, 5).map((h) => h.id) };
  }).sort((a, b) => b.hostCount - a.hostCount);
  const band = (key: string, text: string, test: (n: number | null) => boolean) => {
    const v = vulnerabilities.filter((x) => test(x.maxCvss));
    return { key, label: text, distinctCves: v.length, hostAssociations: v.reduce((sum, x) => sum + x.hostCount, 0) };
  };
  const ports = new Map<number, { name: string; n: number; shodan: number }>();
  for (const h of hosts) for (const [name, port] of h.services) {
    const p = ports.get(port) ?? { name, n: 0, shodan: 0 };
    p.n++;
    if (h.place) p.shodan++;
    ports.set(port, p);
  }
  return {
    ports: [...ports].map(([portNumber, p]) => ({ portNumber, distinctHosts: p.n, observations: p.n + p.shodan, nmapObservations: p.n, shodanObservations: p.shodan, topService: p.name })).sort((a, b) => b.distinctHosts - a.distinctHosts),
    vulnerabilities,
    cvssBands: [
      band('critical', 'Critical (9.0+)', (n) => n !== null && n >= 9), band('high', 'High (7.0-8.9)', (n) => n !== null && n >= 7 && n < 9),
      band('medium', 'Medium (4.0-6.9)', (n) => n !== null && n >= 4 && n < 7), band('low', 'Low (< 4.0)', (n) => n !== null && n < 4), band('unscored', 'Unscored', (n) => n === null),
    ],
    attacks: { available: false, totalAttacks: 0, distinctHosts: 0, succeeded: 0, failed: 0, findingsCount: 0, recentAttacks: [] }, loadedAt: now,
  };
}

const bodyText = (target: string) => BODIES[target]?.[1] ?? '';
const encoding = (text: string) => (!text ? 'empty' : text.includes('\x00') ? 'binary' : 'utf-8');
let newest: { e: Event; k: number }[] | null = null;

function payloads(q: URLSearchParams): PayloadCollection {
  newest ??= [...events].reverse().flatMap((e) => Array.from({ length: Math.min(e.count, 3) }, (_, i) => ({ e, k: 2 - i })).filter(({ k }) => k < e.count));
  const text = (q.get('query') ?? '').toLowerCase();
  const method = q.get('method') ?? 'all';
  const type = q.get('contentType') ?? 'all';
  const bodies = q.get('bodiesOnly') !== 'false';
  const rows = newest.map(({ e, k }) => ({ host: hosts[e.host], r: requestOf(e, k) })).filter(({ host, r }) =>
    (!bodies || r.bodyLength > 0) && (method === 'all' || r.method === method) && (type === 'all' || (r.contentType ?? '(no content-type)') === type)
    && (!text || r.target.toLowerCase().includes(text) || host.ip.includes(text) || r.targetHost.includes(text)));
  const page = Math.min(Number(q.get('page')) || 0, Math.max(0, Math.ceil(rows.length / 40) - 1));
  const count = (key: (r: (typeof rows)[number]['r']) => string) => {
    const m = new Map<string, number>();
    for (const { r } of rows) m.set(key(r), (m.get(key(r)) ?? 0) + 1);
    return [...m].map(([name, n]) => ({ name, hosts: n })).sort((a, b) => b.hosts - a.hosts);
  };
  return {
    items: rows.slice(page * 40, page * 40 + 40).map(({ host, r }) => ({
      ...r, hostId: host.id, ipAddress: host.ip, encodingGuess: encoding(r.bodyLength ? bodyText(r.target) : ''), preview: r.bodyLength ? bodyText(r.target).replace(/[^\x20-\x7e]/g, '.') : '',
    })),
    methods: count((r) => r.method), contentTypes: count((r) => r.contentType ?? '(no content-type)'), total: rows.length, page, pageSize: 40, loadedAt: now,
  };
}

function body(id: number): RequestBody {
  const e = events[Math.floor(id / 100) - 1];
  if (!e) throw new Error('Request not found.');
  const r = requestOf(e, id % 100);
  const text = r.bodyLength ? bodyText(r.target) : '';
  const guess = encoding(text);
  return { ...r, hostId: 1000 + e.host, ipAddress: hosts[e.host].ip, encodingGuess: guess, decodedText: guess === 'utf-8' ? text : null, base64: btoa(text) };
}

function inventory(q: URLSearchParams): IntelligenceCollection {
  const text = (q.get('query') ?? '').toLowerCase();
  const status = q.get('status') ?? 'all';
  const row = (h: Host): IntelligenceHost => ({
    hostId: h.id, ipAddress: h.ip, requests: h.requests, lastSeen: stamp(Math.max(...h.events.map(last))), portCount: new Set(h.services.map((s) => s[1])).size,
    organization: h.org?.[0] ?? null, isp: h.org?.[0] ?? null, asn: h.org?.[1] ?? null, country: h.place?.[1] ?? null, city: h.place?.[2] ?? null, operatingSystem: null,
    cveCount: h.cves.length, statusCode: h.place ? 200 : 404, shodanState: 1, retrievedAtUtc: now, observedAtUtc: null,
  });
  const match = hosts.filter((h) => {
    if (status === 'available' && !h.place) return false;
    if (status === 'no-data' && h.place) return false;
    if (status === 'cves' && !h.cves.length) return false;
    if (status === 'services' && !h.services.length) return false;
    if (['unqueried', 'pending', 'failed'].includes(status)) return false;
    return !text || [h.ip, h.org?.[0], h.org?.[1], h.place?.[1], h.place?.[2], `host-${h.id}.example.net`, ...h.cves.map((c) => c[0])].some((v) => v?.toLowerCase().includes(text));
  }).map(row);
  const sort = q.get('sort');
  match.sort((a, b) => (sort === 'requests' ? b.requests - a.requests : sort === 'ports' ? b.portCount - a.portCount : sort === 'cves' ? b.cveCount - a.cveCount : b.lastSeen! < a.lastSeen! ? -1 : 1));
  const page = Math.min(Number(q.get('page')) || 0, Math.max(0, Math.ceil(match.length / 50) - 1));
  const profiled = hosts.filter((h) => h.place).length;
  return {
    summary: {
      totalHosts: hosts.length, totalRequests: events.reduce((sum, e) => sum + e.count, 0), serviceObservations: hosts.reduce((sum, h) => sum + h.services.length, 0), shodanAvailable: profiled,
      shodanNoData: hosts.length - profiled, hostsWithCves: hosts.filter((h) => h.cves.length).length, nmapCompleted: hosts.length, shodanPending: 0, shodanRunning: 0, shodanFailed: 0,
    },
    countries: [], organizations: [], hosts: match.slice(page * 50, page * 50 + 50), total: match.length, page, pageSize: 50, loadedAt: now,
  };
}

const cleanup: CleanupPreview = {
  hosts: [{ hostId: 1, ipAddress: '10.0.0.7', reason: 'Private address' }, { hostId: 2, ipAddress: '127.0.0.1', reason: 'Loopback address' }],
  counts: { hosts: 2, requests: 31, headers: 188, jobs: 4, discoveries: 3, hostnames: 0, evidence: 2 },
};

/** Answers an API address the way the server would. Results are copies, so callers can't alter the sample. */
export function respond(address: string): unknown {
  const { pathname, searchParams: q } = new URL(address, 'http://sample');
  const [, id, kind, sub] = pathname.match(/^\/api\/sources\/(\d+)(?:\/(\w+)(?:\/(\d+))?)?$/) ?? [];
  if (id) {
    if (kind === 'neighbors') return neighbors(Number(id));
    if (kind === 'attacks') return [] satisfies HostAttack[];
    if (kind === 'evidence') return sub ? shodan(Number(id)) : null;
    if (kind === 'requests') {
      const rest = requestsOf(byId(Number(id))).filter((r) => r.requestId < Number(q.get('cursor')));
      return { requests: rest.slice(0, 100), nextCursor: rest.length > 100 ? rest[99].requestId : null };
    }
    return source(Number(id));
  }
  const request = pathname.match(/requests\/(\d+)\/body$/)?.[1];
  if (request) return body(Number(request));
  switch (pathname) {
    case '/api/snapshot': return snapshot();
    case '/api/explorer/activity': return activity();
    case '/api/explorer/geo': return geo();
    case '/api/traffic': return traffic(q);
    case '/api/observatory/timeline': return timeline();
    case '/api/observatory/surface': return surface();
    case '/api/observatory/payloads': return payloads(q);
    case '/api/intelligence': return inventory(q);
    case '/api/intelligence/non-public-hosts': return cleanup;
    default: throw new Error(`The sample has no data for ${pathname}.`);
  }
}
