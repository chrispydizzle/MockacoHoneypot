import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { SEVERITIES, severityOf } from '../evidence';
import { FAMILIES, FAMILY_COLORS } from '../theme';

/** Tracks an element's content box size. */
export function useSize<T extends HTMLElement>(): [RefObject<T | null>, { width: number; height: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize((s) => (Math.abs(s.width - width) < 1 && Math.abs(s.height - height) < 1 ? s : { width, height }));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}

/** Sizes a canvas for the device pixel ratio and returns a context scaled to CSS pixels. */
export function prepareCanvas(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D | null {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

export interface TipState {
  x: number;
  y: number;
  content: ReactNode;
}

/** A tooltip that stays inside its positioned parent. */
export function Tooltip({ tip }: { tip: TipState | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    if (!tip || !ref.current) return;
    const el = ref.current;
    const parent = el.offsetParent as HTMLElement | null;
    const pw = parent?.clientWidth ?? window.innerWidth;
    const ph = parent?.clientHeight ?? window.innerHeight;
    let left = tip.x + 14;
    let top = tip.y + 14;
    if (left + el.offsetWidth > pw - 8) left = tip.x - el.offsetWidth - 14;
    if (top + el.offsetHeight > ph - 8) top = tip.y - el.offsetHeight - 14;
    setPos({ left: Math.max(8, left), top: Math.max(8, top) });
  }, [tip]);
  if (!tip) return null;
  return (
    <div ref={ref} className="tooltip" style={pos} role="tooltip">
      {tip.content}
    </div>
  );
}

export function FamilyDot({ family, size = 8 }: { family: number; size?: number }) {
  return (
    <span
      className="family-dot"
      style={{ background: FAMILY_COLORS[family], width: size, height: size }}
      aria-hidden="true"
    />
  );
}

export function FamilyName({ family }: { family: number }) {
  return (
    <span className="family-name">
      <FamilyDot family={family} />
      {FAMILIES[family]}
    </span>
  );
}

/** Animates a number toward its target value. */
export function useTween(value: number, ms = 450): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = performance.now();
    const origin = from.current;
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = origin + (value - origin) * eased;
      from.current = next;
      setShown(next);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, ms]);
  return shown;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function ViewHead({ title, children, controls }: { title: string; children?: ReactNode; controls?: ReactNode }) {
  return (
    <header className="view-head">
      <div>
        <h2>{title}</h2>
        {children && <p>{children}</p>}
      </div>
      {controls && <div className="view-controls">{controls}</div>}
    </header>
  );
}

export function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly (readonly [T, ReactNode])[]; onChange: (value: T) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} aria-pressed={value === id} onClick={() => onChange(id)}>{text}</button>
      ))}
    </div>
  );
}

export interface RankItem { key: string; label: ReactNode; value: number; color?: string; on?: boolean; title?: string }

/** A ranked list where each row is a bar and a button. */
export function RankBars({ items, onPick, format }: { items: RankItem[]; onPick?: (key: string) => void; format: (n: number) => string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ol className="rank-bars">
      {items.map((item) => {
        const row = (
          <>
            <span className="rank-label">{item.label}</span>
            <span className="rank-value">{format(item.value)}</span>
            <span className="rank-track"><i style={{ width: `${(item.value / max) * 100}%`, background: item.color }} /></span>
          </>
        );
        return (
          <li key={item.key}>
            {onPick
              ? <button aria-pressed={item.on ?? false} title={item.title} onClick={() => onPick(item.key)}>{row}</button>
              : <div title={item.title}>{row}</div>}
          </li>
        );
      })}
    </ol>
  );
}

export function Method({ name }: { name: string }) {
  const kind = name === 'GET' || name === 'HEAD' ? 'read' : name === 'POST' || name === 'PUT' ? 'write' : 'odd';
  return <bdi className={`method ${kind}`} title={name}>{name || '(none)'}</bdi>;
}

export function Pager({ page, pages, total, noun, onPage, busy = false }: {
  page: number; pages: number; total: string; noun: string; onPage: (page: number) => void; busy?: boolean;
}) {
  return (
    <div className="pager">
      <span role="status">{total} {noun}</span>
      <div>
        <button className="button" disabled={page <= 0 || busy} onClick={() => onPage(page - 1)}>Previous</button>
        <span>Page {page + 1} of {pages}</span>
        <button className="button" disabled={page >= pages - 1 || busy} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}

export function LoadError({ message, retry, stale = false }: { message: string; retry: () => void; stale?: boolean }) {
  return (
    <div className="notice bad" role="alert">
      <span>{message}{stale && ' The last good data is still shown.'}</span>
      <button className="button" onClick={retry}>Try again</button>
    </div>
  );
}

export function Loading({ children }: { children: ReactNode }) {
  return <p className="loading" role="status"><span className="spinner" />{children}</p>;
}

export function SeverityBadge({ score }: { score: number | null }) {
  const severity = severityOf(score);
  return <span className={`badge severity ${severity}`}><i aria-hidden="true" />{score === null ? 'No score' : `${SEVERITIES[severity]} ${score.toFixed(1)}`}</span>;
}
