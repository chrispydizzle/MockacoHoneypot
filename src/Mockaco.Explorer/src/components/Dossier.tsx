import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { ArrowLeft } from 'lucide-react';
import { useResource, useStore } from '../store';
import { api, sampleMode, type CapturedRequest, type HostAttack, type RequestBody, type SourceDetail } from '../api';
import { ATTACK_STATUS, ATTACK_TYPE, JOB_STATE, readEvidence, SEVERITIES, severityOf, type Severity, type ShodanHost } from '../evidence';
import { FAMILY_COLORS } from '../theme';
import { flag, fmt, fmtBytes, fmtSpan, fmtStamp, parseNaive } from '../format';
import { FamilyName, LoadError, Loading, Method, SeverityBadge } from './common';
import { Modal } from './Modal';
import { BodyView } from './BodyView';

type Tab = 'summary' | 'requests' | 'services' | 'cves' | 'alike' | 'evidence';

/** Everything known about one host, from every view that can name one. */
export function Dossier() {
  const { source, openSource } = useStore();
  const [trail, setTrail] = useState<number[]>([]);
  const current = useRef<number | null>(null);
  // Remember the hosts walked through, so look-alikes can be followed and retraced.
  useEffect(() => {
    if (source === null) setTrail([]);
    current.current = source;
  }, [source]);
  const follow = useCallback((id: number) => {
    if (current.current !== null) setTrail((t) => [...t, current.current!]);
    openSource(id);
  }, [openSource]);
  if (source === null) return null;
  const back = trail.length ? () => { openSource(trail[trail.length - 1]); setTrail((t) => t.slice(0, -1)); } : undefined;
  return <Panel key={source} id={source} back={back} follow={follow} />;
}

