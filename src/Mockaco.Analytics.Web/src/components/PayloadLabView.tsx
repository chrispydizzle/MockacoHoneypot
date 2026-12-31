import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download, FileCode2, Search, X } from "lucide-react";
import { api } from "../api/client";
import type { ExplorerTimeline, PayloadCollection, RequestBodyDetail } from "../types/api";
import { useCommittedAsync } from "../hooks/useAsyncResource";
import {
  buildHexDump,
  decodeBase64Bytes,
  formatBytes,
  formatDbTimestamp,
  formatNumber,
  tryPrettyFormat
} from "../lib/analytics";

interface PayloadLabViewProps {
  timeline: ExplorerTimeline | null;
  refreshSignal: number;
  onInspectHost: (hostId: number) => void;
}

interface PayloadQuery {
  query: string;
  method: string;
  contentType: string;
  bodiesOnly: boolean;
  page: number;
}

export function PayloadLabView({ timeline, refreshSignal, onInspectHost }: PayloadLabViewProps) {
  const [query, setQuery] = useState("");
  const [method, setMethod] = useState("all");
  const [contentType, setContentType] = useState("all");
  const [bodiesOnly, setBodiesOnly] = useState(true);
  const [page, setPage] = useState(0);
  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(null);
  const [bodyTab, setBodyTab] = useState<"decoded" | "hex" | "meta">("decoded");

  const list = useCommittedAsync<PayloadCollection, PayloadQuery>((params, signal) =>
    api.getPayloads(params, signal)
  );
  const detail = useCommittedAsync<RequestBodyDetail, number>((requestId, signal) =>
    api.getRequestBody(requestId, signal)
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void list.run({ query, method, contentType, bodiesOnly, page });
    }, 180);
    return () => clearTimeout(timer);
  }, [query, method, contentType, bodiesOnly, page, refreshSignal, list.run]);

  useEffect(() => {
    if (selectedRequestId !== null) {
      void detail.run(selectedRequestId);
    }
  }, [selectedRequestId, detail.run]);

  // Auto-select first item on initial load so the right inspector is immediately alive
  useEffect(() => {
    if (selectedRequestId === null && list.state.data?.items.length) {
      setSelectedRequestId(list.state.data.items[0].requestId);
    }
  }, [list.state.data, selectedRequestId]);

  const rawBytes = useMemo(
    () => (detail.state.data ? decodeBase64Bytes(detail.state.data.base64) : new Uint8Array(0)),
    [detail.state.data]
  );

  const hexDump = useMemo(() => buildHexDump(rawBytes, 8192), [rawBytes]);
  const pretty = useMemo(
    () => tryPrettyFormat(detail.state.data?.decodedText ?? null),
    [detail.state.data]
  );

  const data = list.state.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  const downloadRawBody = () => {
    if (!detail.state.data) return;
    const blob = new Blob([rawBytes as BlobPart], { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `request-${detail.state.data.requestId}.bin`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      {/* Exotic Methods & TargetHost Sweep Strips */}
      <div className="two-col-grid">
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="eyebrow">HTTP Verb Spectrum</div>
              <h3 className="panel-title">Captured methods (click to filter)</h3>
            </div>
            <span className="badge badge-gold">Includes non-standard verbs</span>
          </div>
          <div style={{ padding: 14, display: "flex", gap: 6, flexWrap: "wrap" }}>
            {(timeline?.methods ?? []).map((m) => {
              const active = method === m.method;
              return (
                <button
                  key={m.method}
                  type="button"
                  className="family-chip"
                  aria-pressed={active}
                  style={{
                    ["--chip-color" as string]:
                      m.method === "POST" || m.method === "PUT"
                        ? "#f0b429"
                        : m.method === "GET" || m.method === "HEAD"
                          ? "#38d9f5"
                          : "#ff5c77"
                  }}
                  onClick={() => {
                    if (active) {
                      setMethod("all");
                    } else {
                      setMethod(m.method);
                      if (m.bodyRequests === 0) setBodiesOnly(false);
                    }
                    setPage(0);
                  }}
                >
                  <span className="chip-dot" />
                  <span className="mono">{m.method}</span>
                  <span className="mono" style={{ color: "var(--ink-muted)", fontSize: 11 }}>
                    {formatNumber(m.requests)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="eyebrow">Virtual Host Probes</div>
              <h3 className="panel-title">Top TargetHost headers</h3>
            </div>
            <span className="badge">Click to search</span>
          </div>
          <div style={{ padding: 14, display: "flex", gap: 6, flexWrap: "wrap" }}>
            {(timeline?.targetHosts ?? []).slice(0, 10).map((th) => (
              <button
                key={th.targetHost}
                type="button"
                className="family-chip"
                onClick={() => {
                  setQuery(th.targetHost);
                  setBodiesOnly(false);
                  setPage(0);
                }}
              >
                <span className="mono">{th.targetHost}</span>
                <span className="mono" style={{ color: "var(--ink-muted)", fontSize: 11 }}>
                  {formatNumber(th.requests)}
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Main Split Payload Explorer */}
      <div className="two-col-grid">
        <section className="panel" aria-labelledby="payload-list-title">
          <div className="panel-header">
            <div>
              <div className="eyebrow">Captured request stream</div>
              <h2 id="payload-list-title" className="panel-title">
                Payload Lab {data ? `(${formatNumber(data.total)} requests)` : ""}
              </h2>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <label className="badge" style={{ cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={bodiesOnly}
                  onChange={(e) => {
                    setBodiesOnly(e.target.checked);
                    setPage(0);
                  }}
                  style={{ accentColor: "var(--accent-gold)", margin: 0 }}
                />
                <span>With body only</span>
              </label>
              <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
                <Search size={13} style={{ position: "absolute", left: 9, color: "var(--ink-muted)", pointerEvents: "none" }} />
                <input
                  type="search"
                  className="field-input"
                  style={{ paddingLeft: 28, width: 210 }}
                  placeholder="Target, IP, host, query..."
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(0);
                  }}
                />
              </div>
              <select
                className="field-select"
                aria-label="Filter by Content-Type"
                style={{ maxWidth: 230 }}
                value={contentType}
                onChange={(e) => {
                  setContentType(e.target.value);
                  setPage(0);
                }}
              >
                <option value="all">All content types</option>
                {(data?.contentTypes ?? []).map((ct) => (
                  <option key={ct.name} value={ct.name}>
                    {ct.name} ({formatNumber(ct.hosts)})
                  </option>
                ))}
              </select>
              {(query || method !== "all" || contentType !== "all") && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setQuery("");
                    setMethod("all");
                    setContentType("all");
                    setPage(0);
                  }}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          {list.state.error && (
            <div className="error-banner" style={{ margin: 14 }} role="alert">
              {list.state.error}
            </div>
          )}

          <div className="data-table-wrap">
            <table className="data-table" aria-busy={list.state.loading}>
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Source IP</th>
                  <th>Encoding / Size</th>
                  <th>Preview</th>
                </tr>
              </thead>
              <tbody>
                {(data?.items ?? []).map((item) => {
                  const selected = selectedRequestId === item.requestId;
                  return (
                    <tr
                      key={item.requestId}
                      className={selected ? "active-row" : undefined}
                      style={{ cursor: "pointer" }}
                      onClick={() => setSelectedRequestId(item.requestId)}
                    >
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span className="badge badge-gold">{item.method}</span>
                          <span className="mono truncate" style={{ maxWidth: 210, fontSize: 12 }} title={item.target}>
                            {item.target || "(empty)"}
                          </span>
                        </div>
                        <div className="mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                          #{item.requestId} · {formatDbTimestamp(item.createdDate)}
                        </div>
                      </td>
                      <td>
                        {item.hostId && item.ipAddress ? (
                          <button
                            type="button"
                            className="ip-link"
                            onClick={(e) => {
                              e.stopPropagation();
                              onInspectHost(item.hostId!);
                            }}
                          >
                            {item.ipAddress}
                          </button>
                        ) : (
                          <span style={{ color: "var(--ink-muted)" }}>Unlinked</span>
                        )}
                      </td>
                      <td className="mono" style={{ fontSize: 11.5, whiteSpace: "nowrap" }}>
                        <span
                          className={`badge ${
                            item.encodingGuess === "binary"
                              ? "badge-coral"
                              : item.encodingGuess === "empty"
                                ? ""
                                : "badge-cyan"
                          }`}
                        >
                          {item.encodingGuess}
                        </span>{" "}
                        {formatBytes(item.bodyLength)}
                      </td>
                      <td className="mono truncate" style={{ maxWidth: 240, fontSize: 11.5, color: "var(--ink-secondary)" }}>
                        {item.preview || <span style={{ color: "var(--ink-muted)" }}>(empty body)</span>}
                      </td>
                    </tr>
                  );
                })}
                {(!data || data.items.length === 0) && (
                  <tr>
                    <td colSpan={4} style={{ textAlign: "center", padding: 28, color: "var(--ink-muted)" }}>
                      {list.state.loading ? "Loading captured payloads..." : "No requests match these filters."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="pagination-bar">
            <span>
              Page {(data?.page ?? page) + 1} of {formatNumber(totalPages)} ({formatNumber(data?.total ?? 0)} total)
            </span>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="btn" disabled={page === 0 || list.state.loading} onClick={() => setPage((p) => p - 1)}>
                <ChevronLeft size={14} /> Prev
              </button>
              <button
                type="button"
                className="btn"
                disabled={!data || data.page >= totalPages - 1 || list.state.loading}
                onClick={() => setPage((p) => p + 1)}
              >
                Next <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </section>

        {/* Right Live Body & Hex Inspector */}
        <aside className="panel" aria-label="Captured payload byte inspector">
          <div className="panel-header">
            <div>
              <div className="eyebrow">Unredacted Byte Inspector</div>
              <h3 className="panel-title">
                {detail.state.data
                  ? `#${detail.state.data.requestId} ${detail.state.data.method} ${detail.state.data.target}`
                  : "Select a request"}
              </h3>
            </div>
            {detail.state.data && (
              <div style={{ display: "flex", gap: 6 }}>
                {detail.state.data.hostId && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => onInspectHost(detail.state.data!.hostId!)}
                  >
                    Open Host Dossier
                  </button>
                )}
                {detail.state.data.bodyLength > 0 && (
                  <button type="button" className="btn" onClick={downloadRawBody}>
                    <Download size={13} /> .bin
                  </button>
                )}
              </div>
            )}
          </div>

          <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
            {detail.state.loading && !detail.state.data && (
              <div style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--ink-secondary)" }}>
                <div className="spinner" /> Reading raw request bytes...
              </div>
            )}

            {detail.state.error && (
              <div className="error-banner" role="alert">
                {detail.state.error}
              </div>
            )}

            {detail.state.data && (
              <>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                  <div className="lens-switcher" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      className="lens-btn"
                      aria-selected={bodyTab === "decoded"}
                      aria-pressed={bodyTab === "decoded"}
                      onClick={() => setBodyTab("decoded")}
                    >
                      <FileCode2 size={13} /> Decoded
                    </button>
                    <button
                      type="button"
                      role="tab"
                      className="lens-btn"
                      aria-selected={bodyTab === "hex"}
                      aria-pressed={bodyTab === "hex"}
                      onClick={() => setBodyTab("hex")}
                    >
                      Hex + ASCII ({formatBytes(detail.state.data.bodyLength)})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      className="lens-btn"
                      aria-selected={bodyTab === "meta"}
                      aria-pressed={bodyTab === "meta"}
                      onClick={() => setBodyTab("meta")}
                    >
                      Envelope
                    </button>
                  </div>
                  <span className="badge badge-cyan">{detail.state.data.encodingGuess}</span>
                </div>

                {bodyTab === "decoded" && (
                  detail.state.data.bodyLength === 0 ? (
                    <p style={{ color: "var(--ink-muted)" }}>This request did not carry a body.</p>
                  ) : pretty ? (
                    <pre className="code-pre">{pretty.formatted}</pre>
                  ) : (
                    <div>
                      <p style={{ fontSize: 12, color: "var(--ink-secondary)", marginBottom: 8 }}>
                        Binary payload detected (e.g., framed protocol or non-UTF8 bytes). Switch to Hex + ASCII for exact byte layout:
                      </p>
                      <pre className="code-pre">
                        {detail.state.data.base64
                          ? Array.from(rawBytes)
                              .map((b) => (b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : "·"))
                              .join("")
                          : ""}
                      </pre>
                    </div>
                  )
                )}

                {bodyTab === "hex" && (
                  detail.state.data.bodyLength === 0 ? (
                    <p style={{ color: "var(--ink-muted)" }}>Zero bytes recorded.</p>
                  ) : (
                    <>
                      <div className="hex-dump" role="region" aria-label="Hexadecimal and ASCII byte dump">
                        {hexDump.lines.map((line) => (
                          <div key={line.offset} className="hex-line">
                            <span className="hex-offset">{line.offset}</span>
                            <span className="hex-bytes">{line.hexLeft}</span>
                            <span className="hex-bytes">{line.hexRight}</span>
                            <span className="hex-ascii">{line.ascii}</span>
                          </div>
                        ))}
                      </div>
                      {hexDump.truncated && (
                        <p className="mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                          Showing first 8,192 bytes inline. Click &ldquo;.bin&rdquo; above to download all{" "}
                          {formatNumber(detail.state.data.bodyLength)} bytes.
                        </p>
                      )}
                    </>
                  )
                )}

                {bodyTab === "meta" && (
                  <dl className="facts-grid">
                    <div>
                      <dt>Source IP</dt>
                      <dd className="mono">{detail.state.data.ipAddress ?? "Unlinked"}</dd>
                    </div>
                    <div>
                      <dt>Timestamp (DB clock)</dt>
                      <dd className="mono">{formatDbTimestamp(detail.state.data.createdDate)}</dd>
                    </div>
                    <div>
                      <dt>Method</dt>
                      <dd className="mono">{detail.state.data.method}</dd>
                    </div>
                    <div>
                      <dt>Target Host</dt>
                      <dd className="mono">{detail.state.data.targetHost ?? "(not recorded)"}</dd>
                    </div>
                    <div>
                      <dt>Content-Type</dt>
                      <dd className="mono">{detail.state.data.contentType ?? "(not recorded)"}</dd>
                    </div>
                    <div>
                      <dt>Query String</dt>
                      <dd className="mono">{detail.state.data.queryString || "(none)"}</dd>
                    </div>
                  </dl>
                )}
              </>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}
