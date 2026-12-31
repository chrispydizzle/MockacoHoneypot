import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Globe2, Network, Orbit, Search, X } from "lucide-react";
import type {
  AnalysisSnapshot,
  DateWindow,
  ExplorerGeo,
  ExplorerTimeline,
  GeoCluster,
  SimilarSource
} from "../types/api";
import {
  FAMILY_PALETTE,
  NO_OBSERVATIONS,
  buildMatrix,
  familyColor,
  filterSources,
  formatCompact,
  formatDbTimestamp,
  formatNumber
} from "../lib/analytics";
import { GalaxyCanvas } from "./GalaxyCanvas";
import { WorldSignalCanvas } from "./WorldSignalCanvas";
import { ResonanceView } from "./ResonanceView";
import { ChronometerBar } from "./ChronometerBar";

export type ObservatoryLens = "galaxy" | "world" | "resonance";

interface ObservatoryViewProps {
  snapshot: AnalysisSnapshot | null;
  snapshotLoading: boolean;
  snapshotError: string | null;
  committedWindow: DateWindow;
  draftWindow: DateWindow;
  onDraftWindowChange: (next: DateWindow) => void;
  onApplyWindow: (next: DateWindow) => void;
  timeline: ExplorerTimeline | null;
  timelineLoading: boolean;
  geo: ExplorerGeo | null;
  geoLoading: boolean;
  selectedHostId: number | null;
  neighbors: readonly SimilarSource[];
  onInspectHost: (hostId: number) => void;
  onSearchIntelligence: (query: string) => void;
}