function Panel({ id, back, follow }: { id: number; back?: () => void; follow: (id: number) => void }) {
  const { data, openSource, setNeighbors } = useStore();
  const s = data.sources[data.byId.get(id) ?? -1];
  const [tab, setTab] = useState<Tab>('summary');
  const detail = useResource(`detail${id}`, (_, signal) => api.source(id, signal));
  const alike = useResource(s ? `alike${id}` : null, (_, signal) => api.neighbors(id, signal));
  const attacks = useResource(`attacks${id}`, (_, signal) => api.attacks(id, signal));
  const job = useMemo(() => detail.data?.jobs.filter((j) => j.provider === 'Shodan' && j.statusCode === 200 && j.retrievedAtUtc)
    .sort((a, b) => Date.parse(b.retrievedAtUtc!) - Date.parse(a.retrievedAtUtc!))[0], [detail.data]);
  const shodan = useResource(job ? `shodan${job.hostJobId}` : null, (_, signal) => api.evidence(id, job!.hostJobId, signal) as Promise<ShodanHost>);
  const evidence = useMemo(() => readEvidence(shodan.data), [shodan.data]);
  useEffect(() => { if (alike.data) setNeighbors(alike.data); }, [alike.data, setNeighbors]);

  const d = detail.data;
  const org = shodan.data?.org ?? s?.geo?.org;
  const place = [shodan.data?.city ?? s?.geo?.city, shodan.data?.country_name ?? s?.geo?.country].filter(Boolean).join(', ');
  const tabs: [Tab, string, number | undefined][] = [
    ['summary', 'Summary', undefined], ['requests', 'Requests', undefined], ['services', 'Services', d?.services.length],
    ['cves', 'CVEs', shodan.data ? evidence.vulnerabilities.length : s?.geo?.cves], ['alike', 'Look-alikes', alike.data?.length], ['evidence', 'Evidence', d?.jobs.length],
  ];
  return (
    <Modal label={`Dossier for ${s?.ip ?? d?.ipAddress ?? `host ${id}`}`} close={() => openSource(null)} className="dossier" title={
      <>
        {back && <button className="link back" onClick={back}><ArrowLeft size={14} aria-hidden="true" />Previous host</button>}
        <h2 className="mono">{s?.ip ?? d?.ipAddress ?? `Host ${id}`}</h2>
        <p>{flag(s?.geo?.cc)} {[org, place].filter(Boolean).join(', ') || (detail.loading ? 'Loading' : 'No Shodan profile')}</p>
      </>
    }>
      <div className="tabs" role="tablist" aria-label="Dossier sections" onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!by) return;
        const next = tabs[(tabs.findIndex((t) => t[0] === tab) + by + tabs.length) % tabs.length][0];
        setTab(next);
        document.getElementById(`tab-${next}`)?.focus();
      }}>
        {tabs.map(([key, label, n]) => (
          <button key={key} id={`tab-${key}`} role="tab" aria-selected={tab === key} aria-controls="dossier-panel" tabIndex={tab === key ? 0 : -1} onClick={() => setTab(key)}>
            {label}{n !== undefined && <span>{fmt.int(n)}</span>}
          </button>
        ))}
      </div>
      <div id="dossier-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="dossier-panel" tabIndex={-1}>
        {detail.error && <LoadError message={detail.error} retry={detail.reload} />}
        {!d && detail.loading && <Loading>Reading what’s stored about this host</Loading>}
        {tab === 'summary' && <Summary id={id} detail={d} shodan={shodan.data} attacks={attacks.data ?? []} />}
        {tab === 'requests' && d && <Requests detail={d} family={s?.family ?? 8} />}
        {tab === 'services' && d && <Services detail={d} banners={evidence.banners} shodanJob={shodan.data ? job?.hostJobId : undefined} />}
        {tab === 'cves' && (shodan.error ? <LoadError message={shodan.error} retry={shodan.reload} /> : shodan.loading && job ? <Loading>Reading the Shodan profile</Loading> : <Cves list={evidence.vulnerabilities} profiled={!!job} />)}
        {tab === 'alike' && (alike.error ? <LoadError message={alike.error} retry={alike.reload} /> : (
          <>
            <p className="hint">Scored by how closely their request mix matches. Acting alike doesn’t prove one operator.</p>
            {alike.loading && !alike.data && s && <Loading>Comparing request mixes</Loading>}
            <ul className="alike-list">
              {alike.data?.map((n) => {
                const other = data.sources[data.byId.get(n.hostId) ?? -1];
                return (
                  <li key={n.hostId}><button onClick={() => follow(n.hostId)}>
                    <span className="mono">{flag(other?.geo?.cc)} {n.ipAddress}</span><span className="rank-track"><i style={{ width: `${n.similarity * 100}%` }} /></span><strong>{Math.floor(n.similarity * 100)}%</strong>
                    <small className="truncate">{other?.geo?.org ? `${other.geo.org}. ` : ''}Shares <bdi className="mono">{n.sharedPaths.slice(0, 3).join(', ')}</bdi>{n.sharedPaths.length > 3 && ` and ${n.sharedPaths.length - 3} more`}</small>
                  </button></li>
                );
              })}
            </ul>
            {(!s || alike.data?.length === 0) && <p className="quiet">No other source asked for the same things.</p>}
          </>
        ))}
        {tab === 'evidence' && d && <Evidence detail={d} />}
      </div>
    </Modal>
  );
}

