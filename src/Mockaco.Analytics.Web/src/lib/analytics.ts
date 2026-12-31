import type { ReconState, SourcePoint } from "../types/api";

export const NO_OBSERVATIONS = "(no service observations)";

export const FAMILY_PALETTE: Record<string, string> = {
  "Secrets & config": "#ff5c77",
  "Control panels": "#f0b429",
  "Site discovery": "#38d9f5",
  Authentication: "#36d399",
  WordPress: "#f59e0b",
  "PHP endpoints": "#c084fc",
  "APIs & applications": "#60a5fa",
  "Device interfaces": "#fb7185",
  "Other paths": "#94a3b8",
  "Empty target": "#f472b6"
};

export function familyColor(family: string): string {
  return FAMILY_PALETTE[family] ?? "#94a3b8";
}

export interface SourceFilterCriteria {
  query?: string;
  minimum?: number;
  fingerprint?: string | null;
  family?: string | null;
  service?: string | null;
  hostIds?: ReadonlySet<number> | null;
}

export interface MatrixRow {
  family: string;
  total: number;
  cells: Map<string, number>;
}

export interface MatrixColumn {
  service: string;
  total: number;
}

export interface BehaviorMatrix {
  columns: MatrixColumn[];
  rows: MatrixRow[];
}

export function buildMatrix(sources: readonly SourcePoint[]): BehaviorMatrix {
  const rows = new Map<string, MatrixRow>();
  const columns = new Map<string, number>();

  for (const source of sources) {
    const services = new Set(source.services.length ? source.services : [NO_OBSERVATIONS]);
    for (const service of services) {
      columns.set(service, (columns.get(service) ?? 0) + 1);
    }
    for (const family of new Set(source.families)) {
      let row = rows.get(family);
      if (!row) {
        row = { family, total: 0, cells: new Map() };
        rows.set(family, row);
      }
      row.total++;
      for (const service of services) {
        row.cells.set(service, (row.cells.get(service) ?? 0) + 1);
      }
    }
  }

  return {
    columns: [...columns.entries()]
      .map(([service, total]) => ({ service, total }))
      .sort((a, b) => b.total - a.total || a.service.localeCompare(b.service)),
    rows: [...rows.values()].sort((a, b) => b.total - a.total || a.family.localeCompare(b.family))
  };
}

export function filterSources(sources: readonly SourcePoint[], filters: SourceFilterCriteria = {}): SourcePoint[] {
  const query = (filters.query ?? "").trim().toLowerCase();
  const minReqs = Math.max(1, filters.minimum ?? 1);

  return sources.filter((source) => {
    if (query && !source.ipAddress.toLowerCase().includes(query) && String(source.hostId) !== query) {
      return false;
    }
    if (source.requests < minReqs) return false;
    if (filters.fingerprint && source.fingerprint !== filters.fingerprint) return false;
    if (filters.family && !source.families.includes(filters.family)) return false;
    if (filters.service) {
      if (filters.service === NO_OBSERVATIONS) {
        if (source.services.length > 0) return false;
      } else if (!source.services.includes(filters.service)) {
        return false;
      }
    }
    if (filters.hostIds && !filters.hostIds.has(source.hostId)) return false;
    return true;
  });
}

export function paginateServices(columns: readonly MatrixColumn[], query = "", page = 0, size = 10) {
  const normalized = query.trim().toLowerCase();
  const matches = columns.filter(
    (column) =>
      column.service.toLowerCase().includes(normalized) ||
      (column.service === NO_OBSERVATIONS && "no observations".includes(normalized))
  );
  const pages = Math.max(1, Math.ceil(matches.length / size));
  const clamped = Math.max(0, Math.min(page, pages - 1));
  return {
    items: matches.slice(clamped * size, (clamped + 1) * size),
    page: clamped,
    pages,
    total: matches.length,
    start: matches.length ? clamped * size + 1 : 0,
    end: Math.min((clamped + 1) * size, matches.length)
  };
}

