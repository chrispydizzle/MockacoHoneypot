import { useMemo, useState } from "react";
import { Search, ShieldAlert } from "lucide-react";
import type { ExplorerSurface } from "../types/api";
import {
  attackStatusLabel,
  attackTypeLabel,
  formatDbTimestamp,
  formatNumber
} from "../lib/analytics";

interface ExposureAtlasViewProps {
  surface: ExplorerSurface | null;
  loading: boolean;
  error: string | null;
  onInspectHost: (hostId: number) => void;
  onSearchIntelligence: (query: string) => void;
}

export function ExposureAtlasView({
  surface,
  loading,
  error,
  onInspectHost,
  onSearchIntelligence
}: ExposureAtlasViewProps) {
  const [band, setBand] = useState("all");
  const [cveQuery, setCveQuery] = useState("");

  const filteredCves = useMemo(() => {
    const q = cveQuery.trim().toLowerCase();
    return (surface?.vulnerabilities ?? []).filter((v) => {
      if (q && !v.cveId.toLowerCase().includes(q) && !(v.summary ?? "").toLowerCase().includes(q)) {
        return false;
      }
      if (band === "all") return true;
      if (band === "unscored") return v.maxCvss === null;
      if (v.maxCvss === null) return false;
      if (band === "critical") return v.maxCvss >= 9.0;
      if (band === "high") return v.maxCvss >= 7.0 && v.maxCvss < 9.0;
      if (band === "medium") return v.maxCvss >= 4.0 && v.maxCvss < 7.0;
      if (band === "low") return v.maxCvss < 4.0;
      return true;
    });
  }, [surface, band, cveQuery]);

  const maxPortHosts = Math.max(1, ...(surface?.ports.map((p) => p.distinctHosts) ?? [1]));

  return (
    <>
      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}

      {loading && !surface && (
        <div className="panel" style={{ padding: 28, display: "flex", alignItems: "center", gap: 12 }}>
          <div className="spinner" />
          <span>Aggregating 80,000+ port discoveries and Shodan CVE records...</span>
        </div>
      )}

      {surface && (
        <>
          {/* CVSS Severity Distribution Bands */}
          <div className="kpi-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))" }}>
            {surface.cvssBands.map((b) => {
              const selected = band === b.key;
              const accent =
                b.key === "critical"
                  ? "var(--accent-coral)"
                  : b.key === "high"
                    ? "var(--accent-gold)"
                    : b.key === "medium"
                      ? "var(--accent-cyan)"
                      : "var(--ink-secondary)";
              return (
                <button
                  key={b.key}
                  type="button"
                  className="kpi-card"
                  style={{
                    textAlign: "left",
                    borderColor: selected ? accent : undefined,
                    boxShadow: selected ? `0 0 0 1px ${accent}` : undefined
                  }}
                  aria-pressed={selected}
                  onClick={() => setBand(selected ? "all" : b.key)}
                >
                  <span className="eyebrow" style={{ color: accent }}>
                    {b.label}
                  </span>
                  <strong>{formatNumber(b.distinctCves)} CVEs</strong>
                  <small>{formatNumber(b.hostAssociations)} host associations</small>
                </button>
              );
            })}
          </div>

          <div className="two-col-grid">
            {/* Reported CVE Directory */}
            <section className="panel" aria-labelledby="cve-atlas-title">
              <div className="panel-header">
                <div>
                  <div className="eyebrow">Shodan-reported associations</div>
                  <h2 id="cve-atlas-title" className="panel-title">
                    Top Reported CVEs ({filteredCves.length})
                  </h2>
                </div>
                <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
                  <Search size={13} style={{ position: "absolute", left: 9, color: "var(--ink-muted)", pointerEvents: "none" }} />
                  <input
                    type="search"
                    className="field-input"
                    style={{ paddingLeft: 28, width: 220 }}
                    placeholder="Filter CVE ID or keyword"
                    value={cveQuery}
                    onChange={(e) => setCveQuery(e.target.value)}
                  />
                </div>
              </div>

              <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 8, maxHeight: 620, overflowY: "auto" }}>
                {filteredCves.map((cve) => {
                  const scoreTone =
                    cve.maxCvss === null
                      ? ""
                      : cve.maxCvss >= 9
                        ? "badge-coral"
                        : cve.maxCvss >= 7
                          ? "badge-gold"
                          : "badge-cyan";
                  return (
                    <details key={cve.cveId} className="detail-card">
                      <summary>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <ShieldAlert size={14} color={cve.maxCvss && cve.maxCvss >= 7 ? "#ff5c77" : "#98a3b8"} />
                          <strong className="mono">{cve.cveId}</strong>
                          <span className={`badge ${scoreTone}`}>
                            {cve.maxCvss !== null ? `CVSS ${cve.maxCvss.toFixed(1)}` : "Unscored"}
                          </span>
                        </div>
                        <span className="badge badge-cyan">{formatNumber(cve.hostCount)} hosts</span>
                      </summary>
                      <div className="detail-card-body">
                        <p style={{ fontSize: 13, color: "var(--ink-secondary)" }}>
                          {cve.summary || "No summary was supplied by Shodan for this record."}
                        </p>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => onSearchIntelligence(cve.cveId)}
                          >
                            List all {formatNumber(cve.hostCount)} hosts in Intelligence Vault
                          </button>
                          {cve.sampleHostIds.slice(0, 5).map((id) => (
                            <button key={id} type="button" className="btn" onClick={() => onInspectHost(id)}>
                              Host #{id}
                            </button>
                          ))}
                        </div>
                      </div>
                    </details>
                  );
                })}
                {filteredCves.length === 0 && (
                  <p style={{ color: "var(--ink-muted)", padding: 14 }}>No reported CVEs match this filter.</p>
                )}
              </div>
            </section>

            {/* Exposed Port Spectrum */}
            <section className="panel" aria-labelledby="port-spectrum-title">
              <div className="panel-header">
                <div>
                  <div className="eyebrow">80,373 Nmap & Shodan Discoveries</div>
                  <h2 id="port-spectrum-title" className="panel-title">
                    Most Exposed Ports (Top {surface.ports.length})
                  </h2>
                </div>
                <span className="badge">Nmap + Shodan</span>
              </div>

              <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 7, maxHeight: 620, overflowY: "auto" }}>
                {surface.ports.map((port) => {
                  const pct = (port.distinctHosts * 100) / maxPortHosts;
                  return (
                    <div
                      key={port.portNumber}
                      className="rank-row"
                      style={{
                        ["--bar-pct" as string]: `${pct}%`,
                        ["--bar-bg" as string]: "rgba(56, 217, 245, 0.14)",
                        cursor: "default"
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                        <span className="badge badge-gold" style={{ minWidth: 56, justifyContent: "center" }}>
                          :{port.portNumber}
                        </span>
                        <span className="mono truncate" style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
                          {port.topService || "unidentified"}
                        </span>
                      </div>
                      <div className="mono" style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                        <strong>{formatNumber(port.distinctHosts)}</strong>{" "}
                        <span style={{ color: "var(--ink-muted)" }}>
                          hosts ({formatNumber(port.nmapObservations)}N / {formatNumber(port.shodanObservations)}S)
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Optional Attack Layer Telemetry when dbo.Attack exists */}
          {surface.attacks.available && surface.attacks.totalAttacks > 0 && (
            <section className="panel" aria-labelledby="attack-layer-title">
              <div className="panel-header">
                <div>
                  <div className="eyebrow">Automated Attack Layer (dbo.Attack)</div>
                  <h2 id="attack-layer-title" className="panel-title">
                    {formatNumber(surface.attacks.totalAttacks)} runs across{" "}
                    {formatNumber(surface.attacks.distinctHosts)} hosts
                  </h2>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <span className="badge badge-mint">{formatNumber(surface.attacks.succeeded)} succeeded</span>
                  <span className="badge badge-coral">{formatNumber(surface.attacks.failed)} failed</span>
                  <span className="badge badge-gold">{formatNumber(surface.attacks.findingsCount)} findings</span>
                </div>
              </div>
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Attack ID</th>
                      <th>Target Host</th>
                      <th>Name</th>
                      <th>Type</th>
                      <th>Status</th>
                      <th>Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {surface.attacks.recentAttacks.map((a) => {
                      const statusInfo = attackStatusLabel(a.status);
                      return (
                        <tr key={a.attackId}>
                          <td className="mono">#{a.attackId}</td>
                          <td>
                            <button type="button" className="ip-link" onClick={() => onInspectHost(a.hostId)}>
                              {a.ipAddress}
                            </button>
                          </td>
                          <td className="mono" style={{ fontSize: 12 }}>
                            {a.attackName}
                          </td>
                          <td>
                            <span className="badge">{attackTypeLabel(a.attackType)}</span>
                          </td>
                          <td>
                            <span className={`badge ${statusInfo.tone !== "neutral" ? `badge-${statusInfo.tone}` : ""}`}>
                              {statusInfo.label}
                            </span>
                          </td>
                          <td className="mono" style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
                            {formatDbTimestamp(a.createdAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}
