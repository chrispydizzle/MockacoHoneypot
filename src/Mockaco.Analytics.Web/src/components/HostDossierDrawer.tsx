import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Download, ExternalLink, X } from "lucide-react";
import { api } from "../api/client";
import type {
  CapturedRequest,
  DateWindow,
  HostAttackRecord,
  RequestBodyDetail,
  SimilarSource,
  SourceDetail
} from "../types/api";
import {
  attackStatusLabel,
  attackTypeLabel,
  buildHexDump,
  decodeBase64Bytes,
  formatBytes,
  formatDbTimestamp,
  formatNumber,
  formatUtc,
  latestShodanEvidence,
  lookupState,
  storedEvidenceJobs,
  summarizeEvidence,
  tryPrettyFormat,
  type ShodanRawHost
} from "../lib/analytics";

type DossierTab = "overview" | "behavior" | "services" | "cves" | "traffic" | "raw";

interface HostDossierDrawerProps {
  hostId: number;
  window: DateWindow;
  history: number[];
  onNavigateHost: (hostId: number, pushHistory?: boolean) => void;
  onBack: () => void;
  onNeighborsLoaded: (hostId: number, neighbors: SimilarSource[]) => void;
  onClose: () => void;
}

interface LoadedHostState {
  hostId: number;
  detail: SourceDetail;
  rawShodan: ShodanRawHost | null;
  shodanJobId: number | null;
  shodanRetrievedAt: string | null;
  shodanError: string | null;
  neighbors: SimilarSource[];
  attacks: HostAttackRecord[];
}

