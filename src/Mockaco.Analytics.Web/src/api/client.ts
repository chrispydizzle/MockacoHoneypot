import type {
  AnalysisSnapshot,
  DateWindow,
  ExplorerGeo,
  ExplorerSurface,
  ExplorerTimeline,
  HostAttackRecord,
  HostCleanupPreview,
  HostPurgeCounts,
  IntelligenceCollection,
  PayloadCollection,
  RequestBodyDetail,
  RequestPage,
  SimilarSource,
  SourceDetail
} from "../types/api";

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || "";

function buildUrl(path: string, params?: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== "") {
        search.set(key, String(value));
      }
    }
  }
  const qs = search.toString();
  return `${API_BASE}${path}${qs ? `?${qs}` : ""}`;
}

async function fetchJson<T>(url: string, signal?: AbortSignal, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, signal });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({} as { error?: string }));
    throw new Error(payload.error || `Request failed (HTTP ${response.status}).`);
  }
  return (await response.json()) as T;
}

async function fetchText(url: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({} as { error?: string }));
    throw new Error(payload.error || `Request failed (HTTP ${response.status}).`);
  }
  return response.text();
}

export const api = {
  getSnapshot(window: DateWindow, refresh = false, signal?: AbortSignal): Promise<AnalysisSnapshot> {
    return fetchJson(buildUrl("/api/snapshot", { from: window.from, before: window.before, refresh }), signal);
  },

  getSourceDetail(hostId: number, window: DateWindow, cursor?: number | null, signal?: AbortSignal): Promise<SourceDetail> {
    return fetchJson(
      buildUrl(`/api/sources/${hostId}`, { from: window.from, before: window.before, cursor }),
      signal
    );
  },

  getSourceNeighbors(hostId: number, window: DateWindow, count = 10, signal?: AbortSignal): Promise<SimilarSource[]> {
    return fetchJson(
      buildUrl(`/api/sources/${hostId}/neighbors`, { from: window.from, before: window.before, count }),
      signal
    );
  },

  getSourceRequests(hostId: number, cursor: number, signal?: AbortSignal): Promise<RequestPage> {
    return fetchJson(buildUrl(`/api/sources/${hostId}/requests`, { cursor }), signal);
  },

  getSourceEvidence(hostId: number, hostJobId: number, signal?: AbortSignal): Promise<string> {
    return fetchText(buildUrl(`/api/sources/${hostId}/evidence/${hostJobId}`), signal);
  },

  evidenceDownloadUrl(hostId: number, hostJobId: number): string {
    return buildUrl(`/api/sources/${hostId}/evidence/${hostJobId}`, { download: true });
  },

  getSourceAttacks(hostId: number, signal?: AbortSignal): Promise<HostAttackRecord[]> {
    return fetchJson(buildUrl(`/api/sources/${hostId}/attacks`), signal);
  },

  getIntelligence(
    params: { query: string; status: string; sort: string; page: number },
    signal?: AbortSignal
  ): Promise<IntelligenceCollection> {
    return fetchJson(buildUrl("/api/intelligence", params), signal);
  },

  getCleanupPreview(signal?: AbortSignal): Promise<HostCleanupPreview> {
    return fetchJson(buildUrl("/api/intelligence/non-public-hosts"), signal);
  },

  purgeHosts(hostIds: number[]): Promise<HostPurgeCounts> {
    return fetchJson(buildUrl("/api/intelligence/non-public-hosts/purge"), undefined, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hostIds })
    });
  },

  getTimeline(refresh = false, signal?: AbortSignal): Promise<ExplorerTimeline> {
    return fetchJson(buildUrl("/api/observatory/timeline", { refresh }), signal);
  },

  getGeo(refresh = false, signal?: AbortSignal): Promise<ExplorerGeo> {
    return fetchJson(buildUrl("/api/observatory/geo", { refresh }), signal);
  },

  getSurface(refresh = false, signal?: AbortSignal): Promise<ExplorerSurface> {
    return fetchJson(buildUrl("/api/observatory/surface", { refresh }), signal);
  },

  getPayloads(
    params: { query: string; method: string; contentType: string; bodiesOnly: boolean; page: number },
    signal?: AbortSignal
  ): Promise<PayloadCollection> {
    return fetchJson(buildUrl("/api/observatory/payloads", params), signal);
  },

  getRequestBody(requestId: number, signal?: AbortSignal): Promise<RequestBodyDetail> {
    return fetchJson(buildUrl(`/api/observatory/requests/${requestId}/body`), signal);
  }
};
