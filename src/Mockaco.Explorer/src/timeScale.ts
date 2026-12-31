import * as d3 from 'd3';

export const GAP_DAYS = 21; // idle stretches longer than this are collapsed
export const GAP_PX = 22;

export interface Segment { start: number; end: number; x0: number; x1: number }

/** A piecewise time scale that skips long idle stretches so active periods get the room. */
export function segmentScale(activeDays: number[], width: number, gapPx = GAP_PX) {
  const segs: Segment[] = [];
  for (const d of activeDays) {
    const last = segs[segs.length - 1];
    if (last && d - last.end <= GAP_DAYS) last.end = d;
    else segs.push({ start: d, end: d, x0: 0, x1: 0 });
  }
  const total = d3.sum(segs, (s) => s.end - s.start + 1);
  const usable = Math.max(10, width - gapPx * Math.max(0, segs.length - 1));
  let x = 0;
  for (const s of segs) {
    s.x0 = x;
    s.x1 = x + ((s.end - s.start + 1) / total) * usable;
    x = s.x1 + gapPx;
  }
  const scale = (day: number) => {
    for (const s of segs) {
      if (day <= s.end) {
        if (day < s.start) return s.x0;
        return s.x0 + ((day - s.start + 0.5) / (s.end - s.start + 1)) * (s.x1 - s.x0);
      }
    }
    return segs.length ? segs[segs.length - 1].x1 : 0;
  };
  const invert = (px: number) => {
    for (const s of segs) {
      if (px <= s.x1 + gapPx / 2) {
        const t = Math.max(0, Math.min(1, (px - s.x0) / (s.x1 - s.x0 || 1)));
        return Math.round(s.start + t * (s.end - s.start));
      }
    }
    return segs.length ? segs[segs.length - 1].end : 0;
  };
  return { segs, scale, invert };
}

/** Every day with at least one captured request, ascending. */
export function activeDaysOf(days: Int32Array): number[] {
  const all = new Set<number>();
  for (let i = 0; i < days.length; i++) all.add(days[i]);
  return [...all].sort((a, b) => a - b);
}
