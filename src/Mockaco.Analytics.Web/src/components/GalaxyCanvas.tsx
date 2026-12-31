import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, Minus, Plus, Sparkles } from "lucide-react";
import type { SimilarSource, SourcePoint } from "../types/api";
import { familyColor, formatNumber } from "../lib/analytics";

export interface GalaxyNode {
  id: string | number;
  kind: "fingerprint" | "source";
  x: number;
  y: number;
  px: number;
  py: number;
  radius: number;
  label: string;
  family: string;
  weight: number;
  sources: SourcePoint[];
}

interface GalaxyCanvasProps {
  sources: readonly SourcePoint[];
  matchedIds: ReadonlySet<number>;
  selectedHostId: number | null;
  selectedFingerprint: string | null;
  neighbors: readonly SimilarSource[];
  explainedVariance: number;
  mode: "groups" | "sources";
  spread: boolean;
  onModeChange: (mode: "groups" | "sources") => void;
  onSpreadChange: (spread: boolean) => void;
  onSelectFingerprint: (fingerprint: string) => void;
  onSelectSource: (hostId: number) => void;
  loading: boolean;
  emptyMessage?: string;
}

export function GalaxyCanvas({
  sources,
  matchedIds,
  selectedHostId,
  selectedFingerprint,
  neighbors,
  explainedVariance,
  mode,
  spread,
  onModeChange,
  onSpreadChange,
  onSelectFingerprint,
  onSelectSource,
  loading,
  emptyMessage
}: GalaxyCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraRef = useRef({ zoom: 1, panX: 0, panY: 0 });
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number; moved: boolean } | null>(null);
  const sizeRef = useRef({ width: 0, height: 0 });
  const [zoomLabel, setZoomLabel] = useState("1.0x");
  const [tooltip, setTooltip] = useState<{ x: number; y: number; text: string } | null>(null);

  const layout = useMemo(() => {
    const rawNodes: Array<Omit<GalaxyNode, "px" | "py" | "radius">> = [];
    if (mode === "sources") {
      for (const s of sources) {
        rawNodes.push({
          id: s.hostId,
          kind: "source",
          x: s.x,
          y: s.y,
          label: s.ipAddress,
          family: s.dominantFamily,
          weight: s.requests,
          sources: [s]
        });
      }
    } else {
      const grouped = new Map<
        string,
        { id: string; x: number; y: number; label: string; family: string; sources: SourcePoint[] }
      >();
      for (const s of sources) {
        let g = grouped.get(s.fingerprint);
        if (!g) {
          g = {
            id: s.fingerprint,
            x: 0,
            y: 0,
            label: s.fingerprintLabel,
            family: s.dominantFamily,
            sources: []
          };
          grouped.set(s.fingerprint, g);
        }
        g.x += s.x;
        g.y += s.y;
        g.sources.push(s);
      }
      for (const g of grouped.values()) {
        rawNodes.push({
          id: g.id,
          kind: "fingerprint",
          x: g.x / g.sources.length,
          y: g.y / g.sources.length,
          label: g.label,
          family: g.family,
          weight: g.sources.length,
          sources: g.sources
        });
      }
    }

    const overlaps = new Map<string, Array<Omit<GalaxyNode, "px" | "py" | "radius">>>();
    for (const node of rawNodes) {
      const key = `${node.x.toFixed(6)},${node.y.toFixed(6)}`;
      let bucket = overlaps.get(key);
      if (!bucket) {
        bucket = [];
        overlaps.set(key, bucket);
      }
      bucket.push(node);
    }

    const nodes: GalaxyNode[] = [];
    for (const coincident of overlaps.values()) {
      coincident.forEach((node, index) => {
        const offsetR =
          spread && coincident.length > 1
            ? Math.sqrt((index + 0.5) / coincident.length) * Math.min(0.09, 0.004 * Math.sqrt(coincident.length))
            : 0;
        const radius =
          mode === "groups"
            ? 2.8 + Math.log2(node.weight + 1) * 1.25
            : 2.0 + Math.log10(node.weight + 1) * 0.8;
        nodes.push({
          ...node,
          px: node.x + Math.cos(index * 2.399963) * offsetR,
          py: node.y + Math.sin(index * 2.399963) * offsetR,
          radius
        });
      });
    }

    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const n of nodes) {
      if (n.px < minX) minX = n.px;
      if (n.px > maxX) maxX = n.px;
      if (n.py < minY) minY = n.py;
      if (n.py > maxY) maxY = n.py;
    }

    return {
      nodes,
      centerX: nodes.length ? (minX + maxX) / 2 : 0,
      centerY: nodes.length ? (minY + maxY) / 2 : 0,
      rangeX: Math.max(0.35, nodes.length ? maxX - minX : 1),
      rangeY: Math.max(0.35, nodes.length ? maxY - minY : 1)
    };
  }, [sources, mode, spread]);

  const toScreen = useCallback(
    (px: number, py: number): [number, number] => {
      const { width, height } = sizeRef.current;
      const { zoom, panX, panY } = cameraRef.current;
      const topPad = 68;
      const bottomPad = 56;
      const sidePad = 58;
      const base = Math.min(
        Math.max(40, width - sidePad * 2) / layout.rangeX,
        Math.max(40, height - topPad - bottomPad) / layout.rangeY
      );
      const midY = topPad + (height - topPad - bottomPad) / 2;
      return [
        width / 2 + (px - layout.centerX) * base * zoom + panX,
        midY - (py - layout.centerY) * base * zoom + panY
      ];
    },
    [layout]
  );

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { width, height } = sizeRef.current;
    if (!width || !height) return;

    ctx.clearRect(0, 0, width, height);

    // Subtle astronomical polar coordinate rings centered at PCA origin
    const [ox, oy] = toScreen(0, 0);
    ctx.save();
    ctx.strokeStyle = "rgba(56, 217, 245, 0.08)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ox, 0);
    ctx.lineTo(ox, height);
    ctx.moveTo(0, oy);
    ctx.lineTo(width, oy);
    ctx.stroke();

    for (const r of [90, 185, 290]) {
      ctx.beginPath();
      ctx.setLineDash([3, 6]);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.07)";
      ctx.arc(ox, oy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();

    const selectedNode = layout.nodes.find((n) =>
      selectedHostId !== null
        ? n.sources.some((s) => s.hostId === selectedHostId)
        : selectedFingerprint !== null && n.kind === "fingerprint" && n.id === selectedFingerprint
    );

    // Draw inactive nodes first, then active nodes
    for (const passActive of [false, true]) {
      for (const node of layout.nodes) {
        const isActive = node.sources.some((s) => matchedIds.has(s.hostId));
        if (isActive !== passActive) continue;
        const [x, y] = toScreen(node.px, node.py);
        if (x < -30 || x > width + 30 || y < -30 || y > height + 30) continue;

        const color = familyColor(node.family);
        if (!passActive) {
          ctx.fillStyle = "rgba(62, 74, 98, 0.25)";
          ctx.beginPath();
          ctx.arc(x, y, Math.max(1.5, node.radius * 0.78), 0, Math.PI * 2);
          ctx.fill();
          continue;
        }

        // Subtle atmospheric halo on multi-host clusters or high-volume nodes
        if (node.radius >= 5.5) {
          ctx.fillStyle = color;
          ctx.globalAlpha = 0.14;
          ctx.beginPath();
          ctx.arc(x, y, node.radius + 5.5, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.globalAlpha = 0.88;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, node.radius, 0, Math.PI * 2);
        ctx.fill();

        if (node.kind === "fingerprint" && node.sources.length > 1) {
          ctx.globalAlpha = 0.45;
          ctx.strokeStyle = color;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(x, y, node.radius + 2.5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1;

    // Luminous Bézier filaments to cosine-similarity neighbors
    if (selectedNode && neighbors.length > 0) {
      const [sx, sy] = toScreen(selectedNode.px, selectedNode.py);
      ctx.save();
      for (const neighbor of neighbors) {
        const target = layout.nodes.find((n) => n.sources.some((s) => s.hostId === neighbor.hostId));
        if (!target || target === selectedNode) continue;
        const [tx, ty] = toScreen(target.px, target.py);
        const mx = (sx + tx) / 2;
        const my = (sy + ty) / 2;
        const dx = tx - sx;
        const dy = ty - sy;
        const bend = 0.18;
        const cx = mx - dy * bend;
        const cy = my + dx * bend;

        const grad = ctx.createLinearGradient(sx, sy, tx, ty);
        grad.addColorStop(0, "rgba(240, 180, 41, 0.9)");
        grad.addColorStop(1, "rgba(56, 217, 245, 0.55)");

        ctx.strokeStyle = grad;
        ctx.lineWidth = 1 + neighbor.similarity * 1.4;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(cx, cy, tx, ty);
        ctx.stroke();

        // Highlight target twin beacon
        ctx.fillStyle = "#38d9f5";
        ctx.beginPath();
        ctx.arc(tx, ty, target.radius + 2.5, 0, Math.PI * 2);
        ctx.fill();

        if (Math.hypot(dx, dy) > 55) {
          const lx = 0.25 * sx + 0.5 * cx + 0.25 * tx;
          const ly = 0.25 * sy + 0.5 * cy + 0.25 * ty;
          ctx.font = '600 10px "JetBrains Mono", monospace';
          ctx.fillStyle = "#8ee8fa";
          ctx.fillText(`${(neighbor.similarity * 100).toFixed(0)}%`, lx + 4, ly - 4);
        }
      }
      ctx.restore();
    }

    // Precision reticle on selected node
    if (selectedNode) {
      const [x, y] = toScreen(selectedNode.px, selectedNode.py);
      const r = selectedNode.radius + 8;
      ctx.save();
      ctx.strokeStyle = "#f0b429";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - r - 8, y);
      ctx.lineTo(x - r + 2, y);
      ctx.moveTo(x + r - 2, y);
      ctx.lineTo(x + r + 8, y);
      ctx.moveTo(x, y - r - 8);
      ctx.lineTo(x, y - r + 2);
      ctx.moveTo(x, y + r - 2);
      ctx.lineTo(x, y + r + 8);
      ctx.stroke();
      ctx.restore();
    }
  }, [layout, matchedIds, neighbors, selectedFingerprint, selectedHostId, toScreen]);

  const resize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = window.devicePixelRatio || 1;
    sizeRef.current = { width: rect.width, height: rect.height };
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext("2d");
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }, [draw]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    resize();
    const observer = new ResizeObserver(() => resize());
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [resize]);

  useEffect(() => {
    draw();
  }, [draw]);

  const fit = useCallback(() => {
    cameraRef.current = { zoom: 1, panX: 0, panY: 0 };
    setZoomLabel("1.0x");
    setTooltip(null);
    draw();
  }, [draw]);

  const zoomAt = useCallback(
    (factor: number, cx?: number, cy?: number) => {
      const { width, height } = sizeRef.current;
      const x = cx ?? width / 2;
      const y = cy ?? height / 2;
      const cam = cameraRef.current;
      const nextZoom = Math.max(0.3, Math.min(60, cam.zoom * factor));
      const actual = nextZoom / cam.zoom;
      cam.panX = x - width / 2 - (x - width / 2 - cam.panX) * actual;
      cam.panY = y - height / 2 - (y - height / 2 - cam.panY) * actual;
      cam.zoom = nextZoom;
      setZoomLabel(`${nextZoom.toFixed(1)}x`);
      setTooltip(null);
      draw();
    },
    [draw]
  );

  const hitTest = useCallback(
    (x: number, y: number): GalaxyNode | null => {
      let best: GalaxyNode | null = null;
      let bestDist = Infinity;
      for (const node of layout.nodes) {
        if (!node.sources.some((s) => matchedIds.has(s.hostId))) continue;
        const [nx, ny] = toScreen(node.px, node.py);
        const d = Math.hypot(nx - x, ny - y);
        if (d < Math.max(8, node.radius + 4) && d < bestDist) {
          best = node;
          bestDist = d;
        }
      }
      return best;
    },
    [layout, matchedIds, toScreen]
  );

  return (
    <div className="viewport-box">
      <div className="canvas-hud-top-left">
        <div className="lens-switcher" role="group" aria-label="Galaxy node granularity">
          <button
            type="button"
            className="lens-btn"
            aria-pressed={mode === "groups"}
            onClick={() => {
              onModeChange("groups");
              cameraRef.current = { zoom: 1, panX: 0, panY: 0 };
              setZoomLabel("1.0x");
            }}
          >
            Fingerprints
          </button>
          <button
            type="button"
            className="lens-btn"
            aria-pressed={mode === "sources"}
            onClick={() => {
              onModeChange("sources");
              cameraRef.current = { zoom: 1, panX: 0, panY: 0 };
              setZoomLabel("1.0x");
            }}
          >
            Individual IPs
          </button>
        </div>
        <label
          className="badge"
          style={{ cursor: "pointer", background: "var(--bg-glass)", backdropFilter: "blur(8px)" }}
        >
          <input
            type="checkbox"
            checked={spread}
            onChange={(e) => onSpreadChange(e.target.checked)}
            style={{ accentColor: "var(--accent-gold)", margin: 0 }}
          />
          <span>Separate overlaps</span>
        </label>
      </div>

      <canvas
        ref={canvasRef}
        className="viewport-canvas"
        tabIndex={0}
        role="img"
        aria-label="Behavioral PCA constellation. Drag to pan, scroll to zoom, press Home to fit, or click a star to inspect."
        onPointerDown={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          dragRef.current = {
            x,
            y,
            panX: cameraRef.current.panX,
            panY: cameraRef.current.panY,
            moved: false
          };
          e.currentTarget.setPointerCapture(e.pointerId);
          setTooltip(null);
        }}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          const drag = dragRef.current;
          if (drag) {
            const dx = x - drag.x;
            const dy = y - drag.y;
            if (Math.hypot(dx, dy) > 4) drag.moved = true;
            if (drag.moved) {
              cameraRef.current.panX = drag.panX + dx;
              cameraRef.current.panY = drag.panY + dy;
              draw();
            }
            return;
          }
          const node = hitTest(x, y);
          e.currentTarget.style.cursor = node ? "pointer" : "grab";
          if (!node) {
            setTooltip(null);
          } else {
            const detail =
              node.kind === "fingerprint"
                ? `${formatNumber(node.sources.length)} sources share this route/method signature`
                : `${formatNumber(node.weight)} requests · ${node.sources[0].pathCount} route-method pairs`;
            setTooltip({
              x: Math.min(x + 14, sizeRef.current.width - 280),
              y: Math.min(y + 14, sizeRef.current.height - 96),
              text: `${node.label}\n${detail}\n${node.family}`
            });
          }
        }}
        onPointerUp={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          if (dragRef.current && !dragRef.current.moved) {
            const node = hitTest(x, y);
            if (node) {
              if (node.kind === "fingerprint") onSelectFingerprint(String(node.id));
              else onSelectSource(Number(node.id));
            }
          }
          dragRef.current = null;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        onPointerLeave={() => {
          if (!dragRef.current) setTooltip(null);
        }}
        onWheel={(e) => {
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          zoomAt(Math.exp(-e.deltaY * 0.0014), e.clientX - rect.left, e.clientY - rect.top);
        }}
        onKeyDown={(e) => {
          const panStep = 45;
          if (e.key === "ArrowLeft") {
            e.preventDefault();
            cameraRef.current.panX += panStep;
            draw();
          } else if (e.key === "ArrowRight") {
            e.preventDefault();
            cameraRef.current.panX -= panStep;
            draw();
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            cameraRef.current.panY += panStep;
            draw();
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            cameraRef.current.panY -= panStep;
            draw();
          } else if (e.key === "+" || e.key === "=") {
            e.preventDefault();
            zoomAt(1.3);
          } else if (e.key === "-") {
            e.preventDefault();
            zoomAt(0.75);
          } else if (e.key === "Home") {
            e.preventDefault();
            fit();
          }
        }}
      />

      {tooltip && (
        <div className="canvas-tooltip mono" style={{ left: Math.max(8, tooltip.x), top: Math.max(8, tooltip.y) }}>
          {tooltip.text}
        </div>
      )}

      <div className="canvas-hud-bottom-left">
        <Sparkles size={12} color="#f0b429" />
        <span>
          {formatNumber(layout.nodes.length)} {mode === "groups" ? "fingerprints" : "sources"}
        </span>
        <span>·</span>
        <span>{(explainedVariance * 100).toFixed(1)}% 2D PCA variance</span>
        <span>·</span>
        <span>{zoomLabel}</span>
      </div>

      <div className="canvas-hud-bottom-right" aria-label="Galaxy zoom controls">
        <button type="button" className="btn btn-icon" aria-label="Zoom in" onClick={() => zoomAt(1.45)}>
          <Plus size={14} />
        </button>
        <button type="button" className="btn btn-icon" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.45)}>
          <Minus size={14} />
        </button>
        <button type="button" className="btn" onClick={fit}>
          <Maximize2 size={13} />
          <span>Fit</span>
        </button>
      </div>

      {(loading || emptyMessage) && (
        <div className="canvas-overlay-message">
          {loading && <div className="spinner" />}
          <p>{loading ? "Projecting behavioral fingerprints into 2D space..." : emptyMessage}</p>
        </div>
      )}
    </div>
  );
}
