import { useState } from 'react';
import { useResource, useStore } from '../store';
import { api, type Surface } from '../api';
import { ATTACK_STATUS, ATTACK_TYPE, SEVERITIES, severityOf, type Severity } from '../evidence';
import { fmt, fmtStamp } from '../format';
import { LoadError, Loading, SeverityBadge, ViewHead } from '../components/common';

/** What the source hosts leave open: ports, reported CVEs, and any recorded test runs. */
export function Exposure() {
  const { data, error, loading, reload } = useResource('surface', api.surface, { keep: true });
  const [band, setBand] = useState<Severity | null>(null);
  const [query, setQuery] = useState('');
  const { searchInventory, openSource } = useStore();
  const q = query.trim().toLowerCase();
  const cves = (data?.vulnerabilities ?? []).filter((v) =>
    (!band || severityOf(v.maxCvss) === band) && (!q || v.cveId.toLowerCase().includes(q) || (v.summary ?? '').toLowerCase().includes(q)));
  return (
    <div className="view scroll">
      <ViewHead title="Ports and CVEs">What the hosts that probed you leave open themselves. Shodan reports the CVEs from version banners; nobody has confirmed them.</ViewHead>
      {error && <LoadError message={error} retry={reload} stale={!!data} />}
      {!data && loading && <Loading>Adding up ports and CVE reports. The first read can take a minute.</Loading>}
      {data && (
        <div className={loading ? 'stale' : ''}>
          <div className="bands" role="group" aria-label="CVE severity">
            {data.cvssBands.map((b) => {
              const key = b.key as Severity;
              return (
                <button key={b.key} className={`band ${b.key}`} aria-pressed={band === key} onClick={() => setBand(band === key ? null : key)}>
                  <span><i aria-hidden="true" />{SEVERITIES[key] ?? b.label}</span><strong>{fmt.int(b.distinctCves)}</strong><small>on {fmt.int(b.hostAssociations)} host reports</small>
                </button>
              );
            })}
          </div>
          <div className="split even">
            <section className="panel flush" aria-label="Reported CVEs">
              <header><h3>Reported CVEs</h3><span className="panel-note">Top {data.vulnerabilities.length}, by hosts</span><div className="view-controls"><input type="search" aria-label="Filter CVEs" placeholder="CVE or keyword" value={query} onChange={(e) => setQuery(e.target.value)} /></div></header>
              <div className="disclosures tall">
                {cves.map((v) => (
                  <details key={v.cveId}>
                    <summary><span className="mono">{v.cveId}</span><SeverityBadge score={v.maxCvss} /><span className="amount">{fmt.int(v.hostCount)} hosts</span></summary>
                    <div>
                      <p>{v.summary || 'Shodan gave no summary.'}</p>
                      {v.verifiedHosts > 0 && <p>Shodan marks it verified on {fmt.int(v.verifiedHosts)} hosts.</p>}
                      <div className="detail-actions">
                        <button className="button" onClick={() => searchInventory(v.cveId)}>List these hosts</button>
                        {v.sampleHostIds.slice(0, 4).map((id) => <button key={id} className="link" onClick={() => openSource(id)}>Host {id}</button>)}
                      </div>
                    </div>
                  </details>
                ))}
                {!cves.length && q && data.vulnerabilities.length > 0 && <button className="button" onClick={() => searchInventory(query.trim())}>Search every host for “{query.trim()}”</button>}
                {!cves.length && <p className="quiet">{data.vulnerabilities.length ? 'None of the most common CVEs match.' : 'Shodan reported no CVEs for the stored hosts.'}</p>}
              </div>
            </section>
            <Ports ports={data.ports} />
          </div>
          {data.attacks.available && data.attacks.totalAttacks > 0 && <Attacks attacks={data.attacks} open={openSource} />}
        </div>
      )}
    </div>
  );
}

function Ports({ ports }: { ports: Surface['ports'] }) {
  const max = Math.max(1, ...ports.map((p) => p.distinctHosts));
  return (
    <section className="panel flush" aria-label="Open ports">
      <header><h3>Open ports</h3><span className="panel-note">Top {ports.length}, by hosts</span></header>
      <div className="table-wrap tall">
        <table className="data-table still">
          <thead><tr><th scope="col" className="num">Port</th><th scope="col">Usual service</th><th scope="col">Hosts</th><th scope="col" className="num">Nmap</th><th scope="col" className="num">Shodan</th></tr></thead>
          <tbody>
            {ports.map((p) => (
              <tr key={p.portNumber}>
                <th scope="row" className="num mono">{p.portNumber}</th><td><bdi className="mono">{p.topService || 'unidentified'}</bdi></td>
                <td className="meter-cell"><span className="rank-track"><i style={{ width: `${(p.distinctHosts / max) * 100}%` }} /></span>{fmt.int(p.distinctHosts)}</td>
                <td className="num">{fmt.int(p.nmapObservations)}</td><td className="num">{fmt.int(p.shodanObservations)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Attacks({ attacks, open }: { attacks: Surface['attacks']; open: (id: number) => void }) {
  return (
    <section className="panel flush" aria-label="Recorded attack runs">
      <header><h3>Recorded attack runs</h3><span className="panel-note">{fmt.int(attacks.totalAttacks)} runs on {fmt.int(attacks.distinctHosts)} hosts: {fmt.int(attacks.succeeded)} succeeded, {fmt.int(attacks.failed)} failed, {fmt.int(attacks.findingsCount)} findings</span></header>
      <div className="table-wrap">
        <table className="data-table still">
          <thead><tr><th scope="col">Host</th><th scope="col">Run</th><th scope="col">Type</th><th scope="col">State</th><th scope="col" className="num">Started</th></tr></thead>
          <tbody>
            {attacks.recentAttacks.map((a) => (
              <tr key={a.attackId}>
                <th scope="row"><button className="link mono" onClick={() => open(a.hostId)}>{a.ipAddress}</button></th><td>{a.attackName}</td><td>{ATTACK_TYPE[a.attackType] ?? `Type ${a.attackType}`}</td>
                <td><span className={`badge ${a.status === 3 ? 'good' : a.status === 4 ? 'bad' : ''}`} title={a.errorMessage ?? undefined}>{ATTACK_STATUS[a.status] ?? `State ${a.status}`}</span></td><td className="num">{fmtStamp(a.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
