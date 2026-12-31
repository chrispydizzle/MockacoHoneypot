import { Fragment, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useStore } from '../store';
import { requestsIn } from '../data';
import { api, type PathAggregate } from '../api';
import { FAMILY_COLORS } from '../theme';
import { fmt, fmtDay, fmtSpan, flag } from '../format';
import { FamilyName, Empty, Loading, Method, Segmented, ViewHead } from '../components/common';
import { activeDaysOf, segmentScale } from '../timeScale';

type Sort = 'sources' | 'requests' | 'recent' | 'span';
const STRIP_W = 180;

interface Row {
  fingerprint: string;
  label: string;
  family: number;
  members: number[];
  requests: number;
  first: number;
  last: number;
  firstDay: number;
  lastDay: number;
  countries: [string, string | null, number][];
  cveHosts: number;
  orgs: number;
}

/**
 * Playbooks: sources grouped by the exact set of normalized requests they sent. Many hosts sharing
 * one playbook usually means one tool or one operator; a long span means a persistent campaign.
 */
export function Campaigns() {
  const { data, mask, filters, setFilters, openSource } = useStore();
  const [sort, setSort] = useState<Sort>('sources');
  const [minSources, setMinSources] = useState(2);
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(60);

  const strip = useMemo(() => segmentScale(activeDaysOf(data.activity.day), STRIP_W, 3), [data]);

  const totals = requestsIn(data, filters.days);
  const rows = useMemo(() => {
    const groups = new Map<string, number[]>();
    data.sources.forEach((s, i) => {
      if (!mask[i]) return;
      const g = groups.get(s.fingerprint);
      if (g) g.push(i);
      else groups.set(s.fingerprint, [i]);
    });
    const out: Row[] = [];
    for (const [fp, members] of groups) {
      if (members.length < minSources) continue;
      const c = data.campaigns.get(fp)!;
      const countries = new Map<string, [string | null, number]>();
      const orgs = new Set<string>();
      let requests = 0, first = Infinity, last = -Infinity, cveHosts = 0;
      for (const i of members) {
        const s = data.sources[i];
        requests += totals[i];
        first = Math.min(first, s.first);
        last = Math.max(last, s.last);
        if (s.geo?.country) {
          const e = countries.get(s.geo.country);
          countries.set(s.geo.country, [s.geo.cc, (e?.[1] ?? 0) + 1]);
        }
        if (s.geo?.org) orgs.add(s.geo.org);
        if (s.geo && s.geo.cves > 0) cveHosts++;
      }
      out.push({
        fingerprint: fp, label: c.label, family: c.family, members, requests, first, last,
        firstDay: Math.floor(first / 86_400_000), lastDay: Math.floor(last / 86_400_000),
        countries: [...countries.entries()].sort((a, b) => b[1][1] - a[1][1]).slice(0, 4).map(([n, [cc, k]]) => [n, cc, k]),
        cveHosts, orgs: orgs.size,
      });
    }
    const key: Record<Sort, (r: Row) => number> = {
      sources: (r) => r.members.length,
      requests: (r) => r.requests,
      recent: (r) => r.last,
      span: (r) => r.last - r.first,
    };
    return out.sort((a, b) => key[sort](b) - key[sort](a));
  }, [data, mask, totals, minSources, sort]);

  useEffect(() => setLimit(60), [rows]);

  return (
    <div className="view scroll campaigns">
      <ViewHead title="Playbooks" controls={<>
        <label className="check"><span>Shared by at least</span>
          <select value={minSources} onChange={(e) => setMinSources(Number(e.target.value))}>
            {[1, 2, 5, 10, 50].map((n) => <option key={n} value={n}>{n} {n === 1 ? 'source' : 'sources'}</option>)}
          </select>
        </label>
        <Segmented label="Sort playbooks" value={sort} onChange={setSort} options={[['sources', 'Most sources'], ['requests', 'Most requests'], ['recent', 'Most recent'], ['span', 'Longest running']]} />
      </>}>
        Sources that sent exactly the same set of requests, often one tool or one operator. {fmt.int(rows.length)} match your filters.
      </ViewHead>

      {rows.length === 0 ? <Empty>No shared playbooks match. Try lowering the minimum or clearing filters.</Empty> : (
        <section className="panel flush"><div className="table-wrap">
          <table className="data-table campaign-table">
            <thead>
              <tr>
                <th scope="col">Playbook</th>
                <th scope="col">Family</th>
                <th scope="col" className="num">Sources</th>
                <th scope="col" className="num">Requests</th>
                <th scope="col">When each source first appeared</th>
                <th scope="col">Origin</th>
                <th scope="col"><span className="sr-only">Filter</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, limit).map((r) => {
                const isOpen = open === r.fingerprint;
                const pinned = filters.fingerprint === r.fingerprint;
                return (
                  <Fragment key={r.fingerprint}>
                    <tr className={`${isOpen ? 'open' : ''} ${pinned ? 'pinned' : ''}`} onClick={() => setOpen(isOpen ? null : r.fingerprint)}>
                      <td>
                        <button className="row-toggle" aria-expanded={isOpen} title={r.label}>{isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}<bdi className="mono truncate">{r.label}</bdi></button>
                      </td>
                      <td><FamilyName family={r.family} /></td>
                      <td className="num">{fmt.int(r.members.length)}</td>
                      <td className="num">{fmt.compact(r.requests)}</td>
                      <td>
                        <svg width={STRIP_W} height={22} className="strip" aria-label={`${fmtDay(r.firstDay)} to ${fmtDay(r.lastDay)}`}>
                          {strip.segs.map((s) => <rect key={s.start} x={s.x0} width={Math.max(1, s.x1 - s.x0)} y={10} height={2} className="strip-track" />)}
                          <rect x={strip.scale(r.firstDay) - 1} width={Math.max(2, strip.scale(r.lastDay) - strip.scale(r.firstDay) + 2)} y={9} height={4} rx={2} fill={FAMILY_COLORS[r.family]} opacity={0.45} />
                          {r.members.slice(0, 400).map((i) => (
                            <rect key={i} x={strip.scale(data.sources[i].firstDay) - 0.5} y={4} width={1.5} height={14} fill={FAMILY_COLORS[r.family]} opacity={0.7} />
                          ))}
                        </svg>
                        <small>{fmtSpan(r.first, r.last)}, last {fmtDay(r.lastDay)}</small>
                      </td>
                      <td className="origins">
                        {r.countries.map(([name, cc, k]) => <span key={name} title={`${name}: ${k}`}>{flag(cc) || name.slice(0, 2)}</span>)}
                        {r.orgs > 0 && <span className="hint">{r.orgs} org{r.orgs === 1 ? '' : 's'}</span>}
                      </td>
                      <td>
                        <button
                          className="button"
                          aria-pressed={pinned}
                          onClick={(e) => {
                            e.stopPropagation();
                            setFilters((f) => ({ ...f, fingerprint: pinned ? null : r.fingerprint }));
                          }}
                          title="Filter every view to this playbook"
                        >
                          {pinned ? 'Filtered' : 'Filter'}
                        </button>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="expansion">
                        <td colSpan={7}><PlaybookDetail row={r} onSource={openSource} /></td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          </div>{rows.length > limit && (
            <button className="button more" onClick={() => setLimit((n) => n + 100)}>Show {Math.min(100, rows.length - limit)} more of {fmt.int(rows.length - limit)}</button>
          )}
        </section>
      )}
    </div>
  );
}

function PlaybookDetail({ row, onSource }: { row: Row; onSource: (id: number) => void }) {
  const { data } = useStore();
  const [paths, setPaths] = useState<PathAggregate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lead = data.sources[[...row.members].sort((a, b) => data.sources[b].requests - data.sources[a].requests)[0]];

  // Every member sent the same normalized set; the loudest member's paths show it.
  useEffect(() => {
    const controller = new AbortController();
    api.source(lead.id, controller.signal).then((d) => setPaths(d.paths), (e) => !controller.signal.aborted && setError(e.message));
    return () => controller.abort();
  }, [lead.id]);

  const members = [...row.members].sort((a, b) => data.sources[b].requests - data.sources[a].requests);
  return (
    <div className="playbook-detail">
      <div>
        <h4>Requests, as sent by {lead.ip}</h4>
        {error && <p className="notice bad">{error}</p>}
        {!paths && !error && <Loading>Reading the requests</Loading>}
        {paths && (
          <ul className="path-list">
            {paths.slice(0, 40).map((p, i) => (
              <li key={i}><Method name={p.method} /><bdi className="mono">{p.target}</bdi><span className="amount">{fmt.int(p.count)}</span></li>
            ))}
            {paths.length > 40 && <li className="muted">…and {paths.length - 40} more</li>}
          </ul>
        )}
      </div>
      <div>
        <h4>{fmt.int(members.length)} sources</h4>
        <div className="member-grid">
          {members.slice(0, 60).map((i) => {
            const s = data.sources[i];
            return (
              <button key={i} className="member" onClick={() => onSource(s.id)} title={s.geo?.org ?? ''}>
                <span className="mono">{flag(s.geo?.cc)} {s.ip}</span>
                <span className="hint">{fmt.int(s.requests)}</span>
              </button>
            );
          })}
          {members.length > 60 && <span className="hint">+{fmt.int(members.length - 60)} more. Filter by this playbook to list them in Hosts.</span>}
        </div>
        {row.cveHosts > 0 && <p className="hint">{row.cveHosts} of these hosts have CVEs reported by Shodan.</p>}
      </div>
    </div>
  );
}
