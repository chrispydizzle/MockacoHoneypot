export interface RequestAggregate {
  hostId: number;
  ipAddress: string;
  method: string;
  target: string;
  count: number;
  firstSeen: string;
  lastSeen: string;
}

export interface SourcePoint {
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

export interface AnalysisSnapshot {
  sources: SourcePoint[];
  requestCount: number;
  firstSeen: string | null;
  lastSeen: string | null;
  explainedVariance: number;
  loadedAt: string;
  unattributedRequests: number;
}

export interface SimilarSource {
  hostId: number;
  ipAddress: string;
  similarity: number;
  sharedPaths: string[];
}

export interface CapturedRequest {
  requestId: number;
  method: string;
  target: string;
  queryString: string | null;
  targetHost: string | null;
  createdDate: string;
  contentType?: string | null;
  bodyLength?: number;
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

export interface SourceDetail {
  hostId: number;
  ipAddress: string;
  hostnames: string[];
  services: CapturedService[];
  jobs: ReconState[];
  paths: RequestAggregate[];
  requests: CapturedRequest[];
  nextCursor: number | null;
}

export interface CollectionSummary {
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
}

export interface CollectionFacet {
  name: string;
  hosts: number;
}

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
  summary: CollectionSummary;
  countries: CollectionFacet[];
  organizations: CollectionFacet[];
  hosts: IntelligenceHost[];
  total: number;
  page: number;
  pageSize: number;
  loadedAt: string;
}

export interface RequestPage {
  requests: CapturedRequest[];
  nextCursor: number | null;
}

export interface NonPublicHost {
  hostId: number;
  ipAddress: string;
  reason: string;
}

export interface HostPurgeCounts {
  hosts: number;
  requests: number;
  headers: number;
  jobs: number;
  discoveries: number;
  hostnames: number;
  evidence: number;
}

export interface HostCleanupPreview {
  hosts: NonPublicHost[];
  counts: HostPurgeCounts;
}

export interface TimelineBucket {
  bucket: string;
  startDate: string;
  endDate: string;
  requests: number;
  uniqueHosts: number;
  bodyRequests: number;
}

export interface MethodBreakdown {
  method: string;
  requests: number;
  uniqueHosts: number;
  bodyRequests: number;
}

export interface TargetHostBreakdown {
  targetHost: string;
  requests: number;
  uniqueHosts: number;
}

export interface ProviderCoverage {
  provider: string;
  pending: number;
  completed: number;
  running: number;
  failed: number;
  evidenceRecords: number;
}

export interface ExplorerTimeline {
  months: TimelineBucket[];
  recentDays: TimelineBucket[];
  methods: MethodBreakdown[];
  targetHosts: TargetHostBreakdown[];
  providers: ProviderCoverage[];
  loadedAt: string;
}

export interface GeoCluster {
  key: string;
  country: string;
  city: string | null;
  latitude: number;
  longitude: number;
  hostCount: number;
  requestCount: number;
  cveHostCount: number;
  topOrg: string | null;
  sampleHostIds: number[];
}

export interface GeoCountry {
  country: string;
  hostCount: number;
  requestCount: number;
  cveHostCount: number;
}

export interface ExplorerGeo {
  clusters: GeoCluster[];
  countries: GeoCountry[];
  totalGeolocatedHosts: number;
  totalGeolocatedRequests: number;
  loadedAt: string;
}

export interface PortExposure {
  portNumber: number;
  distinctHosts: number;
  observations: number;
  nmapObservations: number;
  shodanObservations: number;
  topService: string | null;
}

export interface CveExposure {
  cveId: string;
  hostCount: number;
  maxCvss: number | null;
  verifiedHosts: number;
  summary: string | null;
  sampleHostIds: number[];
}

export interface CvssBand {
  key: string;
  label: string;
  distinctCves: number;
  hostAssociations: number;
}

export interface AttackListItem {
  attackId: number;
  hostId: number;
  ipAddress: string;
  attackName: string;
  attackType: number;
  status: number;
  createdAt: string;
  success: boolean | null;
  errorMessage: string | null;
}

export interface AttackOverview {
  available: boolean;
  totalAttacks: number;
  distinctHosts: number;
  succeeded: number;
  failed: number;
  findingsCount: number;
  recentAttacks: AttackListItem[];
}

export interface ExplorerSurface {
  ports: PortExposure[];
  vulnerabilities: CveExposure[];
  cvssBands: CvssBand[];
  attacks: AttackOverview;
  loadedAt: string;
}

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
  methods: CollectionFacet[];
  contentTypes: CollectionFacet[];
  total: number;
  page: number;
  pageSize: number;
  loadedAt: string;
}

export interface RequestBodyDetail {
  requestId: number;
  hostId: number | null;
  ipAddress: string | null;
  method: string;
  target: string;
  queryString: string | null;
  targetHost: string | null;
  contentType: string | null;
  createdDate: string;
  bodyLength: number;
  encodingGuess: string;
  decodedText: string | null;
  base64: string;
}

export interface HostAttackFinding {
  findingId: number;
  findingType: string;
  severity: string;
  title: string;
  description: string | null;
  evidence: string | null;
  exploitable: boolean;
}

export interface HostAttackRecord {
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
  findings: HostAttackFinding[];
}

export interface DateWindow {
  from: string;
  before: string;
}