export function HostDossierDrawer({
  hostId,
  window: dateWindow,
  history,
  onNavigateHost,
  onBack,
  onNeighborsLoaded,
  onClose
}: HostDossierDrawerProps) {
  const [activeTab, setActiveTab] = useState<DossierTab>("overview");
  const [loaded, setLoaded] = useState<LoadedHostState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Sub-panel local states
  const [serviceQuery, setServiceQuery] = useState("");
  const [serviceProvider, setServiceProvider] = useState("All");
  const [cveQuery, setCveQuery] = useState("");
  const [cveBand, setCveBand] = useState("all");
  const [extraRequests, setExtraRequests] = useState<CapturedRequest[]>([]);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [loadingMoreReqs, setLoadingMoreReqs] = useState(false);

  // Inline body inspection cache per requestId
  const [bodies, setBodies] = useState<Record<number, RequestBodyDetail>>({});
  const [loadingBodyId, setLoadingBodyId] = useState<number | null>(null);

  // Raw evidence viewer state
  const [selectedRawJobId, setSelectedRawJobId] = useState<number | null>(null);
  const [rawJsonCache, setRawJsonCache] = useState<Record<number, string>>({});
  const [rawLoading, setRawLoading] = useState(false);
  const [rawError, setRawError] = useState<string | null>(null);

  const generationRef = useRef(0);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    globalThis.addEventListener("keydown", onKeyDown);
    return () => globalThis.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    const controller = new AbortController();
    const gen = ++generationRef.current;
    setLoading(true);
    setError(null);
    setExtraRequests([]);
    setBodies({});
    setRawJsonCache({});
    setRawError(null);
    setServiceQuery("");
    setCveQuery("");

    (async () => {
      try {
        const [detail, neighbors, attacks] = await Promise.all([
          api.getSourceDetail(hostId, dateWindow, null, controller.signal),
          api.getSourceNeighbors(hostId, dateWindow, 10, controller.signal).catch(() => [] as SimilarSource[]),
          api.getSourceAttacks(hostId, controller.signal).catch(() => [] as HostAttackRecord[])
        ]);
        if (gen !== generationRef.current || controller.signal.aborted) return;

        const shodanJob = latestShodanEvidence(detail.jobs);
        let rawShodan: ShodanRawHost | null = null;
        let shodanError: string | null = null;
        const initialRawCache: Record<number, string> = {};

        if (shodanJob) {
          try {
            const rawText = await api.getSourceEvidence(hostId, shodanJob.hostJobId, controller.signal);
            if (gen !== generationRef.current || controller.signal.aborted) return;
            initialRawCache[shodanJob.hostJobId] = rawText;
            rawShodan = JSON.parse(rawText) as ShodanRawHost;
          } catch (err) {
            if (gen !== generationRef.current || controller.signal.aborted) return;
            shodanError = err instanceof Error ? err.message : "Failed to decode Shodan evidence.";
          }
        }

        const storedJobs = storedEvidenceJobs(detail.jobs);
        setSelectedRawJobId(storedJobs[0]?.hostJobId ?? null);
        setRawJsonCache(initialRawCache);
        setNextCursor(detail.nextCursor);
        setLoaded({
          hostId,
          detail,
          rawShodan,
          shodanJobId: shodanJob?.hostJobId ?? null,
          shodanRetrievedAt: shodanJob?.retrievedAtUtc ?? null,
          shodanError,
          neighbors,
          attacks
        });
        setLoading(false);
        onNeighborsLoaded(hostId, neighbors);
      } catch (err) {
        if (gen !== generationRef.current || controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Could not load host dossier.");
        setLoading(false);
      }
    })();

    return () => {
      controller.abort();
    };
  }, [hostId, dateWindow.from, dateWindow.before, onNeighborsLoaded]);

  const evidenceSummary = useMemo(
    () => summarizeEvidence(loaded?.rawShodan),
    [loaded?.rawShodan]
  );

  const allRequests = useMemo(
    () => [...(loaded?.detail.requests ?? []), ...extraRequests],
    [loaded?.detail.requests, extraRequests]
  );

  const mergedServices = useMemo(() => {
    if (!loaded) return [];
    const shodanItems = evidenceSummary.services.map((svc, idx) => ({
      key: `shodan-${svc.port ?? idx}-${idx}`,
      provider: "Shodan",
      port: svc.port ?? 0,
      protocol: svc.transport || "tcp",
      summary: [svc.product || svc._shodan?.module || "Unidentified", svc.version].filter(Boolean).join(" "),
      raw: svc,
      stored: null as SourceDetail["services"][number] | null
    }));
    const storedItems = loaded.detail.services
      .filter((s) => s.provider !== "Shodan" || s.hostJobId !== loaded.shodanJobId || !loaded.rawShodan)
      .map((s, idx) => ({
        key: `stored-${s.hostJobId}-${s.portNumber ?? idx}-${idx}`,
        provider: s.provider || "Nmap",
        port: s.portNumber ?? 0,
        protocol: s.detail.split(/\s+/)[0] || "tcp",
        summary: s.detail.split("\n")[0] || "(empty banner)",
        raw: null as (typeof evidenceSummary.services)[number] | null,
        stored: s
      }));
    return [...shodanItems, ...storedItems].sort((a, b) => a.port - b.port || a.provider.localeCompare(b.provider));
  }, [loaded, evidenceSummary.services]);

  const filteredServices = useMemo(() => {
    const q = serviceQuery.trim().toLowerCase();
    return mergedServices.filter(
      (item) =>
        (serviceProvider === "All" || item.provider === serviceProvider) &&
        (!q ||
          `${item.port} ${item.protocol} ${item.summary} ${item.raw?.http?.title ?? ""} ${item.stored?.detail ?? ""}`
            .toLowerCase()
            .includes(q))
    );
  }, [mergedServices, serviceProvider, serviceQuery]);

  const filteredCves = useMemo(() => {
    const q = cveQuery.trim().toLowerCase();
    return evidenceSummary.vulnerabilities.filter((v) => {
      if (q && !`${v.id} ${v.summary} ${v.ports.join(" ")}`.toLowerCase().includes(q)) return false;
      if (cveBand === "all") return true;
      if (cveBand === "unknown") return v.score === null;
      if (v.score === null) return false;
      if (cveBand === "high") return v.score >= 7;
      if (cveBand === "medium") return v.score >= 4 && v.score < 7;
      return v.score < 4;
    });
  }, [evidenceSummary.vulnerabilities, cveQuery, cveBand]);

  const loadOlderRequests = async () => {
    if (!loaded || !nextCursor || loadingMoreReqs) return;
    setLoadingMoreReqs(true);
    const activeGen = generationRef.current;
    try {
      const page = await api.getSourceRequests(loaded.hostId, nextCursor);
      if (activeGen !== generationRef.current) return;
      setExtraRequests((prev) => [...prev, ...page.requests]);
      setNextCursor(page.nextCursor);
    } finally {
      if (activeGen === generationRef.current) setLoadingMoreReqs(false);
    }
  };

  const inspectRequestBody = async (requestId: number) => {
    if (bodies[requestId] || loadingBodyId === requestId) return;
    setLoadingBodyId(requestId);
    const activeGen = generationRef.current;
    try {
      const result = await api.getRequestBody(requestId);
      if (activeGen !== generationRef.current) return;
      setBodies((prev) => ({ ...prev, [requestId]: result }));
    } finally {
      if (activeGen === generationRef.current) setLoadingBodyId(null);
    }
  };

  const loadRawJob = async (jobId: number) => {
    if (!loaded) return;
    if (rawJsonCache[jobId] !== undefined) return;
    setRawLoading(true);
    setRawError(null);
    const activeGen = generationRef.current;
    try {
      const text = await api.getSourceEvidence(loaded.hostId, jobId);
      if (activeGen !== generationRef.current) return;
      setRawJsonCache((prev) => ({ ...prev, [jobId]: text }));
    } catch (err) {
      if (activeGen !== generationRef.current) return;
      setRawError(err instanceof Error ? err.message : "Could not load evidence.");
    } finally {
      if (activeGen === generationRef.current) setRawLoading(false);
    }
  };

  const raw = loaded?.rawShodan ?? {};
  const shodanState = loaded
    ? lookupState({
        statusCode: loaded.detail.jobs.find((j) => j.hostJobId === loaded.shodanJobId)?.statusCode,
        shodanState: loaded.detail.jobs.find((j) => j.provider === "Shodan")?.state
      })
    : null;
  const storedJobs = loaded ? storedEvidenceJobs(loaded.detail.jobs) : [];

  const formattedSelectedRaw = useMemo(() => {
    if (selectedRawJobId === null || rawJsonCache[selectedRawJobId] === undefined) return null;
    const text = rawJsonCache[selectedRawJobId];
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  }, [selectedRawJobId, rawJsonCache]);

  const TABS: Array<{ id: DossierTab; label: string }> = [
    { id: "overview", label: "Overview" },
    { id: "behavior", label: `Behavior & Twins (${loaded?.neighbors.length ?? 0})` },
    { id: "services", label: `Services (${mergedServices.length})` },
    { id: "cves", label: `CVEs (${evidenceSummary.vulnerabilities.length})` },
    { id: "traffic", label: `Traffic (${loaded?.detail.paths.length ?? 0} routes)` },
    { id: "raw", label: `Raw JSON (${storedJobs.length})` }
  ];

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dossier-host-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dossier-drawer">
        <header className="drawer-header">
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
              {history.length > 0 && (
                <button type="button" className="btn btn-ghost" style={{ padding: "2px 8px", minHeight: 26 }} onClick={onBack}>
                  <ArrowLeft size={13} /> Back
                </button>
              )}
              <span className="eyebrow" style={{ margin: 0 }}>
                Source Dossier · Host #{hostId}
              </span>
            </div>
            <h2 id="dossier-host-title" className="panel-title mono" style={{ fontSize: 22 }}>
              {loaded ? loaded.detail.ipAddress : `Host #${hostId}`}
            </h2>
            <p style={{ fontSize: 12.5, color: "var(--ink-secondary)", marginTop: 2 }}>
              {loaded
                ? [raw.org, raw.city, raw.country_name].filter(Boolean).join(" · ") || "Stored honeypot & recon evidence"
                : "Reading stored evidence from HttpDb..."}
            </p>
          </div>
          <button ref={closeBtnRef} type="button" className="btn btn-icon" aria-label="Close source dossier" onClick={onClose}>
            <X size={16} />
          </button>
        </header>

        <nav className="drawer-tabs" role="tablist" aria-label="Dossier sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              className="drawer-tab"
              aria-selected={activeTab === t.id}
              disabled={!loaded}
              onClick={() => setActiveTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <div className="drawer-body">
          {loading && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--ink-secondary)", padding: 20 }}>
              <div className="spinner" /> Loading host profile, services, behavioral twins, and traffic...
            </div>
          )}

          {error && (
            <div className="error-banner" role="alert">
              {error}
            </div>
          )}

          {!loading && loaded && activeTab === "overview" && (
            <>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {shodanState && (
                  <span className={`badge ${shodanState.tone !== "neutral" ? `badge-${shodanState.tone}` : ""}`}>
                    Shodan: {shodanState.label}
                  </span>
                )}
                <span className="badge badge-cyan">{formatNumber(mergedServices.length)} service records</span>
                <span className={`badge ${evidenceSummary.vulnerabilities.length ? "badge-coral" : ""}`}>
                  {formatNumber(evidenceSummary.vulnerabilities.length)} reported CVEs
                </span>
                <span className="badge badge-gold">
                  {formatNumber(loaded.detail.paths.reduce((sum, p) => sum + p.count, 0))} requests in window
                </span>
              </div>

              {loaded.shodanError && <div className="error-banner">{loaded.shodanError}</div>}

              <div>
                <div className="eyebrow" style={{ marginBottom: 8 }}>
                  Network & Geography
                </div>
                <dl className="facts-grid">
                  <div>
                    <dt>Organization</dt>
                    <dd>{raw.org || "Not reported"}</dd>
                  </div>
                  <div>
                    <dt>ISP</dt>
                    <dd>{raw.isp || "Not reported"}</dd>
                  </div>
                  <div>
                    <dt>ASN</dt>
                    <dd className="mono">{raw.asn || "Not reported"}</dd>
                  </div>
                  <div>
                    <dt>Location</dt>
                    <dd>{[raw.city, raw.region_code, raw.country_name].filter(Boolean).join(", ") || "Not reported"}</dd>
                  </div>
                  <div>
                    <dt>Coordinates</dt>
                    <dd className="mono">
                      {raw.latitude != null && raw.longitude != null
                        ? `${raw.latitude.toFixed(4)}, ${raw.longitude.toFixed(4)}`
                        : "Not reported"}
                    </dd>
                  </div>
                  <div>
                    <dt>Operating System</dt>
                    <dd>{raw.os || "Not reported"}</dd>
                  </div>
                  <div>
                    <dt>Shodan Last Observed</dt>
                    <dd className="mono" style={{ fontSize: 11.5 }}>{formatUtc(raw.last_update)}</dd>
                  </div>
                  <div>
                    <dt>Evidence Retrieved</dt>
                    <dd className="mono" style={{ fontSize: 11.5 }}>{formatUtc(loaded.shodanRetrievedAt)}</dd>
                  </div>
                </dl>
              </div>

              {(loaded.detail.hostnames.length > 0 || (raw.hostnames?.length ?? 0) > 0 || (raw.domains?.length ?? 0) > 0) && (
                <div>
                  <div className="eyebrow" style={{ marginBottom: 6 }}>
                    Hostnames & Domains
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {[...new Set([...loaded.detail.hostnames, ...(raw.hostnames ?? []), ...(raw.domains ?? [])])].map(
                      (name) => (
                        <span key={name} className="badge badge-cyan">
                          {name}
                        </span>
                      )
                    )}
                  </div>
                </div>
              )}

              {loaded.attacks.length > 0 && (
                <div>
                  <div className="eyebrow" style={{ marginBottom: 8 }}>
                    Attack Layer Records ({loaded.attacks.length})
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {loaded.attacks.map((a) => {
                      const statusInfo = attackStatusLabel(a.status);
                      return (
                        <details key={a.attackId} className="detail-card">
                          <summary>
                            <span className="mono">
                              #{a.attackId} {a.attackName} ({attackTypeLabel(a.attackType)})
                            </span>
                            <span className={`badge ${statusInfo.tone !== "neutral" ? `badge-${statusInfo.tone}` : ""}`}>
                              {statusInfo.label}
                            </span>
                          </summary>
                          <div className="detail-card-body">
                            <div className="mono" style={{ fontSize: 11.5, color: "var(--ink-secondary)" }}>
                              Created: {formatDbTimestamp(a.createdAt)} · Updated: {formatDbTimestamp(a.updatedAt)}
                            </div>
                            {a.result && <pre className="code-pre">{a.result}</pre>}
                            {a.response && <pre className="code-pre">{a.response}</pre>}
                            {a.errorMessage && <div className="error-banner">{a.errorMessage}</div>}
                          </div>
                        </details>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <div className="eyebrow" style={{ marginBottom: 8 }}>
                  Recon Jobs ({loaded.detail.jobs.length})
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {loaded.detail.jobs.map((job) => {
                    const stateName = { 0: "Pending", 1: "Completed", 2: "Running", 3: "Failed" }[job.state] ?? `State ${job.state}`;
                    return (
                      <details key={job.hostJobId} className="detail-card">
                        <summary>
                          <span className="mono">
                            {job.provider} · Job #{job.hostJobId}
                            {job.statusCode ? ` (HTTP ${job.statusCode})` : ""}
                          </span>
                          <span className={`badge ${job.state === 3 ? "badge-coral" : job.state === 1 ? "badge-mint" : ""}`}>
                            {stateName}
                          </span>
                        </summary>
                        <div className="detail-card-body">
                          <dl className="facts-grid">
                            <div>
                              <dt>Updated (DB clock)</dt>
                              <dd className="mono">{formatDbTimestamp(job.updatedAt)}</dd>
                            </div>
                            <div>
                              <dt>Evidence Retrieved</dt>
                              <dd className="mono">{formatUtc(job.retrievedAtUtc)}</dd>
                            </div>
                          </dl>
                          {job.lastError && <pre className="code-pre">{job.lastError}</pre>}
                        </div>
                      </details>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {!loading && loaded && activeTab === "behavior" && (
            <>
              <div>
                <div className="eyebrow" style={{ marginBottom: 6 }}>
                  Closest Behavioral Matches (Full-Profile Cosine Similarity)
                </div>
                <p style={{ fontSize: 12.5, color: "var(--ink-secondary)", marginBottom: 10 }}>
                  Computed from TF-IDF normalized HTTP method and route vectors. Click any twin to pivot directly into its dossier.
                </p>
                {loaded.neighbors.length === 0 ? (
                  <p style={{ color: "var(--ink-muted)" }}>
                    No other hosts share a normalized route/method pair in the active date window.
                  </p>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {loaded.neighbors.map((n) => (
                      <div key={n.hostId} className="detail-card" style={{ padding: 11 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                          <button
                            type="button"
                            className="ip-link"
                            onClick={() => onNavigateHost(n.hostId, true)}
                          >
                            {n.ipAddress} <ExternalLink size={12} style={{ display: "inline", verticalAlign: "-1px" }} />
                          </button>
                          <span className="badge badge-gold">{(n.similarity * 100).toFixed(1)}% cosine</span>
                        </div>
                        <div className="mono" style={{ fontSize: 11, color: "var(--ink-secondary)", marginTop: 6 }}>
                          Shared ({n.sharedPaths.length}): {n.sharedPaths.slice(0, 4).join(" · ")}
                          {n.sharedPaths.length > 4 ? ` +${n.sharedPaths.length - 4} more` : ""}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="eyebrow" style={{ marginBottom: 8 }}>
                  Requested Paths in Window ({loaded.detail.paths.length})
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                  {loaded.detail.paths.slice(0, 80).map((p, idx) => (
                    <div
                      key={`${p.method}-${p.target}-${idx}`}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 10,
                        padding: "6px 10px",
                        borderRadius: 6,
                        background: "var(--bg-void)",
                        border: "1px solid var(--border-subtle)"
                      }}
                    >
                      <code className="mono truncate" style={{ fontSize: 12 }} title={`${p.method} ${p.target}`}>
                        <span style={{ color: "var(--accent-gold)" }}>{p.method}</span> {p.target || "(empty target)"}
                      </code>
                      <span className="mono" style={{ fontSize: 12, color: "var(--accent-cyan)", whiteSpace: "nowrap" }}>
                        {formatNumber(p.count)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {!loading && loaded && activeTab === "services" && (
            <>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input
                  type="search"
                  className="field-input"
                  style={{ flex: "1 1 200px" }}
                  placeholder="Filter by port, product, banner or title"
                  value={serviceQuery}
                  onChange={(e) => setServiceQuery(e.target.value)}
                />
                <select
                  className="field-select"
                  value={serviceProvider}
                  onChange={(e) => setServiceProvider(e.target.value)}
                >
                  <option value="All">All providers</option>
                  <option value="Shodan">Shodan</option>
                  <option value="Nmap">Nmap</option>
                </select>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {filteredServices.map((svc) => (
                  <details key={svc.key} className="detail-card">
                    <summary>
                      <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                        <strong className="mono" style={{ color: "var(--accent-gold)" }}>
                          {svc.port || "?"}/{svc.protocol}
                        </strong>
                        <span className="truncate">{svc.summary}</span>
                      </span>
                      <span className={`badge ${svc.provider === "Shodan" ? "badge-mint" : "badge-cyan"}`}>
                        {svc.provider}
                      </span>
                    </summary>
                    <div className="detail-card-body">
                      {svc.raw ? (
                        <>
                          <dl className="facts-grid">
                            <div>
                              <dt>Observed</dt>
                              <dd className="mono">{formatUtc(svc.raw.timestamp)}</dd>
                            </div>
                            <div>
                              <dt>Product / Version</dt>
                              <dd>{[svc.raw.product, svc.raw.version].filter(Boolean).join(" ") || "Not reported"}</dd>
                            </div>
                            {svc.raw.http?.title && (
                              <div>
                                <dt>HTTP Title</dt>
                                <dd>{svc.raw.http.title}</dd>
                              </div>
                            )}
                            {svc.raw.ssl?.cert?.subject?.CN && (
                              <div>
                                <dt>TLS Subject CN</dt>
                                <dd className="mono">{svc.raw.ssl.cert.subject.CN}</dd>
                              </div>
                            )}
                            {svc.raw.ssh?.fingerprint && (
                              <div>
                                <dt>SSH Fingerprint</dt>
                                <dd className="mono">{svc.raw.ssh.fingerprint}</dd>
                              </div>
                            )}
                          </dl>
                          {svc.raw.data && <pre className="code-pre">{svc.raw.data}</pre>}
                        </>
                      ) : svc.stored ? (
                        <>
                          <div className="mono" style={{ fontSize: 11.5, color: "var(--ink-secondary)" }}>
                            Job #{svc.stored.hostJobId} · Updated: {formatDbTimestamp(svc.stored.jobUpdatedAt)}
                          </div>
                          <pre className="code-pre">{svc.stored.detail}</pre>
                        </>
                      ) : null}
                    </div>
                  </details>
                ))}
                {filteredServices.length === 0 && (
                  <p style={{ color: "var(--ink-muted)" }}>No service observations match this filter.</p>
                )}
              </div>
            </>
          )}

          {!loading && loaded && activeTab === "cves" && (
            <>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input
                  type="search"
                  className="field-input"
                  style={{ flex: "1 1 200px" }}
                  placeholder="Filter CVE ID, port or summary"
                  value={cveQuery}
                  onChange={(e) => setCveQuery(e.target.value)}
                />
                <select className="field-select" value={cveBand} onChange={(e) => setCveBand(e.target.value)}>
                  <option value="all">All CVSS scores</option>
                  <option value="high">7.0 or above</option>
                  <option value="medium">4.0 – 6.9</option>
                  <option value="low">Below 4.0</option>
                  <option value="unknown">Not supplied</option>
                </select>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {filteredCves.map((v) => (
                  <details key={v.id} className="detail-card">
                    <summary>
                      <strong className="mono">{v.id}</strong>
                      <span className={`badge ${v.score !== null && v.score >= 7 ? "badge-coral" : "badge-cyan"}`}>
                        {v.score !== null ? `CVSS ${v.score.toFixed(1)}` : "Unscored"}
                      </span>
                    </summary>
                    <div className="detail-card-body">
                      <p style={{ fontSize: 13, color: "var(--ink-secondary)" }}>
                        {v.summary || "No summary included in this Shodan record."}
                      </p>
                      <dl className="facts-grid">
                        <div>
                          <dt>Ports</dt>
                          <dd className="mono">{v.ports.length ? v.ports.join(", ") : "Host-level report"}</dd>
                        </div>
                        <div>
                          <dt>Provider Verified</dt>
                          <dd>{v.verified === null ? "Not supplied" : v.verified ? "Yes" : "No"}</dd>
                        </div>
                      </dl>
                    </div>
                  </details>
                ))}
                {filteredCves.length === 0 && (
                  <p style={{ color: "var(--ink-muted)" }}>No Shodan-reported CVEs match this filter.</p>
                )}
              </div>
            </>
          )}

          {!loading && loaded && activeTab === "traffic" && (
            <>
              <p style={{ fontSize: 12.5, color: "var(--ink-secondary)" }}>
                Newest request IDs first. Requests that included an HTTP body show a byte-size badge and can be expanded inline as UTF-8 text + Hex dump.
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {allRequests.map((req) => {
                  const loadedBody = bodies[req.requestId];
                  const hasBody = (req.bodyLength ?? 0) > 0;
                  const prettyBody = loadedBody ? tryPrettyFormat(loadedBody.decodedText) : null;
                  const bodyBytes = loadedBody ? decodeBase64Bytes(loadedBody.base64) : null;
                  const hex = bodyBytes ? buildHexDump(bodyBytes, 2048) : null;
                  return (
                    <details key={req.requestId} className="detail-card">
                      <summary>
                        <span className="mono truncate" style={{ fontSize: 12 }}>
                          #{req.requestId}{" "}
                          <strong style={{ color: "var(--accent-gold)" }}>{req.method}</strong>{" "}
                          {req.target || "(empty)"}
                        </span>
                        <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                          {hasBody && (
                            <span className="badge badge-coral">Body {formatBytes(req.bodyLength!)}</span>
                          )}
                          <span className="mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                            {formatDbTimestamp(req.createdDate)}
                          </span>
                        </span>
                      </summary>
                      <div className="detail-card-body">
                        <pre className="code-pre">
                          {`Time:   ${formatDbTimestamp(req.createdDate)}\nHost:   ${req.targetHost ?? "(not recorded)"}\nMethod: ${req.method}\nPath:   ${req.target}\nQuery:  ${req.queryString ?? ""}\nType:   ${req.contentType ?? "(not recorded)"}`}
                        </pre>
                        {hasBody && !loadedBody && (
                          <button
                            type="button"
                            className="btn"
                            disabled={loadingBodyId === req.requestId}
                            onClick={() => inspectRequestBody(req.requestId)}
                          >
                            {loadingBodyId === req.requestId
                              ? "Loading raw body..."
                              : `Inspect ${formatBytes(req.bodyLength!)} request body`}
                          </button>
                        )}
                        {loadedBody && (
                          <>
                            <div className="eyebrow">Decoded Body ({loadedBody.encodingGuess})</div>
                            {prettyBody && <pre className="code-pre">{prettyBody.formatted}</pre>}
                            {hex && hex.lines.length > 0 && (
                              <div className="hex-dump">
                                {hex.lines.map((line) => (
                                  <div key={line.offset} className="hex-line">
                                    <span className="hex-offset">{line.offset}</span>
                                    <span className="hex-bytes">{line.hexLeft}</span>
                                    <span className="hex-bytes">{line.hexRight}</span>
                                    <span className="hex-ascii">{line.ascii}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </details>
                  );
                })}
                {allRequests.length === 0 && (
                  <p style={{ color: "var(--ink-muted)" }}>No captured requests in this window.</p>
                )}
              </div>
              {nextCursor && (
                <button
                  type="button"
                  className="btn"
                  disabled={loadingMoreReqs}
                  onClick={loadOlderRequests}
                >
                  {loadingMoreReqs ? "Loading older requests..." : "Load older requests"}
                </button>
              )}
            </>
          )}

          {!loading && loaded && activeTab === "raw" && (
            <>
              <p style={{ fontSize: 12.5, color: "var(--ink-secondary)" }}>
                Complete stored provider evidence without field removal (Shodan JSON, Nmap XML envelope, or Artex task output).
              </p>
              {storedJobs.length === 0 ? (
                <p style={{ color: "var(--ink-muted)" }}>No raw recon evidence is stored for this host.</p>
              ) : (
                <>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <select
                      className="field-select"
                      style={{ flex: "1 1 260px" }}
                      value={selectedRawJobId ?? ""}
                      onChange={(e) => setSelectedRawJobId(Number(e.target.value))}
                    >
                      {storedJobs.map((job) => (
                        <option key={job.hostJobId} value={job.hostJobId}>
                          {job.provider} job #{job.hostJobId}
                          {job.statusCode ? ` (HTTP ${job.statusCode})` : ""} · {formatUtc(job.retrievedAtUtc)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={selectedRawJobId === null || rawLoading}
                      onClick={() => selectedRawJobId !== null && loadRawJob(selectedRawJobId)}
                    >
                      {rawLoading ? "Loading..." : "Load full JSON"}
                    </button>
                    {selectedRawJobId !== null && (
                      <a
                        className="btn"
                        href={api.evidenceDownloadUrl(loaded.hostId, selectedRawJobId)}
                        style={{ textDecoration: "none" }}
                      >
                        <Download size={14} /> Download
                      </a>
                    )}
                  </div>
                  {rawError && <div className="error-banner">{rawError}</div>}
                  {formattedSelectedRaw && <pre className="code-pre">{formattedSelectedRaw}</pre>}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
