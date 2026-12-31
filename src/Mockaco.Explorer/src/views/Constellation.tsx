import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { useStore } from '../store';
import { FAMILIES, FAMILY_COLORS, FAMILY_SHORT, DIMMED, ACCENT, INK } from '../theme';
import { fmt, fmtDay, flag } from '../format';
import { prepareCanvas, Tooltip, useSize, type TipState } from '../components/common';
import { toggle, type Source } from '../data';

/** The legend sits beside the plot, or under it on a phone. */
const legendWidth = (width: number) => (width > 700 ? 220 : 20);
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/**
 * Behavior constellation. Every source is a dot at its PCA position. Sources with identical request
 * sets share a position, so they are fanned into a sunflower spiral around it: cluster area is
 * proportional to how many hosts ran that exact playbook, with the noisiest host at the center.
 */
export function Constellation() {
  const { data, mask, filters, setFilters, openSource, source, neighbors } = useStore();
  const [wrapRef, size] = useSize<HTMLDivElement>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<SVGSVGElement>(null);
  const [transform, setTransform] = useState(d3.zoomIdentity);
  const [tip, setTip] = useState<TipState | null>(null);
  const [hoverFamily, setHoverFamily] = useState<number | null>(null);
  const [hoverSource, setHoverSource] = useState<number | null>(null);
  const [lasso, setLasso] = useState<[number, number][] | null>(null);
  const positions = useRef<Float32Array>(new Float32Array());
  const quadtree = useRef<d3.Quadtree<number> | null>(null);

  // Spiral rank within each fingerprint cluster, heaviest sender first.
  const rank = useMemo(() => {
    const r = new Int32Array(data.sources.length);
    for (const c of data.campaigns.values()) {
      const members = [...c.members].sort((a, b) => data.sources[b].requests - data.sources[a].requests);
      members.forEach((m, i) => (r[m] = i));
    }
    return r;
  }, [data]);

  // Fit the PCA plane into the view (leaving room for the legend), with spirals sized so the largest
  // cluster never takes more than about a fifth of the shorter side.
  const scales = useMemo(() => {
    const side = legendWidth(size.width);
    const biggest = Math.max(1, ...[...data.campaigns.values()].map((c) => c.members.length));
    const short = Math.max(1, Math.min(size.width - side - 10, size.height));
    const spacing = Math.min(2.05, (0.1 * short) / Math.sqrt(biggest));
    const pad = Math.sqrt(biggest) * spacing + 24;
    const left = 20;
    const right = size.width - side;
    const xs = d3.extent(data.sources, (s) => s.x) as [number, number];
    const ys = d3.extent(data.sources, (s) => s.y) as [number, number];
    const w = Math.max(1, right - left - pad * 2);
    const h = Math.max(1, size.height - pad * 2);
    // Equal aspect so distances stay meaningful.
    const k = Math.min(w / (xs[1] - xs[0] || 1), h / (ys[1] - ys[0] || 1));
    const cx = (xs[0] + xs[1]) / 2;
    const cy = (ys[0] + ys[1]) / 2;
    return {
      x: (v: number) => (left + right) / 2 + (v - cx) * k,
      y: (v: number) => size.height / 2 - (v - cy) * k,
      spacing: (zoomK: number) => spacing * Math.pow(zoomK, 0.4),
    };
  }, [data, size]);

  // Biggest clusters in the current filter get a direct label.
  const labels = useMemo(() => {
    const counts = new Map<string, number>();
    data.sources.forEach((s, i) => mask[i] && counts.set(s.fingerprint, (counts.get(s.fingerprint) ?? 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 7)
      .filter(([, n]) => n >= 15)
      .map(([fp, n]) => {
        const campaign = data.campaigns.get(fp)!;
        const lead = data.sources[campaign.members[0]];
        return { key: fp, label: campaign.label, members: campaign.members.length, n, x: lead.x, y: lead.y };
      });
  }, [data, mask]);

  // Zoom & pan. Shift-drag is reserved for the lasso.
  useEffect(() => {
    const el = overlayRef.current;
    if (!el) return;
    const zoom = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.5, 40])
      .filter((e) => !e.shiftKey && !e.button)
      .on('zoom', (e) => setTransform(e.transform));
    d3.select(el).call(zoom).on('dblclick.zoom', null);
    const reset = () => d3.select(el).transition().duration(600).call(zoom.transform, d3.zoomIdentity);
    el.addEventListener('dblclick', reset);
    return () => {
      d3.select(el).on('.zoom', null);
      el.removeEventListener('dblclick', reset);
    };
  }, []);

  // Draw.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size.width) return;
    const ctx = prepareCanvas(canvas, size.width, size.height);
    if (!ctx) return;
    ctx.clearRect(0, 0, size.width, size.height);

    const n = data.sources.length;
    if (positions.current.length !== n * 2) positions.current = new Float32Array(n * 2);
    const pos = positions.current;
    const spacing = scales.spacing(transform.k);
    for (let i = 0; i < n; i++) {
      const s = data.sources[i];
      const r = Math.sqrt(rank[i]) * spacing;
      const a = rank[i] * GOLDEN;
      pos[i * 2] = transform.applyX(scales.x(s.x)) + r * Math.cos(a);
      pos[i * 2 + 1] = transform.applyY(scales.y(s.y)) + r * Math.sin(a);
    }

    const radius = (s: Source) => Math.min(3, 0.95 + 0.3 * Math.log10(1 + s.requests)) * Math.min(1.8, Math.pow(transform.k, 0.25));
    const visible = (i: number) => {
      const x = pos[i * 2], y = pos[i * 2 + 1];
      return x > -10 && y > -10 && x < size.width + 10 && y < size.height + 10;
    };

    // Batch one path per color: dimmed context first, then live marks.
    const batches: Path2D[] = FAMILY_COLORS.map(() => new Path2D());
    const dim = new Path2D();
    for (let i = 0; i < n; i++) {
      if (!visible(i)) continue;
      const s = data.sources[i];
      const live = mask[i] && (hoverFamily === null || s.family === hoverFamily);
      const p = live ? batches[s.family] : dim;
      const r = radius(s);
      p.moveTo(pos[i * 2] + r, pos[i * 2 + 1]);
      p.arc(pos[i * 2], pos[i * 2 + 1], r, 0, Math.PI * 2);
    }
    ctx.fillStyle = DIMMED;
    ctx.fill(dim);
    // Neutral families first so the colored ones sit on top.
    for (const f of [8, 7, 0, 1, 2, 3, 4, 5, 6]) {
      ctx.fillStyle = FAMILY_COLORS[f];
      ctx.fill(batches[f]);
    }

    const ring = (i: number, color: string, r: number) => {
      ctx.beginPath();
      ctx.arc(pos[i * 2], pos[i * 2 + 1], r, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
    };
    const selected = source !== null ? data.byId.get(source) : undefined;
    if (selected !== undefined) {
      // Arcs run from the open host to its closest look-alikes.
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 1.2;
      for (const n of neighbors) {
        const j = data.byId.get(n.hostId);
        if (j === undefined) continue;
        const [ax, ay, bx, by] = [pos[selected * 2], pos[selected * 2 + 1], pos[j * 2], pos[j * 2 + 1]];
        ctx.globalAlpha = 0.25 + 0.6 * n.similarity;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.quadraticCurveTo((ax + bx) / 2 + (by - ay) * 0.18, (ay + by) / 2 - (bx - ax) * 0.18, bx, by);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ring(j, ACCENT, 4);
      }
      ring(selected, ACCENT, 7);
    }
    if (hoverSource !== null) ring(hoverSource, INK, 5);

    quadtree.current = d3.quadtree<number>()
      .x((i) => pos[i * 2]).y((i) => pos[i * 2 + 1])
      .addAll(d3.range(n).filter((i) => visible(i)));
  }, [data, mask, rank, scales, size, transform, hoverFamily, hoverSource, source, neighbors]);

  const pick = (x: number, y: number) => quadtree.current?.find(x, y, 10) ?? null;

  const local = (e: React.PointerEvent | React.MouseEvent): [number, number] => {
    const rect = overlayRef.current!.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!e.shiftKey) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    setLasso([local(e)]);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const [x, y] = local(e);
    if (lasso) {
      setLasso((l) => (l ? [...l, [x, y]] : l));
      return;
    }
    const i = pick(x, y);
    setHoverSource(i);
    if (i === null) return setTip(null);
    const s = data.sources[i];
    const c = data.campaigns.get(s.fingerprint)!;
    setTip({
      x, y,
      content: (
        <>
          <div className="tip-title mono">{flag(s.geo?.cc)} {s.ip}</div>
          <div className="tip-row"><span className="family-dot" style={{ background: FAMILY_COLORS[s.family] }} />{FAMILIES[s.family]}</div>
          <div className="tip-row muted">{fmt.int(s.requests)} requests, {s.pathCount} distinct paths</div>
          {s.geo?.org && <div className="tip-row muted">{s.geo.org}</div>}
          <div className="tip-row muted">{fmtDay(s.firstDay)}{s.lastDay !== s.firstDay ? ` to ${fmtDay(s.lastDay)}` : ''}</div>
          <div className="tip-rule" />
          <div className="tip-row mono small">{s.fpLabel}</div>
          <div className="tip-row muted small">Playbook shared by {fmt.int(c.members.length)} source{c.members.length === 1 ? '' : 's'}</div>
        </>
      ),
    });
  };

  const onPointerUp = () => {
    if (!lasso) return;
    if (lasso.length > 4) {
      const pos = positions.current;
      const ids: number[] = [];
      data.sources.forEach((s, i) => {
        if (mask[i] && d3.polygonContains(lasso, [pos[i * 2], pos[i * 2 + 1]])) ids.push(s.id);
      });
      setFilters((f) => ({ ...f, selection: ids.length ? ids : null }));
    }
    setLasso(null);
  };

  const onClick = (e: React.MouseEvent) => {
    if (e.shiftKey) return;
    const [x, y] = local(e);
    const i = pick(x, y);
    if (i !== null) openSource(data.sources[i].id);
  };

  const familyCounts = useMemo(() => {
    const counts = new Array(FAMILIES.length).fill(0);
    data.sources.forEach((s, i) => mask[i] && counts[s.family]++);
    return counts;
  }, [data, mask]);

  return (
    <div className="view constellation" ref={wrapRef}>
      <canvas ref={canvasRef} className="layer" aria-hidden="true" />
      <svg
        ref={overlayRef}
        className="layer overlay"
        width={size.width}
        height={size.height}
        role="img"
        aria-label={`Constellation of ${data.sources.length} sources by behavior. Click a dot to open its dossier.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => { setTip(null); setHoverSource(null); }}
        onClick={onClick}
        style={{ cursor: hoverSource !== null ? 'pointer' : lasso ? 'crosshair' : 'grab' }}
      >
        {layoutLabels(labels, transform, scales, size).map((l) => (
          <g key={l.key} className="cluster-label" pointerEvents="none">
            <circle cx={l.cx} cy={l.cy} r={l.r} />
            <line x1={l.ax} y1={l.ay} x2={l.tx} y2={l.ty} />
            <text x={l.tx + (l.anchor === 'start' ? 4 : -4)} y={l.ty} dy="0.32em" textAnchor={l.anchor}>
              <tspan className="cluster-count">{fmt.int(l.n)}</tspan>
              <tspan dx="6">{l.text}</tspan>
            </text>
          </g>
        ))}
        {lasso && <path className="lasso" d={`M${lasso.map((p) => p.join(',')).join('L')}Z`} />}
      </svg>

      <div className="legend floating" role="group" aria-label="Path families">
        <div className="legend-title">Mostly asks for</div>
        {FAMILIES.map((name, f) => {
          const on = filters.families.length === 0 || filters.families.includes(f);
          return (
            <button
              key={name}
              className={`legend-item ${on ? '' : 'off'}`}
              aria-pressed={filters.families.includes(f)}
              onMouseEnter={() => setHoverFamily(f)}
              onMouseLeave={() => setHoverFamily(null)}
              onFocus={() => setHoverFamily(f)}
              onBlur={() => setHoverFamily(null)}
              onClick={() => setFilters((x) => ({ ...x, families: toggle(x.families, f) }))}
              title={name}
            >
              <span className="family-dot" style={{ background: FAMILY_COLORS[f] }} />
              <span className="legend-label">{FAMILY_SHORT[f]}</span>
              <span className="legend-value">{fmt.compact(familyCounts[f])}</span>
            </button>
          );
        })}
      </div>

      <div className="view-caption">
        <h2>Constellation</h2>
        <p>Each dot is a source. Close dots asked for similar things, and a spiral is a group that sent the exact same set. The two axes keep {fmt.pct(data.explainedVariance)} of the variation.</p>
        <p><kbd>Scroll</kbd> zoom <kbd>Drag</kbd> pan <kbd>Shift</kbd> + <kbd>Drag</kbd> pick a group <kbd>Double-click</kbd> reset</p>
      </div>
      <Tooltip tip={tip} />
    </div>
  );
}

interface Placed { key: string; n: number; text: string; cx: number; cy: number; r: number; ax: number; ay: number; tx: number; ty: number; anchor: 'start' | 'end' }

/** Places cluster labels at one of four diagonals, skipping any that would collide or leave the view. */
function layoutLabels(
  labels: { key: string; label: string; members: number; n: number; x: number; y: number }[],
  transform: d3.ZoomTransform,
  scales: { x: (v: number) => number; y: (v: number) => number; spacing: (k: number) => number },
  size: { width: number; height: number },
): Placed[] {
  const boxes: [number, number, number, number][] = [[0, 0, 350, 170]]; // the caption's corner
  const circles = labels.map((l) => ({
    key: l.key, x: transform.applyX(scales.x(l.x)), y: transform.applyY(scales.y(l.y)), r: Math.sqrt(l.members) * scales.spacing(transform.k) + 5,
  }));
  const out: Placed[] = [];
  for (const { key, label, members, n, x, y } of labels) {
    const cx = transform.applyX(scales.x(x));
    const cy = transform.applyY(scales.y(y));
    const r = Math.sqrt(members) * scales.spacing(transform.k) + 5;
    const text = label.length > 40 ? `${label.slice(0, 39)}…` : label;
    const w = (text.length + String(n).length + 2) * 6.9 + 8;
    for (const [dx, dy] of [[1, -1], [-1, -1], [1, 1], [-1, 1]]) {
      const ax = cx + dx * r * 0.707;
      const ay = cy + dy * r * 0.707;
      const tx = ax + dx * 14;
      const ty = ay + dy * 14;
      const box: [number, number, number, number] = dx > 0 ? [tx, ty - 9, tx + w, ty + 9] : [tx - w, ty - 9, tx, ty + 9];
      const inside = box[0] > 4 && box[1] > 4 && box[2] < size.width - legendWidth(size.width) + 6 && box[3] < size.height - 60;
      const clear = boxes.every((b) => box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]);
      const open = circles.every((c) => c.key === key
        || Math.hypot(c.x - Math.max(box[0], Math.min(box[2], c.x)), c.y - Math.max(box[1], Math.min(box[3], c.y))) > c.r);
      if (inside && clear && open) {
        boxes.push(box);
        out.push({ key, n, text, cx, cy, r, ax, ay, tx, ty, anchor: dx > 0 ? 'start' : 'end' });
        break;
      }
    }
  }
  return out;
}
