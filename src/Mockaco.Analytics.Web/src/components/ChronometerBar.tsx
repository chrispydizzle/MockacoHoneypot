import { useState } from "react";
import { Calendar, RotateCcw } from "lucide-react";
import type { DateWindow, ExplorerTimeline, TimelineBucket } from "../types/api";
import { formatCompact, formatNumber } from "../lib/analytics";

interface ChronometerBarProps {
  timeline: ExplorerTimeline | null;
  loading: boolean;
  committedWindow: DateWindow;
  draftWindow: DateWindow;
  onDraftChange: (next: DateWindow) => void;
  onApplyWindow: (next: DateWindow) => void;
  snapshotLoading: boolean;
}

export function ChronometerBar({
  timeline,
  loading,
  committedWindow,
  draftWindow,
  onDraftChange,
  onApplyWindow,
  snapshotLoading
}: ChronometerBarProps) {
  const [granularity, setGranularity] = useState<"months" | "days">("months");
  const [scale, setScale] = useState<"log" | "linear">("log");
  const [hovered, setHovered] = useState<TimelineBucket | null>(null);

  const buckets = timeline ? (granularity === "months" ? timeline.months : timeline.recentDays) : [];
  const maxVal = Math.max(1, ...buckets.map((b) => b.requests));

  const barHeightPct = (requests: number) => {
    if (requests <= 0) return 2;
    if (scale === "linear") return Math.max(4, (requests / maxVal) * 100);
    return Math.max(6, (Math.log10(requests + 1) / Math.log10(maxVal + 1)) * 100);
  };

  const isSelectedBucket = (b: TimelineBucket) =>
    committedWindow.from === b.startDate && committedWindow.before === b.endDate;

  const isDraftDirty =
    draftWindow.from !== committedWindow.from || draftWindow.before !== committedWindow.before;
  const hasWindow = Boolean(committedWindow.from || committedWindow.before);

  return (
    <section className="panel chronometer-panel" aria-label="Capture chronometer and date window">
      <div className="chronometer-header">
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span className="eyebrow" style={{ margin: 0, display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Calendar size={13} />
            Capture Chronometer
          </span>
          <div className="lens-switcher" role="group" aria-label="Timeline granularity">
            <button
              type="button"
              className="lens-btn"
              aria-pressed={granularity === "months"}
              onClick={() => setGranularity("months")}
            >
              Monthly ({timeline?.months.length ?? 0})
            </button>
            <button
              type="button"
              className="lens-btn"
              aria-pressed={granularity === "days"}
              onClick={() => setGranularity("days")}
            >
              Recent 45d
            </button>
          </div>
          <div className="lens-switcher" role="group" aria-label="Bar height scale">
            <button
              type="button"
              className="lens-btn"
              aria-pressed={scale === "log"}
              onClick={() => setScale("log")}
            >
              Log
            </button>
            <button
              type="button"
              className="lens-btn"
              aria-pressed={scale === "linear"}
              onClick={() => setScale("linear")}
            >
              Linear
            </button>
          </div>
          {hovered ? (
            <span className="badge badge-gold">
              {hovered.bucket}: {formatNumber(hovered.requests)} reqs · {formatNumber(hovered.uniqueHosts)} hosts
              {hovered.bodyRequests > 0 ? ` · ${formatNumber(hovered.bodyRequests)} bodies` : ""}
            </span>
          ) : (
            <span className="mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
              Click any bar to slice the constellation window
            </span>
          )}
        </div>

        <form
          style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}
          onSubmit={(e) => {
            e.preventDefault();
            onApplyWindow(draftWindow);
          }}
        >
          <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, color: "var(--ink-secondary)" }}>
            From
            <input
              type="date"
              className="field-input mono"
              value={draftWindow.from}
              min="1753-01-01"
              onChange={(e) => onDraftChange({ ...draftWindow, from: e.target.value })}
            />
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, color: "var(--ink-secondary)" }}>
            Before
            <input
              type="date"
              className="field-input mono"
              value={draftWindow.before}
              min="1753-01-01"
              onChange={(e) => onDraftChange({ ...draftWindow, before: e.target.value })}
            />
          </label>
          <button type="submit" className="btn" disabled={snapshotLoading || !isDraftDirty}>
            Apply window
          </button>
          {hasWindow && (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={snapshotLoading}
              onClick={() => {
                const cleared = { from: "", before: "" };
                onDraftChange(cleared);
                onApplyWindow(cleared);
              }}
            >
              <RotateCcw size={13} />
              All time
            </button>
          )}
        </form>
      </div>

      {loading && !buckets.length ? (
        <div className="mono" style={{ fontSize: 12, color: "var(--ink-muted)", padding: "14px 0" }}>
          Reading capture timeline from HttpDb...
        </div>
      ) : (
        <>
          <div className="chronometer-bars" role="group" aria-label="Capture volume bars">
            {buckets.map((bucket) => {
              const selected = isSelectedBucket(bucket);
              return (
                <button
                  key={bucket.bucket}
                  type="button"
                  className="chrono-bar-btn"
                  aria-pressed={selected}
                  aria-label={`${bucket.bucket}: ${formatNumber(bucket.requests)} requests from ${formatNumber(bucket.uniqueHosts)} hosts. Click to filter this window.`}
                  onMouseEnter={() => setHovered(bucket)}
                  onMouseLeave={() => setHovered(null)}
                  onFocus={() => setHovered(bucket)}
                  onBlur={() => setHovered(null)}
                  onClick={() => {
                    const next = selected
                      ? { from: "", before: "" }
                      : { from: bucket.startDate, before: bucket.endDate };
                    onDraftChange(next);
                    onApplyWindow(next);
                  }}
                >
                  <span
                    className="chrono-bar-fill"
                    style={{ height: `${barHeightPct(bucket.requests)}%` }}
                  />
                </button>
              );
            })}
          </div>
          {buckets.length > 0 && (
            <div className="chrono-axis">
              <span>{buckets[0].bucket}</span>
              <span>
                Peak: {formatCompact(maxVal)} reqs ({buckets.find((b) => b.requests === maxVal)?.bucket})
              </span>
              <span>{buckets[buckets.length - 1].bucket}</span>
            </div>
          )}
        </>
      )}
    </section>
  );
}
