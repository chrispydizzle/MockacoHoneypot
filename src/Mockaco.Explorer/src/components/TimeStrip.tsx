import { useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { FAMILIES, FAMILY_COLORS, STACK_ORDER } from '../theme';
import { fmt, fmtDay, fmtMonth, fmtRange } from '../format';
import { useSize } from './common';
import { activeDaysOf, segmentScale } from '../timeScale';

const HEIGHT = 40;
const PRESETS = [7, 30, 90] as const;

/**
 * The capture's whole history under every view: active sources per day, stacked by path family.
 * Drag to pick a span, drag the span to move it. This is the app's one time filter.
 */
export function TimeStrip() {
  const { data, filters, setFilters, clear, maskExcept } = useStore();
  const [ref, { width }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [draft, setDraft] = useState<[number, number] | null>(null);
  const drag = useRef<{ kind: 'new' | 'move'; day: number; from: [number, number] | null; moved: boolean } | null>(null);
  const mask = maskExcept('days');

  const { perDay, max } = useMemo(() => {
    const { source, day } = data.activity;
    const perDay = new Map<number, number[]>();
    const seen = new Set<number>();
    const span = data.lastDay - data.firstDay + 1;
    for (let i = 0; i < day.length; i++) {
      const s = source[i];
      if (s < 0 || !mask[s]) continue;
      const key = s * span + (day[i] - data.firstDay);
      if (seen.has(key)) continue;
      seen.add(key);
      let row = perDay.get(day[i]);
      if (!row) perDay.set(day[i], (row = new Array(FAMILIES.length).fill(0)));
      row[data.sources[s].family]++;
    }
    return { perDay, max: Math.max(1, ...[...perDay.values()].map((r) => r.reduce((a, b) => a + b, 0))) };
  }, [data, mask]);

  const x = useMemo(() => segmentScale(activeDaysOf(data.activity.day), Math.max(1, width), 14), [data, width]);
  const dayWidth = x.segs.length ? (x.segs[0].x1 - x.segs[0].x0) / (x.segs[0].end - x.segs[0].start + 1) : 1;

  const bars = useMemo(() => {
    const paths = FAMILIES.map(() => '');
    const w = Math.max(0.8, dayWidth - (dayWidth > 4 ? 1 : 0));
    for (const [day, row] of perDay) {
      const left = x.scale(day) - w / 2;
      let y = HEIGHT;
      for (const f of STACK_ORDER) {
        if (!row[f]) continue;
        const h = (row[f] / max) * (HEIGHT - 3);
        paths[f] += `M${left.toFixed(1)} ${y.toFixed(1)}h${w.toFixed(1)}v${(-h).toFixed(1)}h${(-w).toFixed(1)}z`;
        y -= h;
      }
    }
    return paths;
  }, [perDay, max, x, dayWidth]);

  const shown = draft ?? filters.days;
  const toDay = (e: React.PointerEvent) => x.invert(e.clientX - ref.current!.getBoundingClientRect().left);
  const clamp = ([a, b]: [number, number]): [number, number] => {
    const shift = Math.max(data.firstDay - a, Math.min(0, data.lastDay - b));
    return [a + shift, b + shift];
  };
  const apply = (days: [number, number]) => setFilters((f) => ({ ...f, days }));

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const day = toDay(e);
    const inside = filters.days && day >= filters.days[0] && day <= filters.days[1];
    drag.current = { kind: inside ? 'move' : 'new', day, from: filters.days, moved: false };
  };
  const onMove = (e: React.PointerEvent) => {
    const day = toDay(e);
    setHover(day);
    const d = drag.current;
    if (!d || (!d.moved && day === d.day)) return;
    d.moved = true;
    const by = day - d.day;
    setDraft(d.kind === 'move' ? clamp([d.from![0] + by, d.from![1] + by]) : [Math.min(d.day, day), Math.max(d.day, day)]);
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved && draft) apply(draft);
    else if (d?.kind === 'new' && filters.days) clear('days');
    setDraft(null);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, PageDown: -7, PageUp: 7 }[e.key];
    if (e.key === 'Escape' && filters.days) clear('days');
    else if (by) apply(clamp(filters.days ? [filters.days[0] + by, filters.days[1] + by] : [data.lastDay - 6, data.lastDay]));
    else return;
    e.preventDefault();
  };

  const total = hover === null ? 0 : (perDay.get(hover) ?? []).reduce((a, b) => a + b, 0);
  return (
    <section className="time-strip" aria-label="Time filter">
      <div className="strip-side">
        <strong>{shown ? fmtRange(...shown) : 'All time'}</strong>
        <span>{hover !== null && !draft ? `${fmtDay(hover)}: ${fmt.int(total)} active` : 'Active sources per day'}</span>
      </div>
      <div
        ref={ref} className="strip-plot" role="slider" tabIndex={0}
        aria-label="Time filter. Arrow keys move it by a day, Page Up and Page Down by a week, Escape clears it."
        aria-valuemin={data.firstDay} aria-valuemax={data.lastDay} aria-valuenow={shown?.[0] ?? data.firstDay}
        aria-valuetext={shown ? fmtRange(...shown) : 'All time'}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; setDraft(null); }}
        onPointerLeave={() => setHover(null)} onKeyDown={onKeyDown}
      >
        {width > 0 && (
          <svg width={width} height={HEIGHT + 15} aria-hidden="true">
            {bars.map((d, f) => d && <path key={f} d={d} fill={FAMILY_COLORS[f]} />)}
            {x.segs.map((s, i) => <text key={s.start} x={s.x0} y={HEIGHT + 12}>{i === 0 || s.x1 - s.x0 > 52 ? fmtMonth(s.start) : ''}</text>)}
            <text x={width} y={HEIGHT + 12} textAnchor="end">{fmtMonth(data.lastDay)}</text>
            {shown && (() => {
              const a = x.scale(shown[0]) - dayWidth / 2;
              const b = x.scale(shown[1]) + dayWidth / 2;
              return (
                <>
                  <path className="strip-shade" d={`M0 0H${a}V${HEIGHT}H0zM${b} 0H${width}V${HEIGHT}H${b}z`} />
                  <rect className="strip-window" x={a} y={0.75} width={Math.max(3, b - a)} height={HEIGHT - 1.5} rx={3} />
                </>
              );
            })()}
            {hover !== null && !draft && <line className="strip-cursor" x1={x.scale(hover)} x2={x.scale(hover)} y2={HEIGHT} />}
          </svg>
        )}
      </div>
      <div className="segmented" role="group" aria-label="Time presets">
        {PRESETS.map((n) => {
          const days: [number, number] = [Math.max(data.firstDay, data.lastDay - n + 1), data.lastDay];
          return <button key={n} aria-pressed={filters.days?.[0] === days[0] && filters.days[1] === days[1]} title={`Last ${n} days of the capture`} onClick={() => apply(days)}>{n}d</button>;
        })}
        <button aria-pressed={!filters.days} onClick={() => clear('days')}>All</button>
      </div>
    </section>
  );
}
