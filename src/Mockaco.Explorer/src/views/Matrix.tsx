import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { NO_SERVICES } from '../data';
import { FAMILIES, heat } from '../theme';
import { fmt } from '../format';
import { FamilyDot, Segmented } from '../components/common';

const COLUMNS = 12;

/** Requested path families against the services seen on the same hosts. A click filters to that overlap. */
export function Matrix() {
  const { data, filters, setFilters, maskExcept } = useStore();
  const [mode, setMode] = useState<'count' | 'share'>('count');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const mask = maskExcept('asked', 'services');

  const { services, rows } = useMemo(() => {
    const services = new Map<string, number>();
    const rows = FAMILIES.map(() => ({ total: 0, cells: new Map<string, number>() }));
    data.sources.forEach((s, i) => {
      if (!mask[i]) return;
      const names = s.services.length ? [...new Set(s.services)] : [NO_SERVICES];
      for (const n of names) services.set(n, (services.get(n) ?? 0) + 1);
      for (const f of s.families) {
        rows[f].total++;
        for (const n of names) rows[f].cells.set(n, (rows[f].cells.get(n) ?? 0) + 1);
      }
    });
    return { services: [...services].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n), rows };
  }, [data, mask]);

  const q = query.trim().toLowerCase();
  const found = services.filter((s) => s.toLowerCase().includes(q));
  const pages = Math.max(1, Math.ceil(found.length / COLUMNS));
  const at = Math.min(page, pages - 1);
  const columns = found.slice(at * COLUMNS, (at + 1) * COLUMNS);
  const value = (f: number, s: string) => (rows[f].cells.get(s) ?? 0) / (mode === 'share' ? rows[f].total || 1 : 1);
  const max = Math.max(...rows.flatMap((_, f) => columns.map((s) => value(f, s))), mode === 'share' ? 0.01 : 1);

  return (
    <div className="matrix">
      <div className="view-controls lead">
        <Segmented label="Cell value" value={mode} onChange={setMode} options={[['count', 'Sources'], ['share', 'Share of row']]} />
        <input type="search" aria-label="Find a service" placeholder="Find a service" value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} />
        <button className="button" disabled={at === 0} onClick={() => setPage(at - 1)}>Previous services</button>
        <button className="button" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>More services</button>
        <span className="hint">{fmt.int(found.length)} services</span>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th scope="col">Asked for</th><th scope="col" className="num">Sources</th>{columns.map((s) => <th key={s} scope="col" title={s}><bdi>{s === NO_SERVICES ? 'none seen' : s}</bdi></th>)}</tr></thead>
          <tbody>
            {rows.map((row, f) => row.total > 0 && (
              <tr key={f}>
                <th scope="row"><FamilyDot family={f} />{FAMILIES[f]}</th><td className="num">{fmt.int(row.total)}</td>
                {columns.map((s) => {
                  const n = row.cells.get(s) ?? 0;
                  const t = Math.sqrt(value(f, s) / max);
                  const on = filters.asked.includes(f) && filters.services.includes(s);
                  return (
                    <td key={s} className="cell">
                      <button
                        disabled={!n} aria-pressed={on} style={{ background: n ? heat(t) : undefined, color: heatInk(t) }}
                        title={`${fmt.int(n)} sources asked for ${FAMILIES[f]} and ${s === NO_SERVICES ? 'had no open port seen' : `expose ${s}`}`}
                        onClick={() => setFilters((x) => ({ ...x, asked: on ? [] : [f], services: on ? [] : [s] }))}
                      >{n ? (mode === 'share' ? fmt.pct(value(f, s)) : fmt.compact(n)) : ''}</button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">A source counts once in each cell but can appear in several. Services come from every stored scan, whatever dates you pick.</p>
    </div>
  );
}

const heatInk = (t: number) => (t > 0.38 ? '#1c1408' : '#f5eee2');
