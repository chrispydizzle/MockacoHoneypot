import { useEffect, useMemo, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import { useResource, useStore } from '../store';
import { api, type IntelligenceHost } from '../api';
import { requestsIn, type Source } from '../data';
import { FAMILIES } from '../theme';
import { flag, fmt, fmtStamp } from '../format';
import { FamilyDot, LoadError, Loading, Pager, Segmented, ViewHead } from '../components/common';
import { Cleanup } from '../components/Cleanup';

const PAGE = 50;
type SortKey = 'requests' | 'paths' | 'services' | 'cves' | 'last';

/** Every source as a table: the filtered capture, or a server search of the whole inventory. */
export function Hosts() {
  const { inventory, setInventory } = useStore();
  const [cleaning, setCleaning] = useState(false);
  return (
    <div className="view scroll">
      <ViewHead
        title="Hosts"
        controls={<>
          <Segmented label="Which hosts" value={inventory === null ? 'capture' : 'all'} onChange={(v) => setInventory(v === 'capture' ? null : '')}
            options={[['capture', 'Filtered sources'], ['all', 'Full inventory']]} />
          <button className="button" onClick={() => setCleaning(true)}>Clean up hosts</button>
        </>}
      >
        {inventory === null
          ? 'Sources that match your filters. Open one for its dossier.'
          : 'Every stored host, with or without captured requests. Search by hostname or CVE, or find hosts by lookup state.'}
      </ViewHead>
      {inventory === null ? <CaptureTable /> : <InventoryTable query={inventory} />}
      {cleaning && <Cleanup close={() => setCleaning(false)} />}
    </div>
  );
}

function CaptureTable() {
  const { data, mask, filters, openSource, geoState } = useStore();
  const [sort, setSort] = useState<SortKey>('requests');
  const [page, setPage] = useState(0);
  const requests = requestsIn(data, filters.days);
  const rows = useMemo(() => {
    const value: Record<SortKey, (s: Source) => number> = {
      requests: (s) => requests[s.index], paths: (s) => s.pathCount, services: (s) => s.services.length, cves: (s) => s.geo?.cves ?? -1, last: (s) => s.last,
    };
    return data.sources.filter((s) => mask[s.index]).sort((a, b) => value[sort](b) - value[sort](a) || a.id - b.id);
  }, [data, mask, requests, sort]);
  useEffect(() => setPage(0), [rows]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const heading = (key: SortKey, label: string) => (
    <th scope="col" className="num" aria-sort={sort === key ? 'descending' : undefined}><button onClick={() => setSort(key)}>{label}{sort === key && <ArrowDown size={13} />}</button></th>
  );
  return (
    <section className="panel flush" aria-label="Matching sources">
      <div className="table-wrap">
        <table className="data-table">
          <thead><tr>
            <th scope="col">Source</th><th scope="col">Network</th><th scope="col">Mostly asks for</th>
            {heading('requests', filters.days ? 'Requests in span' : 'Requests')}{heading('paths', 'Paths')}{heading('services', 'Services')}{heading('cves', 'CVEs')}{heading('last', 'Last seen')}
          </tr></thead>
          <tbody>
            {rows.slice(page * PAGE, (page + 1) * PAGE).map((s) => (
              <tr key={s.id} onClick={() => openSource(s.id)}>
                <th scope="row"><button className="link mono">{s.ip}</button></th>
                <td><Network org={s.geo?.org} place={[s.geo?.city, s.geo?.country]} cc={s.geo?.cc} asn={s.geo?.asn} pending={geoState === 'loading'} /></td>
                <td><span className="family-name"><FamilyDot family={s.family} />{FAMILIES[s.family]}</span></td>
                <td className="num">{fmt.int(requests[s.index])}</td><td className="num">{fmt.int(s.pathCount)}</td><td className="num">{fmt.int(s.services.length)}</td>
                <td className="num">{s.geo ? fmt.int(s.geo.cves) : <span className="dim">–</span>}</td><td className="num">{fmtStamp(s.last).slice(0, 16)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="quiet">No source matches these filters. Remove one above, or search the full inventory.</p>}
      </div>
      <Pager page={page} pages={pages} total={fmt.int(rows.length)} noun="sources" onPage={setPage} />
    </section>
  );
}

function Network({ org, place, cc, asn, pending = false }: { org?: string | null; place: (string | null | undefined)[]; cc?: string | null; asn?: string | null; pending?: boolean }) {
  const where = place.filter(Boolean).join(', ');
  if (!org && !where) return <span className="dim">{pending ? 'Loading' : 'No Shodan profile'}</span>;
  return <><div className="truncate" title={org ?? undefined}>{org ?? 'Owner not reported'}</div><small>{flag(cc)} {[where, asn].filter(Boolean).join(', ')}</small></>;
}

function lookup(h: IntelligenceHost): [string, string] {
  if (h.statusCode === 200) return ['Profile stored', 'good'];
  if (h.statusCode === 404) return ['No data', ''];
  const states: Record<number, [string, string]> = { 0: ['Queued', ''], 1: ['Done', ''], 2: ['Running', ''], 3: ['Failed', 'bad'] };
  return h.shodanState === null ? ['Not looked up', ''] : states[h.shodanState] ?? [`State ${h.shodanState}`, ''];
}

function InventoryTable({ query }: { query: string }) {
  const { openSource, setInventory } = useStore();
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState('last-seen');
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [query, status, sort]);
  const { data, error, loading, reload } = useResource(JSON.stringify([query, status, sort, page]), (_, signal) => api.inventory({ query, status, sort, page }, signal), { delay: 250 });
  return (
    <>
      {error && <LoadError message={error} retry={reload} stale={!!data} />}
      <section className="panel flush" aria-label="Full inventory">
        <header>
          <div className="view-controls lead">
            <input type="search" className="grow" aria-label="Search the inventory" placeholder="IP, hostname, CVE, network, ASN or place" value={query} onChange={(e) => setInventory(e.target.value)} />
            <select aria-label="Evidence" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">Any evidence</option><option value="available">Shodan profile stored</option><option value="cves">Reported CVEs</option>
              <option value="services">Open ports seen</option><option value="no-data">Shodan has no data</option><option value="unqueried">No stored lookup</option>
              <option value="pending">Lookup queued or running</option><option value="failed">Lookup failed</option>
            </select>
            <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="last-seen">Latest request</option><option value="requests">Most requests</option><option value="ports">Most ports</option><option value="cves">Most CVEs</option>
            </select>
          </div>
        </header>
        {!data && loading && <Loading>Searching the inventory</Loading>}
        {data && (
          <div className={`table-wrap ${loading ? 'stale' : ''}`} aria-busy={loading}>
            <table className="data-table">
              <thead><tr><th scope="col">Host</th><th scope="col">Network</th><th scope="col">Shodan lookup</th><th scope="col" className="num">Requests</th><th scope="col" className="num">Ports</th><th scope="col" className="num">CVEs</th><th scope="col" className="num">Last seen</th></tr></thead>
              <tbody>
                {data.hosts.map((h) => {
                  const [text, tone] = lookup(h);
                  return (
                    <tr key={h.hostId} onClick={() => openSource(h.hostId)}>
                      <th scope="row"><button className="link mono">{h.ipAddress}</button></th>
                      <td><Network org={h.organization} place={[h.city, h.country]} asn={h.asn} /></td><td><span className={`badge ${tone}`}>{text}</span></td>
                      <td className="num">{fmt.int(h.requests)}</td><td className="num">{fmt.int(h.portCount)}</td><td className="num">{fmt.int(h.cveCount)}</td>
                      <td className="num">{h.lastSeen ? fmtStamp(h.lastSeen).slice(0, 16) : <span className="dim">No requests</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!data.hosts.length && <p className="quiet">No stored host matches. Try a shorter search or any evidence.</p>}
          </div>
        )}
        {data && <Pager page={data.page} pages={Math.max(1, Math.ceil(data.total / data.pageSize))} total={fmt.int(data.total)} noun="hosts" busy={loading} onPage={setPage} />}
      </section>
    </>
  );
}
