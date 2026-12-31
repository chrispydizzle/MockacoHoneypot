// Wire types for the Mockaco.Analytics endpoints the explorer reads. All are read-only GETs.

export interface SnapshotSource {
  hostId: number;
  ipAddress: string;
  requests: number;
  firstSeen: string;
  lastSeen: string;
  dominantFamily: string;
  families: string[];
  services: string[];
  pathCount: number;
  fingerprint: string;
  fingerprintLabel: string;
  x: number;
  y: number;
}

export interface Snapshot {
  sources: SnapshotSource[];
  requestCount: number;
  firstSeen: string | null;
  lastSeen: string | null;
  explainedVariance: number;
  loadedAt: string;
  unattributedRequests: number;
}

/** Columnar: entry i is (hosts[i], days[i], hours[i]) -> counts[i]. Days are days since 1970-01-01, server time. */
export interface ActivityGrid {
  hosts: number[];
  days: number[];
  hours: number[];
  counts: number[];
  loadedAt: string;
}

/** Columnar Shodan placement for every source with a profile. */
export interface GeoGrid {
  hosts: number[];
  lat: (number | null)[];
  lon: (number | null)[];
  countryCode: (string | null)[];
  country: (string | null)[];
  city: (string | null)[];
  org: (string | null)[];
  asn: (string | null)[];
  cves: number[];
  tags: (string | null)[];
  loadedAt: string;
}

export interface CapturedRequest {
  requestId: number;
  method: string;
  target: string;
  queryString: string | null;
  targetHost: string | null;
  createdDate: string;
  contentType: string | null;
  bodyLength: number;
}

export interface CapturedService {
  portNumber: number | null;
  detail: string;
  hostJobId: number;
  jobUpdatedAt: string;
  provider: string;
  observedAtUtc: string | null;
  retrievedAtUtc: string | null;
}

export interface ReconState {
  hostJobId: number;
  state: number;
  updatedAt: string;
  lastError: string | null;
  provider: string;
  statusCode: number | null;
  retrievedAtUtc: string | null;
}

export interface PathAggregate {
  method: string;
  target: string;
  count: number;
  firstSeen: string;
  lastSeen: string;
}

export interface SourceDetail {
  hostId: number;
  ipAddress: string;
  hostnames: string[];
  services: CapturedService[];
  jobs: ReconState[];
  paths: PathAggregate[];
  requests: CapturedRequest[];
  nextCursor: number | null;
}

export interface SimilarSource {
  hostId: number;
  ipAddress: string;
  similarity: number;
  sharedPaths: string[];
}

/* ---------------------------------------------------------------- traffic */

/** Requests by hour, route and source. Hours point into the two dictionaries by index. */
export interface TrafficPayload {
  window: { from: string | null; before: string | null };
  loadedAt: string;
  routes: { method: string; target: string; family: string }[];
  sources: { hostId: string; ipAddress: string }[];
  hours: { route: number; source: number | null; requests: number; firstSeen: string; lastSeen: string }[];
}

/* -------------------------------------------------------------- inventory */

export interface IntelligenceHost {
  hostId: number;
  ipAddress: string;
  requests: number;
  lastSeen: string | null;
  portCount: number;
  organization: string | null;
  isp: string | null;
  asn: string | null;
  country: string | null;
  city: string | null;
  operatingSystem: string | null;
  cveCount: number;
  statusCode: number | null;
  shodanState: number | null;
  retrievedAtUtc: string | null;
  observedAtUtc: string | null;
}

export interface IntelligenceCollection {
  summary: {
    totalHosts: number;
    totalRequests: number;
    serviceObservations: number;
    shodanAvailable: number;
    shodanNoData: number;
    hostsWithCves: number;
    nmapCompleted: number;
    shodanPending: number;
    shodanRunning: number;
    shodanFailed: number;
  };
  countries: Facet[];
  organizations: Facet[];
  hosts: IntelligenceHost[];
  total: number;
  page: number;
  pageSize: number;
  loadedAt: string;
}

export interface Facet { name: string; hosts: number }

export interface PurgeCounts {
  hosts: number;
  requests: number;
  headers: number;
  jobs: number;
  discoveries: number;
  hostnames: number;
  evidence: number;
}

export interface CleanupPreview {
  hosts: { hostId: number; ipAddress: string; reason: string }[];
  counts: PurgeCounts;
}

/* ------------------------------------------------- timeline and exposure */

export interface Timeline {
  methods: { method: string; requests: number; uniqueHosts: number; bodyRequests: number }[];
  targetHosts: { targetHost: string; requests: number; uniqueHosts: number }[];
  providers: { provider: string; pending: number; completed: number; running: number; failed: number; evidenceRecords: number }[];
  loadedAt: string;
}

export interface Surface {
  ports: { portNumber: number; distinctHosts: number; observations: number; nmapObservations: number; shodanObservations: number; topService: string | null }[];
  vulnerabilities: { cveId: string; hostCount: number; maxCvss: number | null; verifiedHosts: number; summary: string | null; sampleHostIds: number[] }[];
  cvssBands: { key: string; label: string; distinctCves: number; hostAssociations: number }[];
  attacks: {
    available: boolean;
    totalAttacks: number;
    distinctHosts: number;
    succeeded: number;
    failed: number;
    findingsCount: number;
    recentAttacks: {
      attackId: number; hostId: number; ipAddress: string; attackName: string; attackType: number;
      status: number; createdAt: string; success: boolean | null; errorMessage: string | null;
    }[];
  };
  loadedAt: string;
}

