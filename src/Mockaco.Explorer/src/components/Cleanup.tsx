import { useState } from 'react';
import { useResource, useStore } from '../store';
import { api, type PurgeCounts } from '../api';
import { fmt } from '../format';
import { LoadError, Loading } from './common';
import { Modal } from './Modal';

const COUNTS: [keyof PurgeCounts, string][] = [
  ['hosts', 'Hosts'], ['requests', 'Requests'], ['headers', 'Headers'], ['jobs', 'Scan jobs'], ['discoveries', 'Services'], ['hostnames', 'Hostnames'], ['evidence', 'Raw results'],
];

/** Lists hosts whose address can't be a real attacker, and deletes them after a second, explicit click. */
export function Cleanup({ close }: { close: () => void }) {
  const { refresh } = useStore();
  const preview = useResource('cleanup', (_, signal) => api.cleanupPreview(signal));
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<PurgeCounts | null>(null);
  const [shown, setShown] = useState(50);
  const hosts = preview.data?.hosts ?? [];

  const purge = async () => {
    setBusy(true);
    setError(null);
    try {
      setDone(await api.purge(hosts.map((h) => h.hostId)));
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };

  const counts = done ?? preview.data?.counts;
  return (
    <Modal label="Clean up hosts" title={<h2>Clean up hosts</h2>} close={close} className="modal" locked={busy}>
      <p>{done ? 'These records were deleted.' : 'Private, local, reserved and malformed addresses can’t belong to a real outside source. Deleting them also deletes everything linked to them.'}</p>
      {preview.error && <LoadError message={preview.error} retry={preview.reload} />}
      {!preview.data && preview.loading && <Loading>Looking for hosts to clean up</Loading>}
      {counts && <dl className="facts compact">{COUNTS.map(([k, label]) => <div key={k}><dt>{label}</dt><dd>{fmt.int(counts[k])}</dd></div>)}</dl>}
      {!done && preview.data && (hosts.length === 0 ? <p className="quiet">There is nothing to clean up.</p> : (
        <div className="table-wrap capped">
          <table className="data-table still">
            <thead><tr><th scope="col">Address</th><th scope="col">Reason</th></tr></thead>
            <tbody>{hosts.slice(0, shown).map((h) => <tr key={h.hostId}><th scope="row"><bdi className="mono">{h.ipAddress}</bdi></th><td>{h.reason}</td></tr>)}</tbody>
          </table>
          {hosts.length > shown && <button className="button" onClick={() => setShown((n) => n + 200)}>Show more of {fmt.int(hosts.length)}</button>}
        </div>
      ))}
      {error && <p className="notice bad" role="alert">{error}</p>}
      <footer className="dialog-foot">
        {done ? <button className="button primary" onClick={close}>Close</button> : asking ? (
          <>
            <strong>This can’t be undone.</strong>
            <button className="button" onClick={() => setAsking(false)} disabled={busy}>Keep them</button>
            <button className="button danger" onClick={purge} disabled={busy}>{busy ? 'Deleting' : `Delete ${fmt.int(hosts.length)} hosts and their records`}</button>
          </>
        ) : <button className="button danger" disabled={!hosts.length || preview.loading} onClick={() => setAsking(true)}>Delete {fmt.int(hosts.length)} hosts…</button>}
      </footer>
    </Modal>
  );
}