export function ObservatoryView({
  snapshot,
  snapshotLoading,
  snapshotError,
  committedWindow,
  draftWindow,
  onDraftWindowChange,
  onApplyWindow,
  timeline,
  timelineLoading,
  geo,
  geoLoading,
  selectedHostId,
  neighbors,
  onInspectHost,
  onSearchIntelligence
}: ObservatoryViewProps) {
  const [lens, setLens] = useState<ObservatoryLens>("galaxy");
  const [galaxyMode, setGalaxyMode] = useState<"groups" | "sources">("groups");
  const [spread, setSpread] = useState(true);
  const [query, setQuery] = useState("");
  const [minimum, setMinimum] = useState(1);
  const [family, setFamily] = useState<string | null>(null);
  const [service, setService] = useState<string | null>(null);
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [selectedCluster, setSelectedCluster] = useState<GeoCluster | null>(null);
  const [tablePage, setTablePage] = useState(0);

  const sources = snapshot?.sources ?? [];

  const cohort = useMemo(
    () => filterSources(sources, { query, minimum, fingerprint }),
    [sources, query, minimum, fingerprint]
  );

  const matrix = useMemo(() => buildMatrix(cohort), [cohort]);

  const matched = useMemo(
    () =>
      filterSources(cohort, { family, service }).sort(
        (a, b) => b.requests - a.requests || a.hostId - b.hostId
      ),
    [cohort, family, service]
  );

  const matchedIds = useMemo(() => new Set(matched.map((s) => s.hostId)), [matched]);

  const availableFamilies = useMemo(() => {
    const present = new Set<string>();
    for (const s of sources) {
      for (const f of s.families) present.add(f);
    }
    return Object.keys(FAMILY_PALETTE).filter((f) => present.has(f));
  }, [sources]);

  const topFingerprints = useMemo(() => {
    const map = new Map<string, { id: string; label: string; family: string; count: number; requests: number }>();
    for (const s of matched) {
      let item = map.get(s.fingerprint);
      if (!item) {
        item = { id: s.fingerprint, label: s.fingerprintLabel, family: s.dominantFamily, count: 0, requests: 0 };
        map.set(s.fingerprint, item);
      }
      item.count++;
      item.requests += s.requests;
    }
    return [...map.values()].sort((a, b) => b.count - a.count || b.requests - a.requests).slice(0, 10);
  }, [matched]);

  const pageSize = 25;
  const totalPages = Math.max(1, Math.ceil(matched.length / pageSize));
  const safePage = Math.min(tablePage, totalPages - 1);
  const pageRows = matched.slice(safePage * pageSize, (safePage + 1) * pageSize);

  const hasFilter = Boolean(family || service || fingerprint || query || minimum > 1);
  const totalMatchedReqs = useMemo(() => matched.reduce((acc, s) => acc + s.requests, 0), [matched]);

  const clearFilters = () => {
    setQuery("");
    setMinimum(1);
    setFamily(null);
    setService(null);
    setFingerprint(null);
    setTablePage(0);
  };

  return (
    <>
      {snapshotError && (
        <div className="error-banner" role="alert">
          {snapshotError}
          {snapshot ? " The previously committed snapshot remains active." : ""}
        </div>
      )}

      <div className="observatory-grid">
        <div className="stage-column">
          <section className="stage-frame" aria-label="Interactive spatial observatory">
            <div className="stage-toolbar">
              <div className="lens-switcher" role="group" aria-label="Spatial projection lens">
                <button
                  type="button"
                  className="lens-btn"
                  aria-pressed={lens === "galaxy"}
                  onClick={() => setLens("galaxy")}
                >
                  <Orbit size={14} />
                  <span>Behavioral Galaxy</span>
                </button>
                <button
                  type="button"
                  className="lens-btn"
                  aria-pressed={lens === "world"}
                  onClick={() => setLens("world")}
                >
                  <Globe2 size={14} />
                  <span>World Signal Map</span>
                </button>
                <button
                  type="button"
                  className="lens-btn"
                  aria-pressed={lens === "resonance"}
                  onClick={() => setLens("resonance")}
                >
                  <Network size={14} />
                  <span>Resonance Matrix</span>
                </button>
              </div>

              <div className="stage-filters">
                <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
                  <Search
                    size={13}
                    style={{ position: "absolute", left: 9, color: "var(--ink-muted)", pointerEvents: "none" }}
                  />
                  <input
                    type="search"
                    className="field-input"
                    style={{ paddingLeft: 28, width: 195 }}
                    placeholder="Filter IP or host ID"
                    aria-label="Filter sources by IP address or host ID"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setTablePage(0);
                    }}
                  />
                </div>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--ink-secondary)" }}>
                  Min reqs
                  <input
                    type="number"
                    min={1}
                    step={1}
                    className="field-input mono"
                    style={{ width: 76 }}
                    value={minimum}
                    onChange={(e) => {
                      setMinimum(Math.max(1, Number(e.target.value) || 1));
                      setTablePage(0);
                    }}
                  />
                </label>
                {hasFilter && (
                  <button type="button" className="btn btn-ghost" onClick={clearFilters}>
                    <X size={13} />
                    <span>Clear</span>
                  </button>
                )}
              </div>
            </div>

            {lens === "galaxy" && (
              <GalaxyCanvas
                sources={sources}
                matchedIds={matchedIds}
                selectedHostId={selectedHostId}
                selectedFingerprint={fingerprint}
                neighbors={neighbors}
                explainedVariance={snapshot?.explainedVariance ?? 0}
                mode={galaxyMode}
                spread={spread}
                onModeChange={setGalaxyMode}
                onSpreadChange={setSpread}
                onSelectFingerprint={(fp) => {
                  setFingerprint((prev) => (prev === fp ? null : fp));
                  setTablePage(0);
                }}
                onSelectSource={(id) => onInspectHost(id)}
                loading={snapshotLoading && !sources.length}
                emptyMessage={
                  !snapshotLoading && snapshot && !sources.length
                    ? "No captured requests in this date window. Try All time."
                    : undefined
                }
              />
            )}

            {lens === "world" && (
              <WorldSignalCanvas
                geo={geo}
                loading={geoLoading}
                selectedClusterKey={selectedCluster?.key ?? null}
                onSelectCluster={setSelectedCluster}
              />
            )}

            {lens === "resonance" && (
              <ResonanceView
                matrix={matrix}
                selectedFamily={family}
                selectedService={service}
                onSelectFamily={(next) => {
                  setFamily(next);
                  setTablePage(0);
                }}
                onSelectService={(next) => {
                  setService(next);
                  setTablePage(0);
                }}
                onSelectCell={(rowFamily, colService) => {
                  const same = family === rowFamily && service === colService;
                  setFamily(same ? null : rowFamily);
                  setService(same ? null : colService);
                  setTablePage(0);
                }}
              />
            )}

            {/* Family Filter Dock */}
            {lens !== "world" && (
              <div className="family-dock" role="group" aria-label="Filter by requested endpoint family">
                <span className="mono" style={{ fontSize: 11, color: "var(--ink-muted)", marginRight: 4 }}>
                  FAMILIES:
                </span>
                {availableFamilies.map((fam) => {
                  const pressed = family === fam;
                  return (
                    <button
                      key={fam}
                      type="button"
                      className="family-chip"
                      aria-pressed={pressed}
                      style={{ ["--chip-color" as string]: familyColor(fam) }}
                      onClick={() => {
                        setFamily(pressed ? null : fam);
                        setTablePage(0);
                      }}
                    >
                      <span className="chip-dot" />
                      <span>{fam}</span>
                    </button>
                  );
                })}
                {service && (
                  <span className="badge badge-cyan">
                    Service: {service === NO_OBSERVATIONS ? "No observations" : service}
                    <button
                      type="button"
                      aria-label="Remove service filter"
                      style={{ background: "none", border: "none", padding: 0, display: "inline-flex" }}
                      onClick={() => setService(null)}
                    >
                      <X size={11} />
                    </button>
                  </span>
                )}
              </div>
            )}
          </section>

          <ChronometerBar
            timeline={timeline}
            loading={timelineLoading}
            committedWindow={committedWindow}
            draftWindow={draftWindow}
            onDraftChange={onDraftWindowChange}
            onApplyWindow={onApplyWindow}
            snapshotLoading={snapshotLoading}
          />
        </div>

        {/* Right Telemetry & Cohort Sidebar */}
        <aside className="panel cohort-sidebar" aria-label="Active cohort telemetry">
          <div className="panel-header">
            <div>
              <div className="eyebrow">{lens === "world" && selectedCluster ? "Selected Geo Beacon" : "Active Cohort"}</div>
              <h2 className="panel-title">
                {lens === "world" && selectedCluster
                  ? [selectedCluster.city, selectedCluster.country].filter(Boolean).join(", ")
                  : committedWindow.from || committedWindow.before
                    ? `${committedWindow.from || "start"} → ${committedWindow.before || "now"}`
                    : "All-time signal field"}
              </h2>
            </div>
            {lens === "world" && selectedCluster && (
              <button type="button" className="btn btn-icon btn-ghost" aria-label="Clear beacon" onClick={() => setSelectedCluster(null)}>
                <X size={14} />
              </button>
            )}
          </div>

          <div className="sidebar-body">
            {lens === "world" && selectedCluster ? (
              <>
                <div className="stat-strip">
                  <div className="mini-stat">
                    <div className="mini-stat-label">Geolocated hosts</div>
                    <div className="mini-stat-value">{formatNumber(selectedCluster.hostCount)}</div>
                  </div>
                  <div className="mini-stat">
                    <div className="mini-stat-label">Captured reqs</div>
                    <div className="mini-stat-value">{formatCompact(selectedCluster.requestCount)}</div>
                  </div>
                  <div className="mini-stat">
                    <div className="mini-stat-label">Hosts w/ CVEs</div>
                    <div className="mini-stat-value" style={{ color: "var(--accent-coral)" }}>
                      {formatNumber(selectedCluster.cveHostCount)}
                    </div>
                  </div>
                  <div className="mini-stat">
                    <div className="mini-stat-label">Coordinates</div>
                    <div className="mini-stat-value mono" style={{ fontSize: 13, paddingTop: 4 }}>
                      {selectedCluster.latitude.toFixed(2)}, {selectedCluster.longitude.toFixed(2)}
                    </div>
                  </div>
                </div>

                {selectedCluster.topOrg && (
                  <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
                    Top organization: <strong style={{ color: "var(--ink-primary)" }}>{selectedCluster.topOrg}</strong>
                  </div>
                )}

                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onSearchIntelligence(selectedCluster.city || selectedCluster.country)}
                >
                  Open {selectedCluster.city || selectedCluster.country} in Intelligence Vault
                </button>

                <div>
                  <div className="eyebrow" style={{ marginBottom: 6 }}>
                    Busiest hosts at this beacon
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {selectedCluster.sampleHostIds.map((id) => {
                      const match = sources.find((s) => s.hostId === id);
                      return (
                        <button
                          key={id}
                          type="button"
                          className={`list-item-btn ${selectedHostId === id ? "selected" : ""}`}
                          onClick={() => onInspectHost(id)}
                        >
                          <span className="mono">{match ? match.ipAddress : `Host #${id}`}</span>
                          <span className="badge badge-cyan">
                            {match ? `${formatNumber(match.requests)} reqs` : "Inspect"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="stat-strip">
                  <div className="mini-stat">
                    <div className="mini-stat-label">Matching hosts</div>
                    <div className="mini-stat-value" style={{ color: "var(--accent-cyan)" }}>
                      {formatNumber(matched.length)}
                    </div>
                  </div>
                  <div className="mini-stat">
                    <div className="mini-stat-label">Matching reqs</div>
                    <div className="mini-stat-value" style={{ color: "var(--accent-gold)" }}>
                      {formatCompact(totalMatchedReqs)}
                    </div>
                  </div>
                </div>

                {snapshot?.unattributedRequests ? (
                  <div className="mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                    + {formatNumber(snapshot.unattributedRequests)} unattributed requests
                  </div>
                ) : null}

                {lens === "world" && geo ? (
                  <div>
                    <div className="eyebrow" style={{ marginBottom: 8 }}>
                      Top origin countries ({geo.countries.length})
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {geo.countries.slice(0, 12).map((country) => {
                        const pct = geo.countries[0]?.hostCount
                          ? (country.hostCount / geo.countries[0].hostCount) * 100
                          : 0;
                        return (
                          <button
                            key={country.country}
                            type="button"
                            className="rank-row"
                            style={{ ["--bar-pct" as string]: `${pct}%` }}
                            onClick={() => onSearchIntelligence(country.country)}
                          >
                            <span className="truncate">{country.country}</span>
                            <span className="mono" style={{ fontSize: 12, color: "var(--accent-cyan)" }}>
                              {formatNumber(country.hostCount)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="eyebrow" style={{ marginBottom: 8 }}>
                      Most shared route fingerprints
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {topFingerprints.map((fp) => {
                        const active = fingerprint === fp.id;
                        return (
                          <button
                            key={fp.id}
                            type="button"
                            className={`list-item-btn ${active ? "selected" : ""}`}
                            onClick={() => {
                              setFingerprint(active ? null : fp.id);
                              setTablePage(0);
                            }}
                          >
                            <span style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                              <span
                                className="chip-dot"
                                style={{ ["--chip-color" as string]: familyColor(fp.family) }}
                              />
                              <span className="mono truncate" style={{ fontSize: 11.5 }} title={fp.label}>
                                {fp.label}
                              </span>
                            </span>
                            <span className="badge">{formatNumber(fp.count)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </aside>
      </div>

      {/* Matching Sources Ledger */}
      <section className="panel" aria-labelledby="matching-sources-heading">
        <div className="panel-header">
          <div>
            <div className="eyebrow">Underlying evidence · sorted by request volume</div>
            <h2 id="matching-sources-heading" className="panel-title">
              Matching sources ({formatNumber(matched.length)})
            </h2>
          </div>
          <span className="mono" style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
            Click any IP address to inspect its full 6-tab dossier
          </span>
        </div>
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Source IP</th>
                <th>Dominant family</th>
                <th>Exposed services</th>
                <th className="numeric">Requests</th>
                <th className="numeric">Unique routes</th>
                <th>Last request</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((s) => (
                <tr key={s.hostId} className={selectedHostId === s.hostId ? "active-row" : undefined}>
                  <td>
                    <button type="button" className="ip-link" onClick={() => onInspectHost(s.hostId)}>
                      {s.ipAddress}
                    </button>
                    <div className="mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                      Host #{s.hostId}
                    </div>
                  </td>
                  <td>
                    <span className="badge">
                      <span
                        className="chip-dot"
                        style={{ ["--chip-color" as string]: familyColor(s.dominantFamily) }}
                      />
                      {s.dominantFamily}
                    </span>
                  </td>
                  <td>
                    {s.services.length > 0 ? (
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        {s.services.slice(0, 4).map((svc) => (
                          <span key={svc} className="badge badge-cyan">
                            {svc}
                          </span>
                        ))}
                        {s.services.length > 4 && (
                          <span className="badge">+{s.services.length - 4}</span>
                        )}
                      </div>
                    ) : (
                      <span style={{ color: "var(--ink-muted)", fontSize: 12 }}>No observations</span>
                    )}
                  </td>
                  <td className="numeric">{formatNumber(s.requests)}</td>
                  <td className="numeric">{formatNumber(s.pathCount)}</td>
                  <td className="mono" style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
                    {formatDbTimestamp(s.lastSeen)}
                  </td>
                </tr>
              ))}
              {pageRows.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", padding: 28, color: "var(--ink-muted)" }}>
                    {snapshotLoading ? "Loading behavioral snapshot..." : "No source hosts match the current filters."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="pagination-bar">
          <span>
            Showing {matched.length ? safePage * pageSize + 1 : 0}–
            {Math.min((safePage + 1) * pageSize, matched.length)} of {formatNumber(matched.length)} hosts
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              type="button"
              className="btn"
              disabled={safePage === 0}
              onClick={() => setTablePage((p) => Math.max(0, p - 1))}
            >
              <ChevronLeft size={14} /> Previous
            </button>
            <span className="mono">
              Page {safePage + 1} / {totalPages}
            </span>
            <button
              type="button"
              className="btn"
              disabled={safePage >= totalPages - 1}
              onClick={() => setTablePage((p) => Math.min(totalPages - 1, p + 1))}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