/* --------------------------------------------------------------- payloads */

export interface PayloadItem {
  requestId: number;
  hostId: number | null;
  ipAddress: string | null;
  method: string;
  target: string;
  queryString: string | null;
  targetHost: string | null;
  contentType: string | null;
  bodyLength: number;
  createdDate: string;
  encodingGuess: string;
  preview: string;
}

export interface PayloadCollection {
  items: PayloadItem[];
  methods: Facet[];
  contentTypes: Facet[];
  total: number;
  page: number;
  pageSize: number;
  loadedAt: string;
}

export interface RequestBody extends Omit<PayloadItem, 'preview'> {
  decodedText: string | null;
  base64: string;
}

export interface HostAttack {
  attackId: number;
  attackName: string;
  attackType: number;
  status: number;
  createdAt: string;
  updatedAt: string;
  result: string | null;
  success: boolean | null;
  response: string | null;
  errorMessage: string | null;
  findings: {
    findingId: number; findingType: string; severity: string; title: string;
    description: string | null; evidence: string | null; exploitable: boolean;
  }[];
}

/* ----------------------------------------------------------------- client */

/** `?sample` in the address swaps SQL for a made-up capture, so the app runs without a database. */
export const sampleMode = new URLSearchParams(location.search).has('sample');

async function problem(response: Response): Promise<Error> {
  const body = await response.json().catch(() => null);
  return new Error(body?.error ?? `The analytics server answered ${response.status} ${response.statusText}.`);
}

async function get<T>(url: string, signal?: AbortSignal): Promise<T> {
  if (sampleMode) {
    const { respond } = await import('./sample');
    signal?.throwIfAborted();
    return respond(url) as T;
  }
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw await problem(response);
  return response.json() as Promise<T>;
}

function query(path: string, params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '' && value !== false) search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `${path}?${text}` : path;
}

export type TrafficPeriod = { days: number | null } | { from: string; before: string };

export const api = {
  snapshot: (refresh = false, signal?: AbortSignal) => get<Snapshot>(query('/api/snapshot', { refresh }), signal),
  activity: (refresh = false, signal?: AbortSignal) => get<ActivityGrid>(query('/api/explorer/activity', { refresh }), signal),
  geo: (refresh = false, signal?: AbortSignal) => get<GeoGrid>(query('/api/explorer/geo', { refresh }), signal),
  traffic: (period: TrafficPeriod, signal?: AbortSignal) => get<TrafficPayload>(query('/api/traffic', { ...period }), signal),
  timeline: (refresh = false, signal?: AbortSignal) => get<Timeline>(query('/api/observatory/timeline', { refresh }), signal),
  surface: (refresh = false, signal?: AbortSignal) => get<Surface>(query('/api/observatory/surface', { refresh }), signal),
  payloads: (p: { query: string; method: string; contentType: string; bodiesOnly: boolean; page: number }, signal?: AbortSignal) =>
    get<PayloadCollection>(`${query('/api/observatory/payloads', { query: p.query, method: p.method, contentType: p.contentType, page: p.page })}&bodiesOnly=${p.bodiesOnly}`, signal),
  body: (requestId: number, signal?: AbortSignal) => get<RequestBody>(`/api/observatory/requests/${requestId}/body`, signal),
  inventory: (p: { query: string; status: string; sort: string; page: number }, signal?: AbortSignal) =>
    get<IntelligenceCollection>(query('/api/intelligence', p), signal),
  cleanupPreview: (signal?: AbortSignal) => get<CleanupPreview>('/api/intelligence/non-public-hosts', signal),
  async purge(hostIds: number[]): Promise<PurgeCounts> {
    if (sampleMode) throw new Error('Sample data is read-only, so nothing was deleted.');
    const response = await fetch('/api/intelligence/non-public-hosts/purge', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hostIds }),
    });
    if (!response.ok) throw await problem(response);
    return response.json();
  },
  source: (hostId: number, signal?: AbortSignal) => get<SourceDetail>(`/api/sources/${hostId}`, signal),
  requests: (hostId: number, cursor: number, signal?: AbortSignal) =>
    get<{ requests: CapturedRequest[]; nextCursor: number | null }>(`/api/sources/${hostId}/requests?cursor=${cursor}`, signal),
  neighbors: (hostId: number, signal?: AbortSignal) => get<SimilarSource[]>(`/api/sources/${hostId}/neighbors?count=10`, signal),
  attacks: (hostId: number, signal?: AbortSignal) => get<HostAttack[]>(`/api/sources/${hostId}/attacks`, signal),
  evidence: (hostId: number, hostJobId: number, signal?: AbortSignal) => get<unknown>(`/api/sources/${hostId}/evidence/${hostJobId}`, signal),
  evidenceUrl: (hostId: number, hostJobId: number) => `/api/sources/${hostId}/evidence/${hostJobId}?download=true`,
};
