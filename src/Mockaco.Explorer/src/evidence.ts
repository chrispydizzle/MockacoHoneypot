/** The parts of a stored Shodan host document the dossier reads. Everything is optional: it is provider data. */
export interface ShodanBanner {
  port?: number;
  transport?: string;
  product?: string;
  version?: string;
  timestamp?: string;
  data?: string;
  _shodan?: { module?: string };
  http?: { title?: string; server?: string };
  ssl?: { cert?: { subject?: { CN?: string }; issuer?: { CN?: string; O?: string } } };
  ssh?: { fingerprint?: string };
  vulns?: unknown;
}

export interface ShodanHost {
  org?: string;
  isp?: string;
  asn?: string;
  country_name?: string;
  city?: string;
  os?: string | null;
  last_update?: string;
  hostnames?: string[];
  domains?: string[];
  vulns?: unknown;
  data?: unknown[];
}

export interface Vulnerability { id: string; score: number | null; verified: boolean; summary: string; ports: string[] }

export function readEvidence(raw: ShodanHost | null): { banners: ShodanBanner[]; vulnerabilities: Vulnerability[] } {
  const banners = Array.isArray(raw?.data)
    ? raw.data.filter((x): x is ShodanBanner => typeof x === 'object' && x !== null)
    : [];
  const found = new Map<string, Vulnerability>();
  const collect = (values: unknown, port?: string) => {
    const entries: [string, unknown][] = Array.isArray(values)
      ? values.map((id) => [String(id), null])
      : values && typeof values === 'object' ? Object.entries(values) : [];
    for (const [id, value] of entries) {
      if (!id.startsWith('CVE-')) continue;
      const detail = (value ?? {}) as { cvss?: unknown; cvss_v3?: unknown; verified?: unknown; summary?: unknown };
      const item = found.get(id) ?? { id, score: null, verified: false, summary: '', ports: [] };
      const score = detail.cvss ?? detail.cvss_v3;
      if (score !== undefined && score !== null && score !== '' && Number.isFinite(Number(score)))
        item.score = Math.max(item.score ?? 0, Number(score));
      if (detail.verified === true) item.verified = true;
      if (detail.summary) item.summary = String(detail.summary);
      if (port && !item.ports.includes(port)) item.ports.push(port);
      found.set(id, item);
    }
  };
  collect(raw?.vulns);
  for (const b of banners) collect(b.vulns, b.port ? `${b.port}/${b.transport ?? 'tcp'}` : undefined);
  return {
    banners,
    vulnerabilities: [...found.values()].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.id.localeCompare(b.id)),
  };
}

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'unscored';
export const SEVERITIES: Record<Severity, string> = {
  critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', unscored: 'No score',
};
export function severityOf(score: number | null): Severity {
  if (score === null) return 'unscored';
  return score >= 9 ? 'critical' : score >= 7 ? 'high' : score >= 4 ? 'medium' : 'low';
}

export const JOB_STATE: Record<number, string> = { 0: 'Queued', 1: 'Done', 2: 'Running', 3: 'Failed' };
export const ATTACK_STATUS: Record<number, string> = { 0: 'Queued', 1: 'Researching', 2: 'Running', 3: 'Succeeded', 4: 'Failed' };
export const ATTACK_TYPE: Record<number, string> = {
  0: 'Exploit', 1: 'Service', 2: 'Port', 3: 'Credential', 4: 'Web', 5: 'Lateral movement', 6: 'Recon',
};
