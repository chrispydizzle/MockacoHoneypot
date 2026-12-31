import { useMemo, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { useResource, useStore } from '../store';
import { api } from '../api';
import { countryOf, periodTotals, requestsIn, toggle, topN, UNKNOWN_COUNTRY, type View } from '../data';
import { FAMILIES, FAMILY_COLORS } from '../theme';
import { flag, fmt, fmtDay, fmtRange } from '../format';
import { FamilyDot, LoadError, Loading, RankBars, useTween } from '../components/common';

/** What the capture holds, what changed lately, and a way into every other view. */
export function Overview() {
  const { data, mask, filters, maskExcept, setFilters, setView, openSource, geoState } = useStore();
  const requests = requestsIn(data, filters.days);

  const totals = useMemo(() => {
    const families = new Map<number, number>();
    const countries = new Map<string, number>();
    const codes = new Map<string, string | null>();
    const orgs = new Map<string, number>();
    const services = new Map<string, number>();
    const playbooks = new Set<string>();
    const loud: [number, number][] = [];
    const add = <K,>(map: Map<K, number>, key: K) => map.set(key, (map.get(key) ?? 0) + 1);
    let sources = 0, sum = 0, cves = 0;
    data.sources.forEach((s, i) => {
      if (!mask[i]) return;
      sources++;
      sum += requests[i];
      loud.push([i, requests[i]]);
      add(families, s.family);
      playbooks.add(s.fingerprint);
      for (const v of s.services) add(services, v);
      if (!s.geo) return;
      if (s.geo.cves > 0) cves++;
      if (s.geo.org) add(orgs, s.geo.org);
      if (countryOf(s) === UNKNOWN_COUNTRY) return;
      add(countries, countryOf(s));
      codes.set(countryOf(s), s.geo.cc);
    });
    return {
      sources, requests: sum, cves, playbooks: playbooks.size, countryCount: countries.size, codes,
      families: topN(families, 9), countries: topN(countries, 8), orgs: topN(orgs, 8), services: topN(services, 8),
      loud: loud.sort((a, b) => b[1] - a[1]).slice(0, 8),
    };
  }, [data, mask, requests]);

  // Compare the chosen span, or the last week of the capture, with the span of equal length before it.
  const contextMask = maskExcept('days');
  const change = useMemo(() => {
    const now = filters.days ?? [Math.max(data.firstDay, data.lastDay - 6), data.lastDay] as [number, number];
    const length = now[1] - now[0] + 1;
    const before: [number, number] = [now[0] - length, now[0] - 1];
    return {
      now, before, length, comparable: before[0] >= data.firstDay,
      a: periodTotals(data, contextMask, now), b: periodTotals(data, contextMask, before),
    };
  }, [data, contextMask, filters.days]);

  const fresh = change.a.newPlaybooks.map((fp) => {
    const members = data.campaigns.get(fp)!.members.filter((i) => contextMask[i] && data.sources[i].firstDay <= change.now[1]);
    return { fp, campaign: data.campaigns.get(fp)!, sources: members.length };
  }).sort((a, b) => b.sources - a.sources).slice(0, 6);
  const span = change.length === 1 ? '1 day' : `${change.length} days`;
  const waiting = geoState === 'loading';

  return (
    <div className="view scroll overview">
      <dl className="figures">
        <Figure label="Sources" value={totals.sources} go={() => setView('hosts')} />
        <Figure label="Requests" value={totals.requests} go={() => setView('routes')} />
        <Figure label="Playbooks" value={totals.playbooks} go={() => setView('campaigns')} />
        <Figure label="Countries" value={totals.countryCount} waiting={waiting} go={() => setView('globe')} />
        <Figure label="Hosts with reported CVEs" value={totals.cves} waiting={waiting} go={() => setView('exposure')} />
      </dl>

      {data.unattributed > 0 && (
        <p className="gap-note">
          The capture holds {fmt.int(data.unattributed)} more requests whose host record is missing. They can’t be tied to a source, so only Routes and Payloads show them.
        </p>
      )}

      <div className="overview-grid">
        <Panel title="What changed" note={fmtRange(...change.now)} className="span-5">
          <table className="change-table">
            <thead><tr><th scope="col"><span className="sr-only">Measure</span></th><th scope="col">{filters.days ? `Chosen ${span}` : `Last ${span}`}</th><th scope="col">{span[0].toUpperCase() + span.slice(1)} before</th><th scope="col">Change</th></tr></thead>
            <tbody>
              <Change label="Active sources" now={change.a.sources} before={change.b.sources} ok={change.comparable} />
              <Change label="Requests" now={change.a.requests} before={change.b.requests} ok={change.comparable} />
              <Change label="First-time sources" now={change.a.newSources} before={change.b.newSources} ok={change.comparable} />
              <Change label="First-time playbooks" now={change.a.newPlaybooks.length} before={change.b.newPlaybooks.length} ok={change.comparable} />
            </tbody>
          </table>
          {!change.comparable && <p className="panel-foot">The capture doesn’t reach back far enough to compare.</p>}
        </Panel>

        <Panel title="New playbooks" note={fmtRange(...change.now)} more={['campaigns', 'All playbooks']} className="span-7">
          {fresh.length === 0 ? <p className="quiet">Every request set in this span had been seen before.</p> : (
            <ul className="row-list">
              {fresh.map(({ fp, campaign, sources }) => (
                <li key={fp}>
                  <button onClick={() => { setFilters((f) => ({ ...f, fingerprint: fp })); setView('campaigns'); }}>
                    <FamilyDot family={campaign.family} />
                    <bdi className="mono truncate">{campaign.label}</bdi>
                    <span>{fmtDay(Math.floor(campaign.first / 86_400_000))}</span>
                    <span className="amount">{fmt.int(sources)} {sources === 1 ? 'source' : 'sources'}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="What sources mostly ask for" more={['routes', 'Routes']} className="span-4">
          <RankBars format={fmt.int} onPick={(k) => setFilters((f) => ({ ...f, families: toggle(f.families, Number(k)) }))}
            items={totals.families.map(([f, n]) => ({ key: String(f), label: <><FamilyDot family={f} />{FAMILIES[f]}</>, value: n, color: FAMILY_COLORS[f], on: filters.families.includes(f) }))} />
        </Panel>
        <Panel title="Where they come from" more={['globe', 'Globe']} className="span-4">
          {waiting ? <Loading>Reading Shodan locations</Loading> : geoState === 'error' ? <p className="quiet">Shodan locations didn’t load. Refresh to try again.</p> : (
            <RankBars format={fmt.int} onPick={(c) => setFilters((f) => ({ ...f, countries: toggle(f.countries, c) }))}
              items={totals.countries.map(([c, n]) => ({ key: c, label: <>{flag(totals.codes.get(c))} {c}</>, value: n, on: filters.countries.includes(c) }))} />
          )}
        </Panel>
        <Panel title="Whose networks" more={['hosts', 'Hosts']} className="span-4">
          {waiting ? <Loading>Reading Shodan owners</Loading> : (
            <RankBars format={fmt.int} onPick={(o) => setFilters((f) => ({ ...f, query: f.query === o.toLowerCase() ? '' : o.toLowerCase() }))}
              items={totals.orgs.map(([o, n]) => ({ key: o, label: o, title: o, value: n, on: filters.query === o.toLowerCase() }))} />
          )}
        </Panel>

        <Panel title="Loudest sources" more={['hosts', 'Hosts']} className="span-5">
          <ul className="row-list">
            {totals.loud.map(([i, n]) => {
              const s = data.sources[i];
              return (
                <li key={s.id}>
                  <button onClick={() => openSource(s.id)}>
                    <FamilyDot family={s.family} /><span className="mono">{s.ip}</span>
                    <span className="truncate">{s.geo?.org ?? FAMILIES[s.family]}</span><span className="amount">{fmt.int(n)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Panel>
        <Panel title="What they expose themselves" more={['flows', 'Flows']} className="span-4">
          <RankBars format={fmt.int} onPick={(v) => setFilters((f) => ({ ...f, services: toggle(f.services, v) }))}
            items={totals.services.map(([v, n]) => ({ key: v, label: <code>{v}</code>, value: n, on: filters.services.includes(v) }))} />
        </Panel>
        <Coverage />
      </div>
    </div>
  );
}

function Figure({ label, value, go, waiting = false }: { label: string; value: number; go: () => void; waiting?: boolean }) {
  const shown = useTween(value);
  return (
    <div>
      <dt>{label}</dt>
      <dd><button onClick={go}>{waiting ? <span className="spinner" aria-label="Loading" /> : fmt.int(Math.round(shown))}</button></dd>
    </div>
  );
}

function Panel({ title, note, more, className = '', children }: { title: string; note?: string; more?: [View, string]; className?: string; children: ReactNode }) {
  const { setView } = useStore();
  return (
    <section className={`panel ${className}`}>
      <header>
        <h3>{title}</h3>{note && <span className="panel-note">{note}</span>}
        {more && <button className="more-link" onClick={() => setView(more[0])}>{more[1]}<ArrowRight size={14} aria-hidden="true" /></button>}
      </header>
      {children}
    </section>
  );
}

/** Percentages mean little on tiny counts, so below ten the change is a plain number. */
function Change({ label, now, before, ok }: { label: string; now: number; before: number; ok: boolean }) {
  const text = !ok ? 'No earlier data' : now === before ? 'No change' : `${now > before ? '+' : '−'}${before < 10 ? fmt.int(Math.abs(now - before)) : fmt.pct(Math.abs(now - before) / before)}`;
  return (
    <tr>
      <th scope="row">{label}</th><td>{fmt.int(now)}</td><td>{ok ? fmt.int(before) : '–'}</td><td>{text}</td>
    </tr>
  );
}

/** Scan jobs cover every stored host, so this panel ignores the filters and says so. */
function Coverage() {
  const { data, error, loading, reload } = useResource('timeline', api.timeline, { keep: true });
  return (
    <Panel title="Recon coverage" note="All hosts" className="span-3">
      {error && <LoadError message={error} retry={reload} stale={!!data} />}
      {!data && loading && <Loading>Counting scan jobs</Loading>}
      {data?.providers.map((p) => {
        const total = p.completed + p.pending + p.running + p.failed;
        const rest = [[p.pending, 'queued'], [p.running, 'running'], [p.failed, 'failed']].filter(([n]) => n).map(([n, t]) => `${fmt.int(n as number)} ${t}`);
        return (
          <div key={p.provider} className="coverage">
            <div><strong>{p.provider}</strong><span>{fmt.int(p.completed)} of {fmt.int(total)} done</span></div>
            <span className="rank-track"><i style={{ width: `${total ? (p.completed / total) * 100 : 0}%` }} /></span>
            {rest.length > 0 && <small>{rest.join(', ')}</small>}
          </div>
        );
      })}
    </Panel>
  );
}
