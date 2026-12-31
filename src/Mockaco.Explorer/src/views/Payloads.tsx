import { useEffect, useState } from 'react';
import { useResource, useStore } from '../store';
import { api } from '../api';
import { fmt, fmtBytes, fmtStamp } from '../format';
import { LoadError, Loading, Method, Pager, ViewHead } from '../components/common';
import { BodyView } from '../components/BodyView';

/** Raw captured requests: what was sent, byte for byte. */
export function Payloads() {
  const { openSource } = useStore();
  const [query, setQuery] = useState('');
  const [method, setMethod] = useState('all');
  const [contentType, setContentType] = useState('all');
  const [bodiesOnly, setBodiesOnly] = useState(true);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => setPage(0), [query, method, contentType, bodiesOnly]);

  const summary = useResource('timeline', api.timeline, { keep: true });
  const list = useResource(JSON.stringify([query, method, contentType, bodiesOnly, page]), (_, signal) => api.payloads({ query, method, contentType, bodiesOnly, page }, signal), { delay: 250 });
  const items = list.data?.items;
  // Keep a request open beside the list; start with the first one.
  useEffect(() => {
    if (items && !items.some((i) => i.requestId === selected)) setSelected(items[0]?.requestId ?? null);
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps
  const body = useResource(selected === null ? null : `body${selected}`, (_, signal) => api.body(selected!, signal));

  return (
    <div className="view scroll payloads">
      <ViewHead title="Payloads">Captured requests exactly as they arrived. Bodies show as plain text or bytes and never run.</ViewHead>
      <div className="facet-row">
        {summary.error && <LoadError message={summary.error} retry={summary.reload} />}
        {summary.data && (
          <>
            <div className="facet"><h3>Methods</h3>
              {summary.data.methods.map((m) => (
                <button key={m.method} className="pill" aria-pressed={method === m.method} onClick={() => {
                  setMethod(method === m.method ? 'all' : m.method);
                  if (m.bodyRequests === 0) setBodiesOnly(false);
                }}><bdi className="mono">{m.method || '(none)'}</bdi> {fmt.compact(m.requests)}</button>
              ))}
            </div>
            <div className="facet"><h3>Host headers</h3>
              {summary.data.targetHosts.slice(0, 10).map((t) => (
                <button key={t.targetHost} className="pill" aria-pressed={query === t.targetHost} onClick={() => { setQuery(query === t.targetHost ? '' : t.targetHost); setBodiesOnly(false); }}>
                  <bdi className="mono">{t.targetHost}</bdi> {fmt.compact(t.requests)}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      {list.error && <LoadError message={list.error} retry={list.reload} stale={!!list.data} />}
      <div className="split">
        <section className="panel flush" aria-label="Requests">
          <header>
            <div className="view-controls lead">
              <input type="search" className="grow" aria-label="Search requests" placeholder="Path, IP, host header or query" value={query} onChange={(e) => setQuery(e.target.value)} />
              <select aria-label="Content type" value={contentType} onChange={(e) => setContentType(e.target.value)}>
                <option value="all">Any content type</option>
                {[...new Set([...(list.data?.contentTypes.map((c) => c.name) ?? []), ...(contentType !== 'all' ? [contentType] : [])])].map((c) => <option key={c}>{c}</option>)}
              </select>
              <label className="check"><input type="checkbox" checked={bodiesOnly} onChange={(e) => setBodiesOnly(e.target.checked)} />Only with a body</label>
            </div>
          </header>
          {!list.data && list.loading && <Loading>Reading captured requests</Loading>}
          {list.data && (
            <ul className={`request-list ${list.loading ? 'stale' : ''}`} aria-busy={list.loading}>
              {items!.map((r) => (
                <li key={r.requestId}>
                  <button aria-pressed={selected === r.requestId} onClick={() => setSelected(r.requestId)}>
                    <span className="request-line"><Method name={r.method} /><bdi className="mono truncate">{r.target || '(empty path)'}</bdi><span>{fmtBytes(r.bodyLength)}</span></span>
                    <bdi className="request-preview truncate">{r.preview || 'No body'}</bdi>
                    <span className="request-meta"><bdi className="mono">{r.ipAddress ?? 'Unknown source'}</bdi><span>{fmtStamp(r.createdDate)}</span></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {list.data && !items!.length && <p className="quiet">No request matches. Clear the search, or include requests without a body.</p>}
          {list.data && <Pager page={list.data.page} pages={Math.max(1, Math.ceil(list.data.total / list.data.pageSize))} total={fmt.int(list.data.total)} noun="requests" busy={list.loading} onPage={setPage} />}
        </section>
        <section className="panel inspector" aria-label="Selected request">
          {selected === null && !list.loading && <p className="quiet">Pick a request to read it.</p>}
          {body.error && <LoadError message={body.error} retry={body.reload} />}
          {selected !== null && !body.data && body.loading && <Loading>Reading the request</Loading>}
          {selected !== null && body.data && (
            <div className={body.loading ? 'stale' : ''}>
              <header className="request-head">
                <h3><Method name={body.data.method} /><bdi className="mono">{body.data.target || '(empty path)'}</bdi></h3>
                {body.data.hostId !== null && <button className="button" onClick={() => openSource(body.data!.hostId)}>Open dossier for {body.data.ipAddress}</button>}
              </header>
              <BodyView key={body.data.requestId} body={body.data} />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
