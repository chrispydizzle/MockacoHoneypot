import { useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { useStore } from '../store';
import { FAMILIES, FAMILY_COLORS, FAMILY_SHORT, heat, STACK_ORDER } from '../theme';
import { dayToDate, fmt, fmtDay, flag } from '../format';
import { Segmented, Tooltip, useSize, ViewHead, type TipState } from '../components/common';
import { GAP_DAYS, GAP_PX, segmentScale } from '../timeScale';

type Metric = 'sources' | 'requests' | 'new';

export function Pulse() {
  const { data, mask, maskExcept, filters, setFilters, openSource } = useStore();
  const [metric, setMetric] = useState<Metric>('sources');
  const [signalOnly, setSignalOnly] = useState(false);
  const [chartRef, size] = useSize<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const [hoverDay, setHoverDay] = useState<number | null>(null);
  const [brush, setBrush] = useState<[number, number] | null>(null);
  const brushStart = useRef<number | null>(null);

  const ctxMask = maskExcept('days');
  const margin = { top: 16, right: 20, bottom: 30, left: 52 };
  const width = Math.max(0, size.width - margin.left - margin.right);
  const height = Math.max(0, size.height - margin.top - margin.bottom);

  // Daily series per family, honoring every filter except the time window.
  const series = useMemo(() => {
    const { source, day, count } = data.activity;
    const perDay = new Map<number, Float64Array>();
    const seen = new Map<number, Set<number>>();
    const firstDayOf = new Map<number, number>();
    data.sources.forEach((s) => firstDayOf.set(s.index, s.firstDay));
    for (let i = 0; i < day.length; i++) {
      const si = source[i];
      if (si < 0 || !ctxMask[si]) continue;
      const d = day[i];
      let row = perDay.get(d);
      if (!row) perDay.set(d, (row = new Float64Array(FAMILIES.length)));
      const fam = data.sources[si].family;
      if (signalOnly && fam >= 7) continue;
      if (metric === 'requests') row[fam] += count[i];
      else {
        let set = seen.get(d);
        if (!set) seen.set(d, (set = new Set()));
        if (set.has(si)) continue;
        set.add(si);
        if (metric === 'sources' || firstDayOf.get(si) === d) row[fam] += 1;
      }
    }
    return perDay;
  }, [data, ctxMask, metric, signalOnly]);

  const activeDays = useMemo(() => {
    const all = new Set<number>();
    for (let i = 0; i < data.activity.day.length; i++) all.add(data.activity.day[i]);
    return [...all].sort((a, b) => a - b);
  }, [data]);

  const x = useMemo(() => segmentScale(activeDays, width), [activeDays, width]);

  const { areas, y } = useMemo(() => {
    let maxY = 1;
    const perSegment = x.segs.map((seg) => {
      const rows: { day: number; values: Float64Array }[] = [];
      for (let d = seg.start; d <= seg.end; d++) {
        const values = series.get(d) ?? new Float64Array(FAMILIES.length);
        rows.push({ day: d, values });
        maxY = Math.max(maxY, d3.sum(values));
      }
      return rows;
    });
    const y = d3.scaleLinear().domain([0, maxY]).nice().range([height, 0]);
    const stack = d3.stack<{ day: number; values: Float64Array }, number>()
      .keys(STACK_ORDER)
      .value((r, k) => r.values[k]);
    const area = d3.area<d3.SeriesPoint<{ day: number; values: Float64Array }>>()
      .x((p) => x.scale(p.data.day))
      .y0((p) => y(p[0]))
      .y1((p) => y(p[1]))
      .curve(d3.curveMonotoneX);
    const areas = STACK_ORDER.map((fam) => ({ fam, d: '' }));
    perSegment.forEach((rows) => {
      if (!rows.length) return;
      stack(rows).forEach((layer, k) => (areas[k].d += area(layer) ?? ''));
    });
    return { areas, y };
  }, [series, x, height]);

  const toDay = (e: React.PointerEvent) => {
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    return x.invert(e.clientX - rect.left - margin.left);
  };

  const onMove = (e: React.PointerEvent) => {
    const day = toDay(e);
    setHoverDay(day);
    if (brushStart.current !== null) {
      const a = brushStart.current;
      setBrush([Math.min(a, day), Math.max(a, day)]);
    }
    const values = series.get(day);
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    const total = values ? d3.sum(values) : 0;
    setTip({
      x: e.clientX - rect.left, y: e.clientY - rect.top,
      content: (
        <>
          <div className="tip-title">{fmtDay(day)} <span className="muted">{dayToDate(day).toLocaleDateString('en', { weekday: 'long', timeZone: 'UTC' })}</span></div>
          <div className="tip-row"><strong>{fmt.int(total)}</strong>&nbsp;<span className="muted">{metric === 'requests' ? 'requests' : metric === 'new' ? 'first-time sources' : 'active sources'}</span></div>
          {values && [...STACK_ORDER].reverse().filter((f) => values[f] > 0).map((f) => (
            <div key={f} className="tip-row tip-split">
              <span><span className="family-dot" style={{ background: FAMILY_COLORS[f] }} />{FAMILIES[f]}</span>
              <span className="mono">{fmt.int(values[f])}</span>
            </div>
          ))}
        </>
      ),
    });
  };

  const onDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    brushStart.current = toDay(e);
    setBrush(null);
  };
  const onUp = () => {
    const b = brush;
    brushStart.current = null;
    setBrush(null);
    if (b && b[1] > b[0]) setFilters((f) => ({ ...f, days: b }));
    else if (filters.days) setFilters((f) => ({ ...f, days: null }));
  };

  const shown = brush ?? filters.days;

  // Hour-of-week clock and busiest sources use the full filter, including the time window.
  const { clock, clockMax, busiest } = useMemo(() => {
    const { source, day, hour, count } = data.activity;
    const clock = new Float64Array(7 * 24);
    const perSource = new Map<number, number>();
    for (let i = 0; i < day.length; i++) {
      const si = source[i];
      if (si < 0 || !mask[si]) continue;
      if (filters.days && (day[i] < filters.days[0] || day[i] > filters.days[1])) continue;
      const weekday = (dayToDate(day[i]).getUTCDay() + 6) % 7; // Monday = 0
      clock[weekday * 24 + hour[i]] += count[i];
      perSource.set(si, (perSource.get(si) ?? 0) + count[i]);
    }
    const busiest = [...perSource.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
    return { clock, clockMax: d3.max(clock) ?? 1, busiest };
  }, [data, mask, filters.days]);

  return (
    <div className="view scroll pulse">
      <ViewHead title="Pulse" controls={<>
        <label className="check"><input type="checkbox" checked={signalOnly} onChange={(e) => setSignalOnly(e.target.checked)} />Hide discovery and other</label>
        <Segmented label="Measure" value={metric} onChange={setMetric} options={[['sources', 'Active sources'], ['new', 'New sources'], ['requests', 'Requests']]} />
      </>}>
        Activity by day, stacked by what each source mostly asks for. Drag across the chart to filter every view to those days. Gaps over {GAP_DAYS} days are cut out.
      </ViewHead>

      <div className="pulse-chart" ref={chartRef}>
        {width > 0 && (
          <svg width={size.width} height={size.height} role="img" aria-label="Stacked daily activity by path family. Drag to select a time window.">
            <g transform={`translate(${margin.left},${margin.top})`}>
              {y.ticks(4).map((t) => (
                <g key={t} className="grid" transform={`translate(0,${y(t)})`}>
                  <line x2={width} />
                  <text x={-8} dy="0.32em" textAnchor="end">{fmt.compact(t)}</text>
                </g>
              ))}
              {areas.map(({ fam, d }) => (
                <path key={fam} d={d} fill={FAMILY_COLORS[fam]} stroke="var(--page)" strokeWidth={0.75} />
              ))}
              {x.segs.map((s, i) => {
                const px = s.x1 - s.x0;
                const months = d3.utcMonth.range(dayToDate(s.start), dayToDate(s.end + 1));
                const step = Math.max(1, Math.ceil(months.length / Math.max(1, px / 70)));
                return (
                  <g key={s.start} className="axis">
                    {months.filter((_, k) => k % step === 0).map((m) => {
                      const mx = x.scale(Math.floor(m.getTime() / 86_400_000));
                      return (
                        <g key={m.getTime()} transform={`translate(${mx},${height})`}>
                          <line y2={5} />
                          <text y={18} textAnchor="middle">{d3.utcFormat(m.getUTCMonth() === 0 || k0(months, m) ? '%b %Y' : '%b')(m)}</text>
                        </g>
                      );
                    })}
                    {i > 0 && <text className="gap-mark" x={s.x0 - GAP_PX / 2} y={height + 4} textAnchor="middle">⫽</text>}
                  </g>
                );
              })}
              <line className="baseline" x2={width} y1={height} y2={height} />
              {shown && (
                <rect className="brush-rect" x={x.scale(shown[0]) - 2} width={Math.max(4, x.scale(shown[1]) - x.scale(shown[0]) + 4)} y={0} height={height} />
              )}
              {hoverDay !== null && <line className="crosshair" x1={x.scale(hoverDay)} x2={x.scale(hoverDay)} y2={height} />}
              <rect
                width={width} height={height} fill="transparent"
                onPointerMove={onMove} onPointerDown={onDown} onPointerUp={onUp}
                onPointerLeave={() => { setTip(null); setHoverDay(null); }}
                style={{ cursor: 'col-resize' }}
              />
            </g>
          </svg>
        )}
        <Tooltip tip={tip} />
      </div>

      <div className="legend inline" aria-label="Path families">
        {[...STACK_ORDER].reverse().map((f) => (
          <span key={f} className="legend-item static"><span className="family-dot" style={{ background: FAMILY_COLORS[f] }} />{FAMILY_SHORT[f]}</span>
        ))}
      </div>

      <div className="pulse-lower">
        <section className="panel">
          <header><h3>Hour of the week</h3><span className="panel-note">Requests, database time</span></header>
          <WeekClock clock={clock} max={clockMax} />
        </section>
        <section className="panel">
          <header><h3>Loudest sources</h3>{filters.days && <span className="panel-note">In these days</span>}</header>
          <ol className="row-list">
            {busiest.map(([si, n]) => {
              const s = data.sources[si];
              return (
                <li key={si}>
                  <button onClick={() => openSource(s.id)}>
                    <span className="family-dot" style={{ background: FAMILY_COLORS[s.family] }} />
                    <span className="mono">{flag(s.geo?.cc)} {s.ip}</span>
                    <span className="truncate">{s.geo?.org ?? s.fpLabel}</span>
                    <span className="amount">{fmt.int(n)}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </div>
  );
}

function k0(months: Date[], m: Date) {
  return months[0] === m;
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Seven rings (Monday inside, Sunday outside) by 24 hour sectors, midnight at the top. */
function WeekClock({ clock, max }: { clock: Float64Array; max: number }) {
  const [tip, setTip] = useState<TipState | null>(null);
  const size = 280;
  const inner = 34;
  const ring = (size / 2 - inner - 22) / 7;
  const arc = d3.arc<{ d: number; h: number }>()
    .innerRadius((c) => inner + c.d * ring + 1)
    .outerRadius((c) => inner + (c.d + 1) * ring - 0.5)
    .startAngle((c) => (c.h / 24) * Math.PI * 2 + 0.012)
    .endAngle((c) => ((c.h + 1) / 24) * Math.PI * 2 - 0.012)
    .cornerRadius(1.5);
  const cells = d3.range(7 * 24).map((i) => ({ d: Math.floor(i / 24), h: i % 24, v: clock[i] }));
  // Log scale: a single scanner can put tens of thousands of requests in one hour.
  const min = Math.max(1, d3.min(clock.filter((v) => v > 0)) ?? 1);
  const scale = d3.scaleLog().domain([min, Math.max(min * 2, max)]).range([0, 1]).clamp(true);
  return (
    <div className="week-clock">
      <svg viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`} role="img" aria-label="Requests by weekday and hour">
        {cells.map((c) => (
          <path
            key={`${c.d}-${c.h}`}
            d={arc(c) ?? ''}
            fill={c.v ? heat(0.1 + 0.9 * scale(c.v)) : 'var(--raised)'}
            onPointerMove={(e) => {
              const rect = (e.currentTarget.ownerSVGElement!.parentElement as HTMLElement).getBoundingClientRect();
              setTip({ x: e.clientX - rect.left, y: e.clientY - rect.top, content: <><div className="tip-title">{DAYS[c.d]} {String(c.h).padStart(2, '0')}:00</div><div className="tip-row">{fmt.int(c.v)} requests</div></> });
            }}
            onPointerLeave={() => setTip(null)}
          />
        ))}
        {[0, 6, 12, 18].map((h) => {
          const a = (h / 24) * Math.PI * 2;
          const r = size / 2 - 10;
          return <text key={h} className="clock-label" x={Math.sin(a) * r} y={-Math.cos(a) * r} dy="0.32em" textAnchor="middle">{String(h).padStart(2, '0')}</text>;
        })}
        <text className="clock-label" y={-5} textAnchor="middle">Mon ⟶</text>
        <text className="clock-label" y={9} textAnchor="middle">Sun</text>
      </svg>
      <div className="ramp-legend">
        <span>{fmt.compact(min)}</span><div className="ramp" style={{ background: `linear-gradient(90deg, ${heat(0.1)}, ${heat(1)})` }} /><span>{fmt.compact(max)}</span>
        <div className="hint">Monday is the inner ring and Sunday the outer. Log scale; dark cells had none.</div>
      </div>
      <Tooltip tip={tip} />
    </div>
  );
}
