import { Fragment, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';
import { useResource, useStore } from '../store';
import { api, type TrafficPeriod } from '../api';
import { isFiltered } from '../data';
import { FAMILIES, FAMILY_COLORS, FAMILY_SHORT } from '../theme';
import { dayOf, dayToDate, fmt, fmtStamp, isoDay } from '../format';
import { FamilyDot, LoadError, Loading, Method, Pager, Segmented, useSize, ViewHead } from '../components/common';
import {
  DAY, filterHours, HOUR, prepare, rank, terrain, zoomTo,
  type By, type Capture, type Group, type RankSort, type Range, type RouteFilters, type Terrain,
} from '../traffic';

type Metric = 'requests' | 'sources';
type Style = 'ridges' | 'heatmap';
const PAGE = 20;
const DEFAULT_DAYS = 30;

const shortDay = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const month = new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const clock = (ms: number) => new Date(ms).toISOString().slice(11, 16);
function spanText({ start, end }: Range) {
  if (start % DAY === 0 && end % DAY === 0) return end - start === DAY ? shortDay.format(start) : shortDay.formatRange(start, end - 1);
  const sameDay = Math.floor(start / DAY) === Math.floor((end - 1) / DAY);
  return `${shortDay.format(start)}, ${clock(start)} to ${sameDay ? '' : `${shortDay.format(end)}, `}${clock(end)}`;
}

/** Hourly traffic by path family, and the exact routes and IPs behind any peak. */
export function Routes() {
  const { data, filters, maskExcept, setFilters } = useStore();
  const { days } = filters;
  const [allTime, setAllTime] = useState(false);
  const period: TrafficPeriod = days ? { from: isoDay(days[0]), before: isoDay(days[1] + 1) } : { days: allTime ? null : DEFAULT_DAYS };
  const key = JSON.stringify(period);
  const traffic = useResource(key, async (_, signal) => prepare(await api.traffic(period, signal)));
  const capture = traffic.data;

  const [zoom, setZoom] = useState<Range>();
  const [family, setFamily] = useState<number>();
  useEffect(() => setZoom(undefined), [capture]);

  const others = isFiltered({ ...filters, days: null });
  const mask = maskExcept('days');
  const keep = useMemo(() => {
    if (!capture || !others) return null;
    return Uint8Array.from(capture.sources, (s) => mask[data.byId.get(s.hostId) ?? -1] ?? 0);
  }, [capture, others, mask, data]);
  const plot = useMemo(() => capture && terrain(capture, zoom, keep), [capture, zoom, keep]);

  return (
    <div className="view scroll">
      <ViewHead
        title="Routes"
        controls={!days && <Segmented label="Traffic to load" value={allTime ? 'all' : 'recent'} onChange={(v) => setAllTime(v === 'all')} options={[['recent', `Last ${DEFAULT_DAYS} days`], ['all', 'All time']]} />}
      >
        Requests by the path they asked for, hour by hour. Drag across the chart to zoom, or pick a family to narrow the list.
      </ViewHead>
      {traffic.error && <LoadError message={traffic.error} retry={traffic.reload} stale={!!capture} />}
      {!capture && traffic.loading && <Loading>Reading captured requests</Loading>}
      {capture && plot && (
        <div className={traffic.loading ? 'stale' : ''} aria-busy={traffic.loading}>
          <TerrainPanel plot={plot} family={family} setFamily={setFamily} zoom={zoom} setZoom={setZoom}
            useEverywhere={zoom && (() => setFilters((f) => ({ ...f, days: [dayOf(zoom.start), dayOf(zoom.end - 1)] })))} />
          <RouteTable capture={capture} plot={plot} family={family} clearFamily={() => setFamily(undefined)} />
        </div>
      )}
    </div>
  );
}

/** One family's activity. Curves run through bin centers and never overshoot a value. */
export function Trace({ values, max, log, heatmap = false }: { values: number[]; max: number; log: boolean; heatmap?: boolean }) {
  const id = useId();
  const heights = values.map((v) => (log ? Math.log1p(v) / Math.log1p(max) : v / max));
  const box = `0 0 ${values.length * 10} 40`;
  if (heatmap) {
    return (
      <svg className="trace" viewBox={box} preserveAspectRatio="none" aria-hidden="true">
        {heights.map((v, i) => <rect key={i} x={i * 10 + 0.5} y="4" width="9" height="32" fill="currentColor" opacity={v ? 0.16 + v * 0.84 : 0.05} />)}
      </svg>
    );
  }
  const y = heights.map((v) => Math.round((38 - v * 34) * 10) / 10);
  let path = `M0 ${y[0]}H5`;
  for (let i = 1; i < y.length; i++) path += `C${i * 10 - 1} ${y[i - 1]} ${i * 10 + 1} ${y[i]} ${i * 10 + 5} ${y[i]}`;
  path += `H${values.length * 10}`;
  return (
    <svg className="trace" viewBox={box} preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id={id} x2="0" y2="1"><stop stopColor="currentColor" stopOpacity=".42" /><stop offset="1" stopColor="currentColor" stopOpacity=".04" /></linearGradient></defs>
      <path d={`${path}V38H0z`} fill={`url(#${id})`} />
      <path d={path} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function TerrainPanel({ plot, family, setFamily, zoom, setZoom, useEverywhere }: {
  plot: Terrain; family?: number; setFamily: (f?: number) => void; zoom?: Range; setZoom: (r?: Range) => void; useEverywhere?: () => void;
}) {
  const [metric, setMetric] = useState<Metric>('requests');
  const [style, setStyle] = useState<Style>('ridges');
  const [log, setLog] = useState(true);
  const max = Math.max(1, ...plot.lanes.flatMap((lane) => lane.bins.map((b) => b[metric])));
  const step = plot.step >= DAY ? (plot.step === DAY ? 'day' : `${plot.step / DAY} days`) : plot.step === HOUR ? 'hour' : `${plot.step / HOUR} hours`;
  return (
    <section className="panel terrain" aria-label="Traffic by path family">
      <header>
        <h3>{spanText(plot.range)}</h3><span className="panel-note">One point per {step}, database time</span>
        <div className="view-controls">
          {zoom && <button className="button" onClick={useEverywhere}>Use these dates everywhere</button>}
          {zoom && <button className="button" onClick={() => setZoom()}><RotateCcw size={14} aria-hidden="true" />Reset zoom</button>}
          <Segmented label="Measure" value={metric} onChange={setMetric} options={[['requests', 'Requests'], ['sources', 'Sources']]} />
          <Segmented label="Chart style" value={style} onChange={setStyle} options={[['ridges', 'Ridges'], ['heatmap', 'Heatmap']]} />
          <label className="check"><input type="checkbox" checked={log} onChange={(e) => setLog(e.target.checked)} />Log scale</label>
        </div>
      </header>
      {plot.lanes.length === 0 ? <p className="quiet">No requests here. Widen the dates or clear a filter.</p> : (
        <div className="lanes">
          {plot.lanes.map((lane) => (
            <div key={lane.family} className="lane" data-off={family !== undefined && family !== lane.family}>
              <button aria-pressed={family === lane.family} onClick={() => setFamily(family === lane.family ? undefined : lane.family)}>
                <FamilyDot family={lane.family} /><span className="wide">{FAMILIES[lane.family]}</span><span className="narrow">{FAMILY_SHORT[lane.family]}</span>
              </button>
              <div style={{ color: FAMILY_COLORS[lane.family] }}><Trace values={lane.bins.map((b) => b[metric])} max={max} log={log} heatmap={style === 'heatmap'} /></div>
              <strong>{fmt.int(lane[metric])}</strong>
            </div>
          ))}
          <LaneCursor plot={plot} setZoom={setZoom} />
        </div>
      )}
    </section>
  );
}

function LaneCursor({ plot, setZoom }: { plot: Terrain; setZoom: (r?: Range) => void }) {
  const [ref, { width }] = useSize<HTMLDivElement>();
  const [at, setAt] = useState<{ bin: number; row: number } | null>(null);
  const [anchor, setAnchor] = useState<number | null>(null);
  const { count, lanes } = plot;
  const bin = Math.min(at?.bin ?? 0, count - 1);
  const row = Math.min(at?.row ?? 0, lanes.length - 1);
  const lane = lanes[row];
  const value = lane.bins[bin];
  const when = spanText(zoomTo(plot, bin, bin));

  const locate = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    const on = (v: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor(v * n)));
    return { bin: on((e.clientX - r.left) / r.width, count), row: on((e.clientY - r.top) / r.height, lanes.length) };
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (move) setAt({ bin: Math.max(0, Math.min(count - 1, bin + move[0])), row: Math.max(0, Math.min(lanes.length - 1, row + move[1])) });
    else if (e.key === 'Enter' && count > 1) setZoom(zoomTo(plot, bin, bin));
    else if (e.key === 'Escape') setZoom();
    else return;
    e.preventDefault();
  };

  const span = plot.range.end - plot.range.start;
  const stride = span <= 2 * DAY ? Math.max(1, Math.round((3 * HOUR) / plot.step)) : Math.max(1, Math.round(DAY / plot.step));
  const marks = Math.floor((count - 1) / stride) + 1;
  const every = Math.max(1, Math.ceil(marks / Math.max(2, Math.floor(width / 84))));
  const ticks = Array.from({ length: Math.ceil(marks / every) }, (_, i) => i * every * stride);
  const tickText = (time: number) => (span <= 2 * DAY ? clock(time) : span > 200 * DAY ? month.format(time) : shortDay.format(time));
  const left = (n: number) => `${(100 * n) / count}%`;

  return (
    <div
      ref={ref} className="lane-cursor" role="slider" tabIndex={0} aria-label="Read the chart. Arrow keys move, Enter zooms in, Escape resets."
      aria-valuemin={0} aria-valuemax={count - 1} aria-valuenow={bin}
      aria-valuetext={`${when}, ${FAMILIES[lane.family]}: ${value.requests} requests from ${value.sources} sources`}
      onKeyDown={onKeyDown} onFocus={(e) => e.currentTarget.matches(':focus-visible') && setAt({ bin, row })} onBlur={() => setAt(null)}
      onPointerMove={(e) => setAt(locate(e))} onPointerLeave={() => anchor === null && setAt(null)}
      onPointerDown={(e) => { if (e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); setAnchor(locate(e).bin); } }}
      onPointerCancel={() => setAnchor(null)}
      onPointerUp={(e) => {
        const to = locate(e).bin;
        if (anchor !== null && to !== anchor && Math.abs(to - anchor) < count - 1) setZoom(zoomTo(plot, anchor, to));
        setAnchor(null);
      }}
    >
      {ticks.map((n) => <span key={n} className="tick" style={{ left: left(n) }}>{tickText(plot.range.start + n * plot.step)}</span>)}
      {anchor !== null && <span className="lane-brush" style={{ left: left(Math.min(anchor, bin)), width: left(Math.abs(anchor - bin) + 1) }} />}
      {at && <span className="lane-line" style={{ left: left(bin + 0.5) }} />}
      {at && (
        <div className="tooltip" style={{ left: left(bin + 0.5), top: `${(100 * (row + 0.5)) / lanes.length}%`, transform: `translate(${bin > count / 2 ? 'calc(-100% - 14px)' : '14px'}, -50%)` }}>
          {anchor !== null && anchor !== bin ? <strong>{spanText(zoomTo(plot, anchor, bin))}</strong> : (
            <>
              <strong><FamilyDot family={lane.family} />{FAMILIES[lane.family]}</strong>
              <span>{when}</span><span>{fmt.int(value.requests)} requests from {fmt.int(value.sources)} sources</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function mainFamily(capture: Capture, group: Group) {
  const totals = new Map<number, number>();
  for (const h of group.hours) totals.set(capture.routes[h.route].family, (totals.get(capture.routes[h.route].family) ?? 0) + h.requests);
  return [...totals].sort((a, b) => b[1] - a[1])[0][0];
}

function Name({ capture, by, id }: { capture: Capture; by: By; id: number }) {
  if (by === 'source') return <bdi className="mono">{capture.sources[id].ipAddress}</bdi>;
  const { method, target } = capture.routes[id];
  return <><Method name={method} /><bdi className="mono truncate" title={target}>{target || '(empty path)'}</bdi></>;
}

function RouteTable({ capture, plot, family, clearFamily }: { capture: Capture; plot: Terrain; family?: number; clearFamily: () => void }) {
  const [by, setBy] = useState<By>('route');
  const [sort, setSort] = useState<{ key: RankSort; down: boolean }>({ key: 'requests', down: true });
  const [local, setLocal] = useState<RouteFilters>({});
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const top = useRef<HTMLElement>(null);
  const deferred = useDeferredValue(local);
  useEffect(() => { setLocal((f) => ({ query: f.query, method: f.method })); setOpen(null); }, [capture]);

  const hours = useMemo(() => filterHours(capture, plot.hours, { ...deferred, family }), [capture, plot, deferred, family]);
  const rows = useMemo(() => rank(hours, by, sort.key, sort.down), [hours, by, sort]);
  useEffect(() => { setPage(0); setOpen(null); }, [rows]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice(page * PAGE, (page + 1) * PAGE);
  const narrowed = family !== undefined || local.method || local.query || local.route !== undefined || local.source !== undefined;

  const pivot = (id: number) => {
    setLocal((f) => ({ ...f, [by]: id }));
    setBy(by === 'route' ? 'source' : 'route');
  };
  const heading = (key: RankSort, label: string) => (
    <th scope="col" className="num" aria-sort={sort.key !== key ? undefined : sort.down ? 'descending' : 'ascending'}>
      <button onClick={() => setSort({ key, down: sort.key !== key || !sort.down })}>{label}{sort.key === key && (sort.down ? <ArrowDown size={13} /> : <ArrowUp size={13} />)}</button>
    </th>
  );

  return (
    <section className="panel flush" ref={top} aria-label="Routes and sources">
      <header>
        <Segmented label="List by" value={by} onChange={setBy} options={[['route', `Routes (${fmt.int(plot.routes)})`], ['source', `Sources (${fmt.int(plot.sources)})`]]} />
        <div className="view-controls">
          {family !== undefined && <button className="chip" onClick={clearFamily}><FamilyDot family={family} />{FAMILIES[family]}<span aria-hidden="true">✕</span><span className="sr-only">Remove filter</span></button>}
          {(['route', 'source'] as const).map((k) => local[k] !== undefined && (
            <button key={k} className="chip" onClick={() => setLocal((f) => ({ ...f, [k]: undefined }))}><Name capture={capture} by={k} id={local[k]!} /><span aria-hidden="true">✕</span><span className="sr-only">Remove filter</span></button>
          ))}
          <input type="search" aria-label="Filter paths or IPs" placeholder="Path or IP" value={local.query ?? ''} onChange={(e) => setLocal((f) => ({ ...f, query: e.target.value }))} />
          <select aria-label="HTTP method" value={local.method ?? ''} onChange={(e) => setLocal((f) => ({ ...f, method: e.target.value }))}>
            <option value="">Any method</option>
            {[...new Set([...plot.methods, ...(local.method ? [local.method] : [])])].map((m) => <option key={m}>{m}</option>)}
          </select>
        </div>
      </header>
      <div className="table-wrap">
        <table className="data-table">
          <thead><tr>
            <th scope="col">{by === 'route' ? 'Route' : 'Source'}</th><th scope="col">{by === 'route' ? 'Family' : 'Main family'}</th><th scope="col">Activity</th>
            {heading('requests', 'Requests')}{heading('peers', by === 'route' ? 'Sources' : 'Routes')}{heading('last', 'Last seen')}
          </tr></thead>
          <tbody>
            {shown.map((g) => {
              const f = mainFamily(capture, g);
              return (
                <Fragment key={`${by}${g.id}`}>
                  <tr className={open === g.id ? 'open' : ''} onClick={() => setOpen(open === g.id ? null : g.id)}>
                    <th scope="row">
                      <button className="row-toggle" aria-expanded={open === g.id}>
                        {open === g.id ? <ChevronDown size={15} /> : <ChevronRight size={15} />}<Name capture={capture} by={by} id={g.id} />
                      </button>
                    </th>
                    <td><span className="family-name"><FamilyDot family={f} />{FAMILIES[f]}</span></td>
                    <td className="spark" style={{ color: FAMILY_COLORS[f] }}><Spark plot={plot} group={g} /></td>
                    <td className="num">{fmt.int(g.requests)}</td><td className="num">{fmt.int(g.peers)}</td><td className="num">{fmtStamp(g.last).slice(0, 16)}</td>
                  </tr>
                  {open === g.id && <tr className="expansion"><td colSpan={6}><RouteDetail capture={capture} by={by} group={g} pivot={() => pivot(g.id)} /></td></tr>}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <p className="quiet">Nothing matches. {narrowed && <button className="link" onClick={() => { setLocal({}); clearFamily(); }}>Clear this list’s filters</button>}</p>}
      </div>
      {plot.unattributed > 0 && <p className="panel-foot">{fmt.int(plot.unattributed)} requests have no host on record. They count toward routes only, and drop out when you filter by source.</p>}
      <Pager page={page} pages={pages} total={fmt.int(rows.length)} noun={by === 'route' ? 'routes' : 'sources'} onPage={(p) => { setPage(p); top.current?.scrollIntoView({ block: 'start' }); }} />
    </section>
  );
}

function Spark({ plot, group }: { plot: Terrain; group: Group }) {
  const bins = Math.min(60, plot.count);
  const values = Array<number>(bins).fill(0);
  const span = plot.range.end - plot.range.start;
  for (const h of group.hours) values[Math.min(bins - 1, Math.floor(((h.first - plot.range.start) / span) * bins))] += h.requests;
  return <Trace values={values} max={Math.max(...values)} log />;
}

function RouteDetail({ capture, by, group, pivot }: { capture: Capture; by: By; group: Group; pivot: () => void }) {
  const { openSource, setFilters, setView } = useStore();
  const other: By = by === 'route' ? 'source' : 'route';
  const peers = useMemo(() => rank(group.hours, other, 'requests'), [group, other]);
  const ids = by === 'route' ? peers.map((p) => capture.sources[p.id].hostId) : [];
  return (
    <div className="route-detail">
      <dl className="facts">
        <div><dt>First seen here</dt><dd>{fmtStamp(group.first)}</dd></div>
        <div><dt>Last seen here</dt><dd>{fmtStamp(group.last)}</dd></div>
        <div><dt>Busiest day</dt><dd>{busiestDay(group)}</dd></div>
      </dl>
      <div>
        <h4>{by === 'route' ? 'Top sources' : 'Top routes'}</h4>
        <ul className="peer-list">
          {peers.slice(0, 8).map((p) => (
            <li key={p.id}>
              {other === 'source'
                ? <button className="link" onClick={() => openSource(capture.sources[p.id].hostId)}><Name capture={capture} by={other} id={p.id} /></button>
                : <span><Name capture={capture} by={other} id={p.id} /></span>}
              <span className="amount">{fmt.int(p.requests)}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="detail-actions">
        <button className="button" onClick={pivot}>List all {fmt.int(peers.length)} {other === 'source' ? 'sources' : 'routes'}</button>
        {by === 'source' && <button className="button" onClick={() => openSource(capture.sources[group.id].hostId)}>Open dossier</button>}
        {ids.length > 0 && <button className="button" onClick={() => { setFilters((f) => ({ ...f, selection: ids })); setView('constellation'); }}>Show these sources in the constellation</button>}
      </div>
    </div>
  );
}

function busiestDay(group: Group) {
  const days = new Map<number, number>();
  for (const h of group.hours) days.set(dayOf(h.first), (days.get(dayOf(h.first)) ?? 0) + h.requests);
  const [day, n] = [...days].sort((a, b) => b[1] - a[1])[0];
  return `${shortDay.format(dayToDate(day))}, ${fmt.int(n)} requests`;
}
