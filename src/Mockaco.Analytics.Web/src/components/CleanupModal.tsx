import { useEffect, useState } from "react";
import { RefreshCw, Trash2, X } from "lucide-react";
import { api } from "../api/client";
import type { HostCleanupPreview, HostPurgeCounts } from "../types/api";
import { useCommittedAsync } from "../hooks/useAsyncResource";
import { formatNumber } from "../lib/analytics";

interface CleanupModalProps {
  onClose: () => void;
  onPurged: (summary: string) => void;
}

export function CleanupModal({ onClose, onPurged }: CleanupModalProps) {
  const preview = useCommittedAsync<HostCleanupPreview, number>((_, signal) => api.getCleanupPreview(signal));
  const [visibleCount, setVisibleCount] = useState(50);
  const [purging, setPurging] = useState(false);
  const [purgeError, setPurgeError] = useState<string | null>(null);
  const [resultCounts, setResultCounts] = useState<HostPurgeCounts | null>(null);

  useEffect(() => {
    void preview.run(Date.now());
  }, [preview.run]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !purging) onClose();
    };
    globalThis.addEventListener("keydown", onKeyDown);
    return () => globalThis.removeEventListener("keydown", onKeyDown);
  }, [onClose, purging]);

  const hosts = preview.state.data?.hosts ?? [];
  const counts = resultCounts ?? preview.state.data?.counts ?? null;

  const executePurge = async () => {
    if (purging || !hosts.length) return;
    setPurging(true);
    setPurgeError(null);
    try {
      const purged = await api.purgeHosts(hosts.map((h) => h.hostId));
      setResultCounts(purged);
      const summary = `Purged ${formatNumber(purged.hosts)} non-public hosts, ${formatNumber(
        purged.requests
      )} requests, ${formatNumber(purged.jobs)} recon jobs, ${formatNumber(
        purged.discoveries
      )} service observations, and ${formatNumber(purged.evidence)} raw responses.`;
      onPurged(summary);
      await preview.run(Date.now());
    } catch (err) {
      setPurgeError(err instanceof Error ? err.message : "Could not complete purge.");
    } finally {
      setPurging(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cleanup-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !purging) onClose();
      }}
    >
      <div className="modal-card">
        <header className="drawer-header">
          <div>
            <div className="eyebrow">Collection Maintenance</div>
            <h2 id="cleanup-modal-title" className="panel-title">
              Clean up non-public hosts
            </h2>
          </div>
          <button type="button" className="btn btn-icon" aria-label="Close cleanup dialog" disabled={purging} onClick={onClose}>
            <X size={16} />
          </button>
        </header>

        <div className="drawer-body">
          <p style={{ fontSize: 13, color: "var(--ink-secondary)" }}>
            Reviews malformed, loopback, RFC 1918 private, link-local, documentation, benchmark, multicast, and reserved IP records. Purging permanently removes only the reviewed host IDs and all linked database rows.
          </p>

          {preview.state.error && (
            <div className="error-banner" role="alert">
              {preview.state.error}
            </div>
          )}
          {purgeError && (
            <div className="error-banner" role="alert">
              {purgeError}
            </div>
          )}

          {counts && (
            <dl className="facts-grid">
              <div>
                <dt>Hosts</dt>
                <dd className="mono">{formatNumber(counts.hosts)}</dd>
              </div>
              <div>
                <dt>Requests</dt>
                <dd className="mono">{formatNumber(counts.requests)}</dd>
              </div>
              <div>
                <dt>Recon jobs</dt>
                <dd className="mono">{formatNumber(counts.jobs)}</dd>
              </div>
              <div>
                <dt>Service observations</dt>
                <dd className="mono">{formatNumber(counts.discoveries)}</dd>
              </div>
              <div>
                <dt>Hostnames</dt>
                <dd className="mono">{formatNumber(counts.hostnames)}</dd>
              </div>
              <div>
                <dt>Raw responses</dt>
                <dd className="mono">{formatNumber(counts.evidence)}</dd>
              </div>
            </dl>
          )}

          <div className="data-table-wrap" style={{ maxHeight: 280, overflowY: "auto", border: "1px solid var(--border-subtle)", borderRadius: 8 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>IP Address</th>
                  <th>Classification Reason</th>
                </tr>
              </thead>
              <tbody>
                {hosts.slice(0, visibleCount).map((h) => (
                  <tr key={h.hostId}>
                    <td className="mono">{h.ipAddress}</td>
                    <td>{h.reason}</td>
                  </tr>
                ))}
                {!preview.state.loading && hosts.length === 0 && (
                  <tr>
                    <td colSpan={2} style={{ textAlign: "center", padding: 20, color: "var(--ink-muted)" }}>
                      No non-public host addresses found in HttpDb.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {visibleCount < hosts.length && (
            <button type="button" className="btn" onClick={() => setVisibleCount((c) => c + 50)}>
              Show more ({formatNumber(hosts.length - visibleCount)} remaining)
            </button>
          )}
        </div>

        <footer className="pagination-bar">
          <button
            type="button"
            className="btn"
            disabled={preview.state.loading || purging}
            onClick={() => {
              setResultCounts(null);
              void preview.run(Date.now());
            }}
          >
            <RefreshCw size={13} /> Refresh preview
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={purging || preview.state.loading || hosts.length === 0}
            onClick={executePurge}
          >
            <Trash2 size={14} />{" "}
            {purging ? "Purging..." : `Purge ${formatNumber(hosts.length)} non-public hosts`}
          </button>
        </footer>
      </div>
    </div>
  );
}
