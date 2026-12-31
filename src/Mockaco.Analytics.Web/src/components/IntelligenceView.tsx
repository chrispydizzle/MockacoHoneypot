import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { api } from "../api/client";
import type { ExplorerTimeline, IntelligenceCollection } from "../types/api";
import { useCommittedAsync } from "../hooks/useAsyncResource";
import { formatDbTimestamp, formatNumber, lookupState } from "../lib/analytics";

interface IntelligenceViewProps {
  externalSearch: string;
  onExternalSearchConsumed: () => void;
  timeline: ExplorerTimeline | null;
  refreshSignal: number;
  selectedHostId: number | null;
  onInspectHost: (hostId: number) => void;
}

interface IntelQuery {
  query: string;
  status: string;
  sort: string;
  page: number;
}

export function IntelligenceView({
  externalSearch,
  onExternalSearchConsumed,
  timeline,
  refreshSignal,
  selectedHostId,
  onInspectHost
}: IntelligenceViewProps) {
  const [searchInput, setSearchInput] = useState("");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("last-seen");
  const [page, setPage] = useState(0);

  const { state, run } = useCommittedAsync<IntelligenceCollection, IntelQuery>(
    (params, signal) => api.getIntelligence(params, signal)
  );

  useEffect(() => {
    if (externalSearch) {
      setSearchInput(externalSearch);
      setStatus("all");
      setPage(0);
      onExternalSearchConsumed();
    }
  }, [externalSearch, onExternalSearchConsumed]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void run({ query: searchInput, status, sort, page });
    }, 180);
    return () => clearTimeout(timer);
  }, [searchInput, status, sort, page, refreshSignal, run]);

  const data = state.data;
  const summary = data?.summary;
  const lookedUp = summary ? summary.shodanAvailable + summary.shodanNoData : 0;
  const coveragePct = summary && summary.totalHosts ? (lookedUp * 100) / summary.totalHosts : 0;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="eyebrow">Source IPs</span>
          <strong>{summary ? formatNumber(summary.totalHosts) : "—"}</strong>
          <small>{summary ? `${formatNumber(summary.nmapCompleted)} completed Nmap scans` : "Reading collection..."}</small>
        </div>
        <div className="kpi-card">
          <span className="eyebrow">Captured requests</span>
          <strong style={{ color: "var(--accent-gold)" }}>{summary ? formatNumber(summary.totalRequests) : "—"}</strong>
          <small>{summary ? `${formatNumber(summary.serviceObservations)} service observations` : "All recorded traffic"}</small>
        </div>
        <div className="kpi-card">
          <span className="eyebrow">Shodan profiles</span>
          <strong style={{ color: "var(--accent-mint)" }}>{summary ? formatNumber(summary.shodanAvailable) : "—"}</strong>
          <small>{summary ? `${formatNumber(summary.shodanNoData)} lookups returned 404 no data` : "Stored lookups"}</small>
        </div>
        <div className="kpi-card">
          <span className="eyebrow">Hosts with reported CVEs</span>
          <strong style={{ color: "var(--accent-coral)" }}>{summary ? formatNumber(summary.hostsWithCves) : "—"}</strong>
          <small>Provider-reported associations, not confirmed exploits</small>
        </div>
      </div>

      <div className="three-col-grid">
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="eyebrow">Reported geography</div>
              <h3 className="panel-title">Top countries</h3>
            </div>
            <span className="badge">Click to filter</span>
          </div>
          <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 6 }}>
            {(data?.countries ?? []).map((item) => {
              const max = data?.countries[0]?.hosts || 1;
              return (
                <button
                  key={item.name}
                  type="button"
                  className="rank-row"
                  style={{ ["--bar-pct" as string]: `${(item.hosts * 100) / max}%` }}
                  onClick={() => {
                    setSearchInput(item.name);
                    setStatus("all");
                    setPage(0);
                  }}
                >
                  <span className="truncate">{item.name}</span>
                  <span className="mono">{formatNumber(item.hosts)}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="eyebrow">Network ownership</div>
              <h3 className="panel-title">Top organizations</h3>
            </div>
            <span className="badge">Click to filter</span>
          </div>
          <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 6 }}>
            {(data?.organizations ?? []).map((item) => {
              const max = data?.organizations[0]?.hosts || 1;
              return (
                <button
                  key={item.name}
                  type="button"
                  className="rank-row"
                  style={{
                    ["--bar-pct" as string]: `${(item.hosts * 100) / max}%`,
                    ["--bar-bg" as string]: "rgba(240, 180, 41, 0.14)"
                  }}
                  onClick={() => {
                    setSearchInput(item.name);
                    setStatus("all");
                    setPage(0);
                  }}
                >
                  <span className="truncate">{item.name}</span>
                  <span className="mono">{formatNumber(item.hosts)}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="eyebrow">Recon pipeline coverage</div>
              <h3 className="panel-title">Providers & evidence</h3>
            </div>
            <span className="badge badge-mint">{coveragePct.toFixed(1)}% Shodan</span>
          </div>
          <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ height: 8, borderRadius: 99, background: "var(--bg-void)", overflow: "hidden", border: "1px solid var(--border-subtle)" }}>
              <div
                style={{
                  width: `${Math.min(100, coveragePct)}%`,
                  height: "100%",
                  background: "linear-gradient(90deg, var(--accent-mint), var(--accent-cyan))"
                }}
              />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {(timeline?.providers ?? []).map((p) => (
                <div
                  key={p.provider}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "6px 9px",
                    borderRadius: 6,
                    background: "var(--bg-void)",
                    border: "1px solid var(--border-subtle)",
                    fontSize: 12
                  }}
                >
                  <strong>{p.provider}</strong>
                  <span className="mono" style={{ color: "var(--ink-secondary)", fontSize: 11 }}>
                    {formatNumber(p.completed)} done · {formatNumber(p.evidenceRecords)} raw
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      <section className="panel" aria-labelledby="vault-title">
        <div className="panel-header">
          <div>
            <div className="eyebrow">All-time source inventory</div>
            <h2 id="vault-title" className="panel-title">
              Intelligence Vault {data ? `(${formatNumber(data.total)} matching)` : ""}
            </h2>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
              <Search size={13} style={{ position: "absolute", left: 9, color: "var(--ink-muted)", pointerEvents: "none" }} />
              <input
                type="search"
                className="field-input"
                style={{ paddingLeft: 28, width: 290 }}
                placeholder="Search IP, org, ASN, country, hostname, CVE"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setPage(0);
                }}
              />
            </div>
            <select
              className="field-select"
              aria-label="Evidence status filter"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(0);
              }}
            >
              <option value="all">All hosts</option>
              <option value="available">Shodan available</option>
              <option value="cves">Reported CVEs</option>
              <option value="services">Observed ports</option>
              <option value="no-data">Shodan no data (404)</option>
              <option value="unqueried">No stored lookup</option>
              <option value="pending">Pending / running</option>
              <option value="failed">Failed lookups</option>
            </select>
            <select
              className="field-select"
              aria-label="Sort hosts"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(0);
              }}
            >
              <option value="last-seen">Latest request</option>
              <option value="requests">Most requests</option>
              <option value="ports">Most ports</option>
              <option value="cves">Most reported CVEs</option>
            </select>
            {(searchInput || status !== "all" || sort !== "last-seen") && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setSearchInput("");
                  setStatus("all");
                  setSort("last-seen");
                  setPage(0);
                }}
              >
                <X size={13} /> Reset
              </button>
            )}
          </div>
        </div>

        {state.error && (
          <div className="error-banner" style={{ margin: 14 }} role="alert">
            {state.error}
          </div>
        )}

        <div className="data-table-wrap">
          <table className="data-table" aria-busy={state.loading}>
            <thead>
              <tr>
                <th>Source IP</th>
                <th>Network & location</th>
                <th className="numeric">Requests</th>
                <th className="numeric">Ports</th>
                <th className="numeric">CVEs</th>
                <th>Shodan</th>
                <th>Last request</th>
              </tr>
            </thead>
            <tbody>
              {(data?.hosts ?? []).map((host) => {
                const lookup = lookupState(host);
                return (
                  <tr key={host.hostId} className={selectedHostId === host.hostId ? "active-row" : undefined}>
                    <td>
                      <button type="button" className="ip-link" onClick={() => onInspectHost(host.hostId)}>
                        {host.ipAddress}
                      </button>
                      <div className="mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                        #{host.hostId}
                      </div>
                    </td>
                    <td>
                      <div>{host.organization || <span style={{ color: "var(--ink-muted)" }}>Organization not reported</span>}</div>
                      <div className="mono" style={{ fontSize: 11, color: "var(--ink-secondary)" }}>
                        {[host.asn, host.city, host.country].filter(Boolean).join(" · ") || "No ASN or location"}
                      </div>
                    </td>
                    <td className="numeric">{formatNumber(host.requests)}</td>
                    <td className="numeric">{formatNumber(host.portCount)}</td>
                    <td className="numeric">
                      {host.cveCount > 0 ? (
                        <span className="badge badge-coral">{formatNumber(host.cveCount)}</span>
                      ) : (
                        <span style={{ color: "var(--ink-muted)" }}>0</span>
                      )}
                    </td>
                    <td>
                      <span className={`badge ${lookup.tone !== "neutral" ? `badge-${lookup.tone}` : ""}`}>
                        {lookup.label}
                      </span>
                    </td>
                    <td className="mono" style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
                      {host.lastSeen ? formatDbTimestamp(host.lastSeen) : "No requests"}
                    </td>
                  </tr>
                );
              })}
              {(!data || data.hosts.length === 0) && (
                <tr>
                  <td colSpan={7} style={{ textAlign: "center", padding: 28, color: "var(--ink-muted)" }}>
                    {state.loading ? "Querying intelligence vault..." : "No hosts match these filters."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="pagination-bar">
          <span>
            {data && data.total > 0
              ? `${formatNumber(data.page * data.pageSize + 1)}–${formatNumber(
                  Math.min((data.page + 1) * data.pageSize, data.total)
                )} of ${formatNumber(data.total)} hosts`
              : "0 hosts"}
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button type="button" className="btn" disabled={page === 0 || state.loading} onClick={() => setPage((p) => p - 1)}>
              <ChevronLeft size={14} /> Previous
            </button>
            <span className="mono">
              Page {(data?.page ?? page) + 1} / {formatNumber(totalPages)}
            </span>
            <button
              type="button"
              className="btn"
              disabled={!data || data.page >= totalPages - 1 || state.loading}
              onClick={() => setPage((p) => p + 1)}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
