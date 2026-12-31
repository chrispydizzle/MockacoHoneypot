import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { feature, mesh } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import countriesTopo from 'world-atlas/countries-110m.json';
import { useStore } from '../store';
import { FAMILIES, FAMILY_COLORS, DIMMED, ACCENT, heat } from '../theme';
import { fmt, flag } from '../format';
import { prepareCanvas, RankBars, Segmented, Tooltip, useSize, type TipState } from '../components/common';
import { countryOf, toggle, UNKNOWN_COUNTRY } from '../data';

const topo = countriesTopo as unknown as Topology<{ countries: GeometryCollection; land: GeometryCollection }>;
const land = feature(topo, topo.objects.land);
const borders = mesh(topo, topo.objects.countries, (a, b) => a !== b);
const graticule = d3.geoGraticule10();
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const NO_CVES = '#4a4236';
const NEUTRALS = new Set([FAMILY_COLORS[7], FAMILY_COLORS[8], NO_CVES]);

type ColorMode = 'family' | 'cves';

/** Where Shodan places each source, on a globe you can spin. Co-located hosts fan into small spirals. */
export function Globe() {
  const { data, mask, maskExcept, filters, setFilters, openSource, geoState, source } = useStore();
  const [wrapRef, size] = useSize<HTMLDivElement>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tip, setTip] = useState<TipState | null>(null);
  const [mode, setMode] = useState<ColorMode>('family');
  const rotation = useRef<[number, number]>([20, -25]);
  const zoom = useRef(1);
  const idleSince = useRef(performance.now());
  const dragging = useRef<{ x: number; y: number } | null>(null);
  const travelled = useRef(0);
  const projected = useRef<{ tree: d3.Quadtree<[number, number, number]> | null }>({ tree: null });
  const [, force] = useState(0);
  const flyTo = useRef<{ from: [number, number]; to: [number, number]; start: number } | null>(null);

  // Geolocated sources and their spiral rank among co-located hosts.
  const placed = useMemo(() => {
    const groups = new Map<string, number[]>();
    data.sources.forEach((s, i) => {
      if (s.geo?.lat == null || s.geo.lon == null) return;
      const key = `${s.geo.lat.toFixed(2)},${s.geo.lon.toFixed(2)}`;
      const g = groups.get(key);
      if (g) g.push(i);
      else groups.set(key, [i]);
    });
    const out: { i: number; lon: number; lat: number; rank: number }[] = [];
    for (const members of groups.values()) {
      members.sort((a, b) => data.sources[b].requests - data.sources[a].requests);
      members.forEach((i, rank) => out.push({ i, lon: data.sources[i].geo!.lon!, lat: data.sources[i].geo!.lat!, rank }));
    }
    return out;
  }, [data]);

  const maxCves = useMemo(() => d3.max(data.sources, (s) => s.geo?.cves ?? 0) ?? 1, [data]);

  // Draw loop: spins slowly while idle, eases to a country when one is chosen.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size.width) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    const draw = (now: number) => {
      const ctx = prepareCanvas(canvas, size.width, size.height);
      if (!ctx) return;
      if (flyTo.current) {
        const t = Math.min(1, (now - flyTo.current.start) / 900);
        const r = d3.interpolate(flyTo.current.from, flyTo.current.to)(d3.easeCubicInOut(t));
        rotation.current = [r[0], r[1]];
        if (t >= 1) flyTo.current = null;
        idleSince.current = now;
      } else if (!still && !dragging.current && now - idleSince.current > 3500) {
        rotation.current = [rotation.current[0] + 0.06, rotation.current[1]];
      }
      const cx = size.width * 0.42;
      const cy = size.height / 2;
      const radius = Math.min(size.width * 0.38, size.height * 0.44) * zoom.current;
      const projection = d3.geoOrthographic().rotate(rotation.current).translate([cx, cy]).scale(radius).clipAngle(90);
      const path = d3.geoPath(projection, ctx);

      ctx.clearRect(0, 0, size.width, size.height);
      // Atmosphere and ocean.
      const glow = ctx.createRadialGradient(cx, cy, radius * 0.9, cx, cy, radius * 1.18);
      glow.addColorStop(0, 'rgba(242,181,60,0.13)');
      glow.addColorStop(1, 'rgba(242,181,60,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.18, 0, Math.PI * 2);
      ctx.fill();
      const ocean = ctx.createRadialGradient(cx - radius * 0.35, cy - radius * 0.35, radius * 0.1, cx, cy, radius);
      ocean.addColorStop(0, '#211b13');
      ocean.addColorStop(1, '#100d09');
      ctx.fillStyle = ocean;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      path(graticule);
      ctx.strokeStyle = 'rgba(230,205,165,0.06)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      path(land);
      ctx.fillStyle = '#352d22';
      ctx.fill();
      ctx.beginPath();
      path(borders);
      ctx.strokeStyle = '#53483a';
      ctx.lineWidth = 0.6;
      ctx.stroke();

      // Points on the near hemisphere.
      const center: [number, number] = [-rotation.current[0], -rotation.current[1]];
      const spacing = 1.9 * Math.sqrt(zoom.current);
      const pts: [number, number, number][] = [];
      const dim = new Path2D();
      const colored = new Map<string, Path2D>();
      const live: number[] = [];
      for (const p of placed) {
        if (d3.geoDistance([p.lon, p.lat], center) > Math.PI / 2 - 0.02) continue;
        const xy = projection([p.lon, p.lat]);
        if (!xy) continue;
        const r = Math.sqrt(p.rank) * spacing;
        const a = p.rank * GOLDEN;
        const x = xy[0] + r * Math.cos(a);
        const y = xy[1] + r * Math.sin(a);
        const s = data.sources[p.i];
        pts.push([x, y, p.i]);
        if (!mask[p.i]) {
          dim.moveTo(x + 1.1, y);
          dim.arc(x, y, 1.1, 0, Math.PI * 2);
          continue;
        }
        live.push(pts.length - 1);
        const color = mode === 'family'
          ? FAMILY_COLORS[s.family]
          : s.geo!.cves > 0 ? heat(0.25 + 0.75 * Math.log(1 + s.geo!.cves) / Math.log(1 + maxCves)) : NO_CVES;
        let batch = colored.get(color);
        if (!batch) colored.set(color, (batch = new Path2D()));
        const rr = mode === 'cves' && s.geo!.cves > 0 ? 2.2 : 1.6;
        batch.moveTo(x + rr, y);
        batch.arc(x, y, rr, 0, Math.PI * 2);
      }
      ctx.fillStyle = DIMMED;
      ctx.fill(dim);
      // Neutral grays first so the colored marks sit on top.
      const order = [...colored.keys()].sort((a, b) => Number(NEUTRALS.has(b)) - Number(NEUTRALS.has(a)));
      for (const color of order) {
        ctx.fillStyle = color;
        ctx.fill(colored.get(color)!);
      }
      const selected = source !== null ? data.byId.get(source) : undefined;
      if (selected !== undefined) {
        const hit = pts.find((p) => p[2] === selected);
        if (hit) {
          ctx.beginPath();
          ctx.arc(hit[0], hit[1], 7, 0, Math.PI * 2);
          ctx.strokeStyle = ACCENT;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
      projected.current.tree = d3.quadtree<[number, number, number]>().x((p) => p[0]).y((p) => p[1]).addAll(live.map((k) => pts[k]));
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [data, mask, placed, size, mode, maxCves, source]);

  const local = (e: React.PointerEvent | React.WheelEvent | React.MouseEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top] as const;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    idleSince.current = performance.now();
    const [x, y] = local(e);
    if (dragging.current) {
      const dx = x - dragging.current.x;
      const dy = y - dragging.current.y;
      dragging.current = { x, y };
      travelled.current += Math.abs(dx) + Math.abs(dy);
      const k = 0.3 / zoom.current;
      rotation.current = [rotation.current[0] + dx * k, Math.max(-85, Math.min(85, rotation.current[1] - dy * k))];
      setTip(null);
      return;
    }
    const hit = projected.current.tree?.find(x, y, 8);
    if (!hit) return setTip(null);
    const s = data.sources[hit[2]];
    const g = s.geo!;
    setTip({
      x, y,
      content: (
        <>
          <div className="tip-title mono">{flag(g.cc)} {s.ip}</div>
          <div className="tip-row muted">{[g.city, g.country].filter(Boolean).join(', ')}</div>
          {g.org && <div className="tip-row">{g.org}{g.asn ? <span className="muted">, {g.asn}</span> : null}</div>}
          <div className="tip-row"><span className="family-dot" style={{ background: FAMILY_COLORS[s.family] }} />{FAMILIES[s.family]}</div>
          <div className="tip-row muted">{fmt.int(s.requests)} requests{g.cves ? `, ${g.cves} CVEs reported by Shodan` : ''}</div>
          {g.tags.length > 0 && <div className="tip-row">{g.tags.map((t) => <span key={t} className="tag">{t}</span>)}</div>}
        </>
      ),
    });
  };

  const onWheel = (e: React.WheelEvent) => {
    idleSince.current = performance.now();
    zoom.current = Math.max(0.6, Math.min(8, zoom.current * Math.exp(-e.deltaY * 0.0015)));
    force((n) => n + 1);
  };

  const onClick = (e: React.MouseEvent) => {
    if (travelled.current > 4) return; // the end of a spin, not a click
    const [x, y] = local(e);
    const hit = projected.current.tree?.find(x, y, 8);
    if (hit) openSource(data.sources[hit[2]].id);
  };

  // Country ranking honors every filter except the country filter itself.
  const ctxMask = maskExcept('countries');
  const countries = useMemo(() => {
    const counts = new Map<string, { n: number; cc: string | null; lat: number; lon: number; k: number }>();
    data.sources.forEach((s, i) => {
      if (!ctxMask[i]) return;
      const name = countryOf(s);
      let c = counts.get(name);
      if (!c) counts.set(name, (c = { n: 0, cc: s.geo?.cc ?? null, lat: 0, lon: 0, k: 0 }));
      c.n++;
      if (s.geo?.lat != null && s.geo.lon != null) {
        c.lat += s.geo.lat;
        c.lon += s.geo.lon;
        c.k++;
      }
    });
    return [...counts.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [data, ctxMask]);

  const orgs = useMemo(() => {
    const counts = new Map<string, number>();
    data.sources.forEach((s, i) => mask[i] && s.geo?.org && counts.set(s.geo.org, (counts.get(s.geo.org) ?? 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [data, mask]);

  const known = countries.filter(([name]) => name !== UNKNOWN_COUNTRY);
  const unknown = countries.find(([name]) => name === UNKNOWN_COUNTRY)?.[1].n ?? 0;

  const chooseCountry = (name: string, c: { lat: number; lon: number; k: number }) => {
    setFilters((f) => ({ ...f, countries: toggle(f.countries, name) }));
    if (c.k > 0 && !filters.countries.includes(name)) {
      flyTo.current = { from: rotation.current, to: [-c.lon / c.k, -c.lat / c.k], start: performance.now() };
    }
  };

  return (
    <div className="view globe" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        className="layer"
        role="img"
        aria-label="Globe of source locations reported by Shodan. Drag to rotate, scroll to zoom, click a dot for its dossier."
        onPointerDown={(e) => { (e.target as Element).setPointerCapture(e.pointerId); const [x, y] = local(e); dragging.current = { x, y }; travelled.current = 0; }}
        onPointerUp={() => { dragging.current = null; idleSince.current = performance.now(); }}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setTip(null)}
        onWheel={onWheel}
        onClick={onClick}
        style={{ cursor: dragging.current ? 'grabbing' : 'grab' }}
      />
      {geoState === 'loading' && <div className="geo-loading"><span className="spinner" />Reading Shodan profiles</div>}
      {geoState === 'error' && <div className="geo-loading" role="alert">Shodan locations didn’t load. Refresh to try again.</div>}

      <aside className="side-panel">
        <h2>Globe</h2>
        <Segmented label="Color dots by" value={mode} onChange={setMode} options={[['family', 'Path family'], ['cves', 'Reported CVEs']]} />
        {mode === 'cves' && (
          <div className="ramp-legend">
            <span>1</span><div className="ramp" style={{ background: `linear-gradient(90deg, ${heat(0.25)}, ${heat(1)})` }} /><span>{fmt.int(maxCves)}</span>
            <div className="hint">CVEs reported per host, log scale. Gray means none.</div>
          </div>
        )}
        <h3>Countries</h3>
        <RankBars format={fmt.int} onPick={(name) => chooseCountry(name, countries.find(([n]) => n === name)![1])}
          items={known.slice(0, 12).map(([name, c]) => ({ key: name, label: <>{flag(c.cc)} {name}</>, value: c.n, on: filters.countries.includes(name) }))} />
        <h3>Networks</h3>
        <RankBars format={fmt.int} onPick={(org) => setFilters((f) => ({ ...f, query: f.query === org.toLowerCase() ? '' : org.toLowerCase() }))}
          items={orgs.map(([org, n]) => ({ key: org, label: org, title: org, value: n, on: filters.query === org.toLowerCase() }))} />
        <p className="hint">
          {fmt.int(unknown)} matching sources have no Shodan location and aren’t drawn. Shodan reports the locations; they aren’t verified.
        </p>
      </aside>
      <Tooltip tip={tip} />
    </div>
  );
}
