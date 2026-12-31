import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  NO_OBSERVATIONS,
  familyColor,
  formatNumber,
  paginateServices,
  type BehaviorMatrix
} from "../lib/analytics";

interface ResonanceViewProps {
  matrix: BehaviorMatrix;
  selectedFamily: string | null;
  selectedService: string | null;
  onSelectFamily: (family: string | null) => void;
  onSelectService: (service: string | null) => void;
  onSelectCell: (family: string, service: string) => void;
}

export function ResonanceView({
  matrix,
  selectedFamily,
  selectedService,
  onSelectFamily,
  onSelectService,
  onSelectCell
}: ResonanceViewProps) {
  const [serviceSearch, setServiceSearch] = useState("");
  const [servicePage, setServicePage] = useState(0);
  const [cellMode, setCellMode] = useState<"count" | "percent">("count");
  const [hoveredRibbon, setHoveredRibbon] = useState<{ family: string; service: string; count: number } | null>(null);

  const paged = useMemo(
    () => paginateServices(matrix.columns, serviceSearch, servicePage, 8),
    [matrix.columns, serviceSearch, servicePage]
  );

  const largestCell = useMemo(() => {
    let max = 1;
    for (const row of matrix.rows) {
      for (const value of row.cells.values()) {
        if (value > max) max = value;
      }
    }
    return max;
  }, [matrix.rows]);

  // Bipartite resonance geometry: top 10 families <-> top 10 non-empty services
  const flowLayout = useMemo(() => {
    const leftRows = matrix.rows.slice(0, 10);
    const rightCols = matrix.columns
      .filter((c) => c.service !== NO_OBSERVATIONS)
      .slice(0, 10);

    const width = 920;
    const height = Math.max(300, Math.max(leftRows.length, rightCols.length) * 34 + 40);
    const leftX = 188;
    const rightX = width - 188;

    const leftPositions = leftRows.map((row, idx) => ({
      ...row,
      y: 28 + (idx + 0.5) * ((height - 56) / Math.max(1, leftRows.length))
    }));
    const rightPositions = rightCols.map((col, idx) => ({
      ...col,
      y: 28 + (idx + 0.5) * ((height - 56) / Math.max(1, rightCols.length))
    }));

    const links: Array<{
      family: string;
      service: string;
      count: number;
      y1: number;
      y2: number;
      color: string;
    }> = [];

    let maxLink = 1;
    for (const l of leftPositions) {
      for (const r of rightPositions) {
        const count = l.cells.get(r.service) ?? 0;
        if (count > 0) {
          if (count > maxLink) maxLink = count;
          links.push({
            family: l.family,
            service: r.service,
            count,
            y1: l.y,
            y2: r.y,
            color: familyColor(l.family)
          });
        }
      }
    }

    return { width, height, leftX, rightX, leftPositions, rightPositions, links, maxLink };
  }, [matrix]);

  return (
    <div className="resonance-container">
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 10, flexWrap: "wrap" }}>
          <div>
            <div className="eyebrow">Two-sided mirror · Bipartite resonance</div>
            <p style={{ fontSize: 13, color: "var(--ink-secondary)" }}>
              What source hosts request here (left) flowing into services exposed on those same hosts (right). Click any flow or node to isolate the cohort.
            </p>
          </div>
          {hoveredRibbon && (
            <span className="badge badge-gold">
              {hoveredRibbon.family} ↔ {hoveredRibbon.service}: {formatNumber(hoveredRibbon.count)} distinct hosts
            </span>
          )}
        </div>

        {flowLayout.links.length > 0 ? (
          <svg
            viewBox={`0 0 ${flowLayout.width} ${flowLayout.height}`}
            className="bipartite-svg"
            role="img"
            aria-label="Bipartite resonance flow between requested endpoint families and exposed host services"
          >
            {/* Ribbons */}
            {flowLayout.links.map((link) => {
              const isSelected =
                (selectedFamily && selectedFamily === link.family && (!selectedService || selectedService === link.service)) ||
                (selectedService && selectedService === link.service && (!selectedFamily || selectedFamily === link.family));
              const isHovered =
                hoveredRibbon?.family === link.family && hoveredRibbon?.service === link.service;
              const dimmed =
                (selectedFamily && selectedFamily !== link.family) ||
                (selectedService && selectedService !== link.service) ||
                (hoveredRibbon && !isHovered && hoveredRibbon.family !== link.family && hoveredRibbon.service !== link.service);

              const strokeW = Math.max(1.2, (Math.log1p(link.count) / Math.log1p(flowLayout.maxLink)) * 9);
              const midX = (flowLayout.leftX + flowLayout.rightX) / 2;
              const d = `M ${flowLayout.leftX} ${link.y1} C ${midX} ${link.y1}, ${midX} ${link.y2}, ${flowLayout.rightX} ${link.y2}`;

              return (
                <path
                  key={`${link.family}-${link.service}`}
                  d={d}
                  fill="none"
                  stroke={isHovered || isSelected ? "#f0b429" : link.color}
                  strokeWidth={isHovered ? strokeW + 1.5 : strokeW}
                  strokeOpacity={isHovered || isSelected ? 0.85 : dimmed ? 0.06 : 0.28}
                  style={{ cursor: "pointer", transition: "stroke-opacity 140ms ease" }}
                  onMouseEnter={() => setHoveredRibbon(link)}
                  onMouseLeave={() => setHoveredRibbon(null)}
                  onClick={() => onSelectCell(link.family, link.service)}
                />
              );
            })}

            {/* Left column: Requested families */}
            {flowLayout.leftPositions.map((row) => {
              const active = selectedFamily === row.family;
              return (
                <g
                  key={row.family}
                  style={{ cursor: "pointer" }}
                  onClick={() => onSelectFamily(active ? null : row.family)}
                >
                  <circle cx={flowLayout.leftX} cy={row.y} r={active ? 6.5 : 4.5} fill={familyColor(row.family)} />
                  <text
                    x={flowLayout.leftX - 12}
                    y={row.y + 4}
                    textAnchor="end"
                    fill={active ? "#f0b429" : "#f2f4f8"}
                    fontSize="12"
                    fontWeight={active ? 700 : 500}
                    fontFamily="IBM Plex Sans, sans-serif"
                  >
                    {row.family}
                  </text>
                  <text
                    x={flowLayout.leftX - 12}
                    y={row.y + 16}
                    textAnchor="end"
                    fill="#657189"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {formatNumber(row.total)}
                  </text>
                </g>
              );
            })}

            {/* Right column: Exposed services */}
            {flowLayout.rightPositions.map((col) => {
              const active = selectedService === col.service;
              return (
                <g
                  key={col.service}
                  style={{ cursor: "pointer" }}
                  onClick={() => onSelectService(active ? null : col.service)}
                >
                  <circle cx={flowLayout.rightX} cy={col.y} r={active ? 6.5 : 4.5} fill={active ? "#f0b429" : "#38d9f5"} />
                  <text
                    x={flowLayout.rightX + 12}
                    y={col.y + 4}
                    textAnchor="start"
                    fill={active ? "#f0b429" : "#f2f4f8"}
                    fontSize="12"
                    fontWeight={active ? 700 : 500}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {col.service}
                  </text>
                  <text
                    x={flowLayout.rightX + 12}
                    y={col.y + 16}
                    textAnchor="start"
                    fill="#657189"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {formatNumber(col.total)} hosts
                  </text>
                </g>
              );
            })}
          </svg>
        ) : (
          <p style={{ color: "var(--ink-muted)", fontSize: 13 }}>
            No overlapping service observations in this cohort.
          </p>
        )}
      </div>

      {/* Complete Searchable & Paginated Matrix */}
      <div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            marginBottom: 10,
            flexWrap: "wrap"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <input
              type="search"
              className="field-input"
              placeholder="Search all observed services (ssh, http, mikrotik...)"
              value={serviceSearch}
              onChange={(e) => {
                setServiceSearch(e.target.value);
                setServicePage(0);
              }}
              style={{ width: 290 }}
            />
            <select
              className="field-select"
              aria-label="Matrix cell display mode"
              value={cellMode}
              onChange={(e) => setCellMode(e.target.value as "count" | "percent")}
            >
              <option value="count">Distinct hosts</option>
              <option value="percent">% of family hosts</option>
            </select>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="mono" style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
              {paged.total
                ? `Services ${paged.start}–${paged.end} of ${formatNumber(paged.total)}`
                : "No matching services"}
            </span>
            <button
              type="button"
              className="btn btn-icon"
              aria-label="Previous service page"
              disabled={paged.page === 0}
              onClick={() => setServicePage((p) => Math.max(0, p - 1))}
            >
              <ChevronLeft size={14} />
            </button>
            <button
              type="button"
              className="btn btn-icon"
              aria-label="Next service page"
              disabled={paged.page >= paged.pages - 1}
              onClick={() => setServicePage((p) => Math.min(paged.pages - 1, p + 1))}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>

        <div className="matrix-scroll" tabIndex={0} role="region" aria-label="Full behavior and service heatmap matrix">
          <table className="matrix-table">
            <thead>
              <tr>
                <th scope="col">Requested family</th>
                {paged.items.map((col) => {
                  const label = col.service === NO_OBSERVATIONS ? "No observations" : col.service;
                  const active = selectedService === col.service;
                  return (
                    <th key={col.service} scope="col">
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{
                          padding: "3px 6px",
                          minHeight: 26,
                          color: active ? "var(--accent-gold)" : "var(--ink-primary)",
                          fontFamily: "var(--font-mono)",
                          fontSize: 11
                        }}
                        aria-pressed={active}
                        onClick={() => onSelectService(active ? null : col.service)}
                      >
                        {label}
                      </button>
                      <div className="mono" style={{ fontSize: 10, color: "var(--ink-muted)", paddingLeft: 6 }}>
                        {formatNumber(col.total)}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {matrix.rows.map((row) => (
                <tr key={row.family}>
                  <th scope="row" style={{ textAlign: "left", whiteSpace: "nowrap" }}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{
                        padding: "3px 6px",
                        minHeight: 26,
                        color: selectedFamily === row.family ? "var(--accent-gold)" : "var(--ink-primary)"
                      }}
                      aria-pressed={selectedFamily === row.family}
                      onClick={() => onSelectFamily(selectedFamily === row.family ? null : row.family)}
                    >
                      <span
                        className="chip-dot"
                        style={{ ["--chip-color" as string]: familyColor(row.family) }}
                      />
                      <span>{row.family}</span>
                      <span className="mono" style={{ fontSize: 10, color: "var(--ink-muted)" }}>
                        ({formatNumber(row.total)})
                      </span>
                    </button>
                  </th>
                  {paged.items.map((col) => {
                    const count = row.cells.get(col.service) ?? 0;
                    const ratio = row.total ? count / row.total : 0;
                    const heat = count
                      ? 0.14 +
                        0.68 *
                          (cellMode === "percent" ? ratio : Math.log1p(count) / Math.log1p(largestCell))
                      : 0;
                    const selected = selectedFamily === row.family && selectedService === col.service;
                    return (
                      <td key={col.service}>
                        <button
                          type="button"
                          className="matrix-cell-btn"
                          aria-pressed={selected}
                          style={{
                            background: count ? `rgba(56, 217, 245, ${heat.toFixed(2)})` : "transparent",
                            color: count ? "#f2f4f8" : "var(--ink-muted)"
                          }}
                          title={`${row.family} / ${col.service}: ${formatNumber(count)} of ${formatNumber(row.total)} hosts (${(ratio * 100).toFixed(1)}%)`}
                          onClick={() => onSelectCell(row.family, col.service)}
                        >
                          {count ? (cellMode === "percent" ? `${(ratio * 100).toFixed(1)}%` : formatNumber(count)) : "0"}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
