import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Compass, Maximize2, Minus, Plus } from "lucide-react";
import type { ExplorerGeo, GeoCluster } from "../types/api";
import { formatCompact, formatNumber } from "../lib/analytics";
import { getWorldPolygons, projectGeo } from "../lib/worldMap";

interface WorldSignalCanvasProps {
  geo: ExplorerGeo | null;
  loading: boolean;
  selectedClusterKey: string | null;
  onSelectCluster: (cluster: GeoCluster | null) => void;
}

export function WorldSignalCanvas({
  geo,
  loading,
  selectedClusterKey,
  onSelectCluster
}: WorldSignalCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraRef = useRef({ zoom: 1, panX: 0, panY: 0 });
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number; moved: boolean } | null>(null);
  const sizeRef = useRef({ width: 0, height: 0 });
  const [colorMode, setColorMode] = useState<"volume" | "cve">("volume");
  const [showArcs, setShowArcs] = useState(true);
  const [zoomLabel, setZoomLabel] = useState("1.0x");
  const [tooltip, setTooltip] = useState<{ x: number; y: number; text: string } | null>(null);

  const polygons = useMemo(() => getWorldPolygons(), []);
  const clusters = geo?.clusters ?? [];

  const beaconRadius = useCallback((cluster: GeoCluster) => {
    return 1.9 + Math.log2(cluster.hostCount + 1) * 1.15;
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { width, height } = sizeRef.current;
    if (!width || !height) return;
    const { zoom, panX, panY } = cameraRef.current;

    ctx.clearRect(0, 0, width, height);

    // Subtle bathymetric graticule
    ctx.save();
    ctx.lineWidth = 1;
    for (let lon = -150; lon <= 150; lon += 30) {
      const [x1, y1] = projectGeo(lon, 83, width, height, zoom, panX, panY);
      const [x2, y2] = projectGeo(lon, -58, width, height, zoom, panX, panY);
      ctx.strokeStyle = lon === 0 ? "rgba(56, 217, 245, 0.14)" : "rgba(148, 163, 184, 0.06)";
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    for (let lat = -30; lat <= 60; lat += 30) {
      const [x1, y1] = projectGeo(-180, lat, width, height, zoom, panX, panY);
      const [x2, y2] = projectGeo(180, lat, width, height, zoom, panX, panY);
      ctx.strokeStyle = lat === 0 ? "rgba(240, 180, 41, 0.15)" : "rgba(148, 163, 184, 0.06)";
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    // Natural Earth 110m vector land masses
    ctx.fillStyle = "#161b26";
    ctx.strokeStyle = "#2b354a";
    ctx.lineWidth = Math.max(0.6, Math.min(1.3, 0.85 * Math.sqrt(zoom)));
    for (const country of polygons) {
      ctx.beginPath();
      for (const ring of country.rings) {
        if (ring.length < 2) continue;
        let prevLon = ring[0][0];
        const [sx, sy] = projectGeo(ring[0][0], ring[0][1], width, height, zoom, panX, panY);
        ctx.moveTo(sx, sy);
        for (let i = 1; i < ring.length; i++) {
          const [lon, lat] = ring[i];
          const [px, py] = projectGeo(lon, lat, width, height, zoom, panX, panY);
          // Avoid antimeridian wrap streaks
          if (Math.abs(lon - prevLon) > 180) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
          prevLon = lon;
        }
      }
      ctx.fill();
      ctx.stroke();
    }

    // Optional geodesic signal filaments linking top origin hubs to the focused cluster (or #1 hub)
    const focal = clusters.find((c) => c.key === selectedClusterKey) ?? clusters[0];
    if (showArcs && focal && clusters.length > 1) {
      const [fx, fy] = projectGeo(focal.longitude, focal.latitude, width, height, zoom, panX, panY);
      const topOrigins = clusters.filter((c) => c.key !== focal.key).slice(0, 18);
      for (const origin of topOrigins) {
        const [ox, oy] = projectGeo(origin.longitude, origin.latitude, width, height, zoom, panX, panY);
        const mx = (ox + fx) / 2;
        const my = (oy + fy) / 2 - Math.min(85, Math.hypot(fx - ox, fy - oy) * 0.24);
        const grad = ctx.createLinearGradient(ox, oy, fx, fy);
        grad.addColorStop(0, "rgba(56, 217, 245, 0.34)");
        grad.addColorStop(1, "rgba(240, 180, 41, 0.45)");
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.quadraticCurveTo(mx, my, fx, fy);
        ctx.stroke();
      }
    }

    // Draw beacons back-to-front (smaller first so major hubs stay crisp on top)
    for (let i = clusters.length - 1; i >= 0; i--) {
      const cluster = clusters[i];
      const [x, y] = projectGeo(cluster.longitude, cluster.latitude, width, height, zoom, panX, panY);
      if (x < -30 || x > width + 30 || y < -30 || y > height + 30) continue;
      const r = beaconRadius(cluster);
      const cveRatio = cluster.hostCount ? cluster.cveHostCount / cluster.hostCount : 0;
      const color =
        colorMode === "cve"
          ? cveRatio >= 0.45
            ? "#ff5c77"
            : cveRatio >= 0.15
              ? "#f0b429"
              : "#38d9f5"
          : cluster.requestCount >= 10_000
            ? "#f0b429"
            : cluster.hostCount >= 30
              ? "#38d9f5"
              : "#60a5fa";

      // Outer atmospheric signal ring
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.16;
      ctx.beginPath();
      ctx.arc(x, y, r + 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Core beacon
      ctx.globalAlpha = 0.84;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();

      // Crisp orbital pinpoint center
      ctx.fillStyle = "#fff8e1";
      ctx.globalAlpha = 0.92;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1.0, r * 0.28), 0, Math.PI * 2);
      ctx.fill();

      if (cluster.key === selectedClusterKey) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = "#f2f4f8";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(x, y, r + 6, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }, [beaconRadius, clusters, colorMode, polygons, selectedClusterKey, showArcs]);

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
      const nextZoom = Math.max(0.85, Math.min(24, cam.zoom * factor));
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
    (x: number, y: number): GeoCluster | null => {
      const { width, height } = sizeRef.current;
      const { zoom, panX, panY } = cameraRef.current;
      let best: GeoCluster | null = null;
      let bestDist = Infinity;
      for (const cluster of clusters) {
        const [bx, by] = projectGeo(cluster.longitude, cluster.latitude, width, height, zoom, panX, panY);
        const d = Math.hypot(bx - x, by - y);
        const hitR = Math.max(8, beaconRadius(cluster) + 4);
        if (d < hitR && d < bestDist) {
          best = cluster;
          bestDist = d;
        }
      }
      return best;
    },
    [beaconRadius, clusters]
  );

  return (
    <div className="viewport-box">
      <div className="canvas-hud-top-left">
        <div className="lens-switcher" role="group" aria-label="Beacon color encoding">
          <button
            type="button"
            className="lens-btn"
            aria-pressed={colorMode === "volume"}
            onClick={() => setColorMode("volume")}
          >
            Signal volume
          </button>
          <button
            type="button"
            className="lens-btn"
            aria-pressed={colorMode === "cve"}
            onClick={() => setColorMode("cve")}
          >
            CVE density
          </button>
        </div>
        <label
          className="badge"
          style={{ cursor: "pointer", background: "var(--bg-glass)", backdropFilter: "blur(8px)" }}
        >
          <input
            type="checkbox"
            checked={showArcs}
            onChange={(e) => setShowArcs(e.target.checked)}
            style={{ accentColor: "var(--accent-cyan)", margin: 0 }}
          />
          <span>Signal arcs</span>
        </label>
      </div>

      <canvas
        ref={canvasRef}
        className="viewport-canvas"
        tabIndex={0}
        role="img"
        aria-label="Global signal cartography map of Shodan geolocated hosts. Drag to pan, scroll to zoom, click a beacon to inspect hosts."
        onPointerDown={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          dragRef.current = {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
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
          const cluster = hitTest(x, y);
          e.currentTarget.style.cursor = cluster ? "pointer" : "grab";
          if (!cluster) {
            setTooltip(null);
          } else {
            const place = [cluster.city, cluster.country].filter(Boolean).join(", ");
            setTooltip({
              x: Math.min(x + 14, sizeRef.current.width - 280),
              y: Math.min(y + 14, sizeRef.current.height - 96),
              text: `${place}\n${formatNumber(cluster.hostCount)} hosts · ${formatCompact(cluster.requestCount)} reqs · ${formatNumber(cluster.cveHostCount)} with CVEs${
                cluster.topOrg ? `\nTop org: ${cluster.topOrg}` : ""
              }`
            });
          }
        }}
        onPointerUp={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          if (dragRef.current && !dragRef.current.moved) {
            const cluster = hitTest(x, y);
            onSelectCluster(cluster && cluster.key !== selectedClusterKey ? cluster : null);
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
          const step = 45;
          if (e.key === "ArrowLeft") {
            e.preventDefault();
            cameraRef.current.panX += step;
            draw();
          } else if (e.key === "ArrowRight") {
            e.preventDefault();
            cameraRef.current.panX -= step;
            draw();
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            cameraRef.current.panY += step;
            draw();
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            cameraRef.current.panY -= step;
            draw();
          } else if (e.key === "+" || e.key === "=") {
            e.preventDefault();
            zoomAt(1.35);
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
        <Compass size={12} color="#38d9f5" />
        <span>{formatNumber(geo?.totalGeolocatedHosts ?? 0)} geolocated hosts</span>
        <span>·</span>
        <span>{formatNumber(clusters.length)} signal clusters</span>
        <span>·</span>
        <span>{formatNumber(geo?.countries.length ?? 0)} countries</span>
        <span>·</span>
        <span>{zoomLabel}</span>
      </div>

      <div className="canvas-hud-bottom-right" aria-label="Map zoom controls">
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

      {loading && !clusters.length && (
        <div className="canvas-overlay-message">
          <div className="spinner" />
          <p>Mapping Shodan IP coordinates across the globe...</p>
        </div>
      )}
    </div>
  );
}