function Summary({ id, detail, shodan, attacks }: { id: number; detail: SourceDetail | null; shodan: ShodanHost | null; attacks: HostAttack[] }) {
  const { data, setFilters, setView, openSource } = useStore();
  const s = data.sources[data.byId.get(id) ?? -1];
  const playbook = s && data.campaigns.get(s.fingerprint);
  const names = [...new Set([...(detail?.hostnames ?? []), ...(shodan?.hostnames ?? []), ...(shodan?.domains ?? [])])];
  return (
    <>
      {s ? (
        <>
          <dl className="facts">
            <div><dt>Requests</dt><dd>{fmt.int(s.requests)}</dd></div><div><dt>Distinct paths</dt><dd>{fmt.int(s.pathCount)}</dd></div>
            <div><dt>First seen</dt><dd>{fmtStamp(s.first)}</dd></div><div><dt>Last seen</dt><dd>{fmtStamp(s.last)}</dd></div>
          </dl>
          <section>
            <h3>Asked for</h3>
            <div className="chips">{s.families.map((f) => <span key={f} className={`badge ${f === s.family ? 'strong' : ''}`}><FamilyName family={f} />{f === s.family && s.families.length > 1 && ' (mostly)'}</span>)}</div>
          </section>
          {playbook && (
            <section>
              <h3>Playbook</h3>
              <p><bdi className="mono">{s.fpLabel}</bdi></p>
              {playbook.members.length === 1 ? <p className="hint">No other source sent this exact set of requests.</p> : (
                <button className="button" onClick={() => { setFilters((f) => ({ ...f, fingerprint: s.fingerprint })); setView('campaigns'); openSource(null); }}>Show all {fmt.int(playbook.members.length)} sources that sent it</button>
              )}
            </section>
          )}
        </>
      ) : detail && <p className="notice">This host is in the inventory but sent no captured requests.</p>}
      <section>
        <h3>Network</h3>
        <dl className="facts">
          <div><dt>Owner</dt><dd>{shodan?.org ?? s?.geo?.org ?? 'Not reported'}</dd></div><div><dt>ISP</dt><dd>{shodan?.isp ?? 'Not reported'}</dd></div>
          <div><dt>ASN</dt><dd>{shodan?.asn ?? s?.geo?.asn ?? 'Not reported'}</dd></div><div><dt>Operating system</dt><dd>{shodan?.os ?? 'Not reported'}</dd></div>
        </dl>
        {names.length > 0 && <p className="names">{names.map((n) => <bdi key={n} className="badge mono">{n}</bdi>)}</p>}
        {s?.geo && s.geo.tags.length > 0 && <p className="names">{s.geo.tags.map((t) => <span key={t} className="badge">{t}</span>)}</p>}
      </section>
      {attacks.length > 0 && (
        <section>
          <h3>Recorded attack runs</h3>
          <div className="disclosures">
            {attacks.map((a) => (
              <details key={a.attackId}>
                <summary><span>{a.attackName}</span><span className="hint">{ATTACK_TYPE[a.attackType] ?? `Type ${a.attackType}`}</span><span className={`badge ${a.status === 3 ? 'good' : a.status === 4 ? 'bad' : ''}`}>{ATTACK_STATUS[a.status] ?? `State ${a.status}`}</span></summary>
                <div>
                  <p className="hint">Started {fmtStamp(a.createdAt)}, updated {fmtStamp(a.updatedAt)}</p>
                  {a.errorMessage && <p>{a.errorMessage}</p>}{a.result && <pre className="code">{a.result}</pre>}{a.response && <pre className="code">{a.response}</pre>}
                  {a.findings.map((f) => <div key={f.findingId} className="finding"><strong>{f.title}</strong> <span className="badge">{f.severity}</span>{f.exploitable && <span className="badge bad">Exploitable</span>}{f.description && <p>{f.description}</p>}{f.evidence && <pre className="code">{f.evidence}</pre>}</div>)}
                </div>
              </details>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function Requests({ detail, family }: { detail: SourceDetail; family: number }) {
  const [older, setOlder] = useState<CapturedRequest[]>([]);
  const [cursor, setCursor] = useState(detail.nextCursor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [allPaths, setAllPaths] = useState(false);
  useEffect(() => { setOlder([]); setCursor(detail.nextCursor); }, [detail]);
  const requests = useMemo(() => [...detail.requests, ...older], [detail, older]);
  const more = async () => {
    if (cursor === null) return;
    setBusy(true);
    setError(null);
    try {
      const page = await api.requests(detail.hostId, cursor);
      setOlder((r) => [...r, ...page.requests]);
      setCursor(page.nextCursor);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (!requests.length) return <p className="quiet">No captured requests.</p>;
  return (
    <>
      <section>
        <h3>Paths</h3>
        <ul className="path-list">
          {detail.paths.slice(0, allPaths ? undefined : 12).map((p, i) => <li key={i}><Method name={p.method} /><bdi className="mono">{p.target || '(empty path)'}</bdi><span className="amount">{fmt.int(p.count)}</span></li>)}
        </ul>
        {detail.paths.length > 12 && <button className="link" onClick={() => setAllPaths(!allPaths)}>{allPaths ? 'Show fewer' : `Show all ${fmt.int(detail.paths.length)}`}</button>}
      </section>
      <section>
        <h3>Latest {fmt.int(requests.length)} requests</h3>
        <Tape requests={requests} family={family} />
        <ol className="disclosures">{requests.map((r) => <RequestRow key={r.requestId} request={r} />)}</ol>
        {error && <LoadError message={error} retry={more} />}
        {cursor !== null && <button className="button" onClick={more} disabled={busy}>{busy ? 'Loading' : 'Load 100 older requests'}</button>}
      </section>
    </>
  );
}

/** A request opens to its body, read only when asked for. */
function RequestRow({ request: r }: { request: CapturedRequest }) {
  const [open, setOpen] = useState(false);
  const { data, error, loading, reload } = useResource<RequestBody>(open ? `body${r.requestId}` : null, (_, signal) => api.body(r.requestId, signal));
  return (
    <li>
      <details onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary><time>{fmtStamp(r.createdDate)}</time><Method name={r.method} /><bdi className="mono truncate">{r.target}{r.queryString}</bdi>{r.bodyLength > 0 && <span className="amount">{fmtBytes(r.bodyLength)}</span>}</summary>
        {open && <div>{error && <LoadError message={error} retry={reload} />}{loading && <Loading>Reading the request</Loading>}{data && <BodyView body={data} />}</div>}
      </details>
    </li>
  );
}

/** Each request is a tick on a time axis that spans the loaded page. */
function Tape({ requests, family }: { requests: CapturedRequest[]; family: number }) {
  const W = 640;
  const times = requests.map((r) => parseNaive(r.createdDate));
  const [lo, hi] = d3.extent(times) as [number, number];
  const x = d3.scaleUtc().domain([lo, Math.max(hi, lo + 60_000)]).range([4, W - 4]);
  const text = d3.utcFormat(hi - lo < 172_800_000 ? '%H:%M' : '%b %-d');
  return (
    <svg viewBox={`0 0 ${W} 44`} className="tape" role="img" aria-label={`${requests.length} requests over ${fmtSpan(lo, hi)}`}>
      <line x2={W} y1={16} y2={16} />
      {[...new Set(times.map((t) => Math.round(x(t) * 2) / 2))].map((v) => <rect key={v} x={v - 0.75} y={4} width={1.5} height={24} fill={FAMILY_COLORS[family]} opacity={0.75} />)}
      {hi - lo < 60_000 ? <text x={W / 2} y={41} textAnchor="middle">All within one minute</text> : x.ticks(5).map((t) => <text key={+t} x={x(t)} y={41} textAnchor="middle">{text(t)}</text>)}
    </svg>
  );
}

function Services({ detail, banners, shodanJob }: { detail: SourceDetail; banners: ReturnType<typeof readEvidence>['banners']; shodanJob?: number }) {
  const [query, setQuery] = useState('');
  const rows = useMemo(() => [
    ...banners.map((b, i) => ({
      key: `s${i}`, provider: 'Shodan', port: b.port ?? null, name: [b.product ?? b._shodan?.module ?? 'Unidentified', b.version].filter(Boolean).join(' '),
      facts: [['Seen', b.timestamp && fmtStamp(b.timestamp)], ['Page title', b.http?.title], ['Server', b.http?.server], ['Certificate name', b.ssl?.cert?.subject?.CN], ['Issued by', b.ssl?.cert?.issuer?.O ?? b.ssl?.cert?.issuer?.CN], ['SSH fingerprint', b.ssh?.fingerprint]] as [string, string | undefined][],
      text: b.data ?? '',
    })),
    // The stored Shodan rows repeat the profile above, so they only show when it isn't available.
    ...detail.services.filter((s) => s.provider !== 'Shodan' || s.hostJobId !== shodanJob).map((s, i) => ({
      key: `d${i}`, provider: s.provider, port: s.portNumber, name: s.detail.split('\n')[0].replace(/^(tcp|udp|sctp)\s+/, '') || 'No banner',
      facts: [['Scan updated', fmtStamp(s.jobUpdatedAt)]] as [string, string | undefined][], text: s.detail,
    })),
  ].sort((a, b) => (a.port ?? 0) - (b.port ?? 0) || a.provider.localeCompare(b.provider)), [banners, detail, shodanJob]);
  const q = query.trim().toLowerCase();
  const shown = rows.filter((r) => !q || `${r.port} ${r.provider} ${r.name} ${r.text} ${r.facts.map((f) => f[1]).join(' ')}`.toLowerCase().includes(q));
  if (!rows.length) return <p className="quiet">Neither Nmap nor Shodan recorded an open port. That doesn’t mean there are none.</p>;
  return (
    <>
      <input type="search" className="wide-input" aria-label="Filter services" placeholder="Port, product, banner or certificate" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="disclosures">
        {shown.map((r) => (
          <details key={r.key}>
            <summary><strong className="mono port">{r.port ?? '?'}</strong><bdi className="truncate">{r.name}</bdi><span className="badge">{r.provider}</span></summary>
            <div><dl className="facts">{r.facts.filter((f) => f[1]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd><bdi>{v}</bdi></dd></div>)}</dl>{r.text && <pre className="code">{r.text}</pre>}</div>
          </details>
        ))}
      </div>
      {!shown.length && <p className="quiet">No service matches.</p>}
    </>
  );
}

function Cves({ list, profiled }: { list: ReturnType<typeof readEvidence>['vulnerabilities']; profiled: boolean }) {
  const [query, setQuery] = useState('');
  const [band, setBand] = useState<Severity | ''>('');
  if (!list.length) return <p className="quiet">{profiled ? 'Shodan reports no CVEs for this host.' : 'There is no Shodan profile to read CVEs from.'}</p>;
  const q = query.trim().toLowerCase();
  const shown = list.filter((v) => (!band || severityOf(v.score) === band) && (!q || `${v.id} ${v.summary} ${v.ports.join(' ')}`.toLowerCase().includes(q)));
  return (
    <>
      <p className="hint">Shodan matches these to version banners. They are not confirmed.</p>
      <div className="view-controls lead">
        <input type="search" className="grow" aria-label="Filter CVEs" placeholder="CVE, port or keyword" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="Severity" value={band} onChange={(e) => setBand(e.target.value as Severity | '')}><option value="">Any severity</option>{Object.entries(SEVERITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </div>
      <div className="disclosures">
        {shown.map((v) => (
          <details key={v.id}>
            <summary><span className="mono">{v.id}</span><SeverityBadge score={v.score} />{v.verified && <span className="badge">Verified by Shodan</span>}</summary>
            <div><p>{v.summary || 'Shodan gave no summary.'}</p><p className="hint">{v.ports.length ? `Ports ${v.ports.join(', ')}` : 'Reported for the host as a whole'}</p></div>
          </details>
        ))}
      </div>
      {!shown.length && <p className="quiet">No CVE matches.</p>}
    </>
  );
}

function Evidence({ detail }: { detail: SourceDetail }) {
  if (!detail.jobs.length) return <p className="quiet">No scan has run on this host.</p>;
  return <div className="disclosures">{detail.jobs.map((j) => <Job key={j.hostJobId} hostId={detail.hostId} job={j} />)}</div>;
}

function Job({ hostId, job: j }: { hostId: number; job: SourceDetail['jobs'][number] }) {
  const [open, setOpen] = useState(false);
  const raw = useResource(open && j.retrievedAtUtc ? `raw${j.hostJobId}` : null, (_, signal) => api.evidence(hostId, j.hostJobId, signal));
  const text = useMemo(() => (raw.data === null ? '' : JSON.stringify(raw.data, null, 2)), [raw.data]);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary><strong>{j.provider}</strong><time>{fmtStamp(j.updatedAt)}</time><span className={`badge ${j.state === 3 ? 'bad' : j.state === 1 ? 'good' : ''}`}>{JOB_STATE[j.state] ?? `State ${j.state}`}</span></summary>
      <div>
        {j.lastError && <pre className="code">{j.lastError}</pre>}
        {!j.retrievedAtUtc && !j.lastError && <p className="hint">This job stored no raw result.</p>}
        {j.retrievedAtUtc && <p className="hint">Retrieved {fmtStamp(j.retrievedAtUtc)} UTC{j.statusCode !== null && `, HTTP ${j.statusCode}`}. {!sampleMode && <a href={api.evidenceUrl(hostId, j.hostJobId)}>Download the JSON</a>}</p>}
        {raw.error && <LoadError message={raw.error} retry={raw.reload} />}
        {open && raw.loading && j.retrievedAtUtc && <Loading>Reading the raw result</Loading>}
        {text && <pre className="code tall">{text.length > 200_000 ? `${text.slice(0, 200_000)}\n…cut here. Download the JSON for the rest.` : text}</pre>}
      </div>
    </details>
  );
}