export interface EvidenceVulnerability {
  id: string;
  score: number | null;
  verified: boolean | null;
  summary: string;
  ports: string[];
}

export interface ShodanServiceRecord {
  port?: number;
  transport?: string;
  product?: string;
  version?: string;
  os?: string;
  timestamp?: string;
  data?: string;
  cpe?: string[];
  cpe23?: string[];
  _shodan?: { module?: string };
  http?: {
    title?: string;
    server?: string;
    status?: number;
    host?: string;
    components?: Record<string, unknown>;
  };
  ssl?: {
    cert?: {
      subject?: { CN?: string };
      issuer?: { CN?: string; O?: string };
      issued?: string;
      expires?: string;
    };
    cipher?: { name?: string; version?: string };
  };
  ssh?: { fingerprint?: string; type?: string };
  vulns?: unknown;
  [key: string]: unknown;
}

export interface ShodanRawHost {
  org?: string;
  isp?: string;
  asn?: string;
  country_name?: string;
  city?: string;
  region_code?: string;
  latitude?: number;
  longitude?: number;
  os?: string;
  last_update?: string;
  hostnames?: string[];
  domains?: string[];
  tags?: string[];
  vulns?: unknown;
  data?: unknown[];
  error?: string;
}

export function summarizeEvidence(raw: ShodanRawHost | null | undefined) {
  const services: ShodanServiceRecord[] = Array.isArray(raw?.data)
    ? raw.data.filter((item): item is ShodanServiceRecord => Boolean(item) && typeof item === "object")
    : [];
  const vulnerabilities = new Map<string, EvidenceVulnerability>();

  const collect = (values: unknown, port?: string | null) => {
    const entries: Array<[string, unknown]> = Array.isArray(values)
      ? values.map((id) => [String(id), {}])
      : values && typeof values === "object"
        ? Object.entries(values as Record<string, unknown>)
        : [];
    for (const [id, value] of entries) {
      if (!id.startsWith("CVE-")) continue;
      const detail = (value && typeof value === "object" ? value : {}) as {
        cvss?: number | string | null;
        cvss_v3?: number | string | null;
        verified?: boolean;
        summary?: string;
      };
      const item = vulnerabilities.get(id) ?? { id, score: null, verified: null, summary: "", ports: [] };
      const rawScore = detail.cvss ?? detail.cvss_v3;
      if (rawScore !== undefined && rawScore !== null && rawScore !== "" && Number.isFinite(Number(rawScore))) {
        item.score = item.score === null ? Number(rawScore) : Math.max(item.score, Number(rawScore));
      }
      if (typeof detail.verified === "boolean") {
        item.verified = item.verified === true || detail.verified;
      }
      if (detail.summary) {
        item.summary = String(detail.summary);
      }
      if (port && !item.ports.includes(port)) {
        item.ports.push(port);
      }
      vulnerabilities.set(id, item);
    }
  };

  collect(raw?.vulns);
  for (const service of services) {
    collect(service.vulns, service.port ? `${service.port}/${service.transport || "unknown"}` : null);
  }
  for (const item of vulnerabilities.values()) {
    item.ports.sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b));
  }

  return {
    services,
    vulnerabilities: [...vulnerabilities.values()].sort(
      (a, b) => (b.score ?? -1) - (a.score ?? -1) || a.id.localeCompare(b.id)
    )
  };
}

export function latestShodanEvidence(jobs: readonly ReconState[]): ReconState | null {
  return (
    [...jobs]
      .filter((job) => job.provider === "Shodan" && job.statusCode && job.retrievedAtUtc)
      .sort(
        (a, b) =>
          Date.parse(b.retrievedAtUtc ?? "") - Date.parse(a.retrievedAtUtc ?? "") || b.hostJobId - a.hostJobId
      )[0] ?? null
  );
}

export function storedEvidenceJobs(jobs: readonly ReconState[]): ReconState[] {
  return jobs.filter((job) => Boolean(job.retrievedAtUtc));
}

export function lookupState(host: { statusCode?: number | null; shodanState?: number | null }) {
  if (host.statusCode === 200) return { label: "Available", tone: "mint" as const };
  if (host.statusCode === 404) return { label: "No data", tone: "neutral" as const };
  switch (host.shodanState) {
    case 0:
      return { label: "Pending", tone: "cyan" as const };
    case 1:
      return { label: "Completed", tone: "neutral" as const };
    case 2:
      return { label: "Running", tone: "cyan" as const };
    case 3:
      return { label: "Failed", tone: "coral" as const };
    default:
      return { label: "Unqueried", tone: "neutral" as const };
  }
}

export function formatUtc(value: string | null | undefined): string {
  if (!value) return "Not reported";
  const text = String(value);
  const zoned = /(?:Z|[+-]\d{2}:\d{2})$/i.test(text) ? text : `${text}Z`;
  const date = new Date(zoned);
  return Number.isNaN(date.valueOf()) ? text : `${date.toISOString().slice(0, 19).replace("T", " ")} UTC`;
}

export function formatDbTimestamp(value: string | null | undefined): string {
  if (!value) return "Not recorded";
  return value.slice(0, 19).replace("T", " ");
}

export function formatNumber(value: number | null | undefined): string {
  return Number(value ?? 0).toLocaleString();
}

export function formatCompact(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(value);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function decodeBase64Bytes(base64: string): Uint8Array {
  if (!base64) return new Uint8Array(0);
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export interface HexDumpLine {
  offset: string;
  hexLeft: string;
  hexRight: string;
  ascii: string;
}

export function buildHexDump(bytes: Uint8Array, maxBytes = 4096): { lines: HexDumpLine[]; truncated: boolean } {
  const limit = Math.min(bytes.length, maxBytes);
  const lines: HexDumpLine[] = [];
  for (let offset = 0; offset < limit; offset += 16) {
    const slice = bytes.subarray(offset, Math.min(offset + 16, limit));
    const hexParts: string[] = [];
    let ascii = "";
    for (let i = 0; i < 16; i++) {
      if (i < slice.length) {
        const b = slice[i];
        hexParts.push(b.toString(16).padStart(2, "0"));
        ascii += b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : ".";
      } else {
        hexParts.push("  ");
        ascii += " ";
      }
    }
    lines.push({
      offset: offset.toString(16).padStart(6, "0"),
      hexLeft: hexParts.slice(0, 8).join(" "),
      hexRight: hexParts.slice(8, 16).join(" "),
      ascii
    });
  }
  return { lines, truncated: bytes.length > maxBytes };
}

export function tryPrettyFormat(text: string | null): { formatted: string; kind: "json" | "xml" | "text" } | null {
  if (!text) return null;
  const trimmed = text.trim();
  if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
    try {
      return { formatted: JSON.stringify(JSON.parse(trimmed), null, 2), kind: "json" };
    } catch {
      // fall through
    }
  }
  if (trimmed.startsWith("<") && trimmed.endsWith(">")) {
    return { formatted: trimmed.replace(/>\s*</g, ">\n<"), kind: "xml" };
  }
  return { formatted: text, kind: "text" };
}

export function attackTypeLabel(type: number): string {
  return (
    {
      0: "Exploit",
      1: "Service",
      2: "Port",
      3: "Credential",
      4: "Web",
      5: "Lateral Movement",
      6: "Recon"
    }[type] ?? `Type ${type}`
  );
}

export function attackStatusLabel(status: number): { label: string; tone: "neutral" | "cyan" | "mint" | "coral" } {
  switch (status) {
    case 0:
      return { label: "Queued", tone: "neutral" };
    case 1:
      return { label: "Researching", tone: "cyan" };
    case 2:
      return { label: "Running", tone: "cyan" };
    case 3:
      return { label: "Success", tone: "mint" };
    case 4:
      return { label: "Failed", tone: "coral" };
    default:
      return { label: `State ${status}`, tone: "neutral" };
  }
}
