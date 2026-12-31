import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type { RequestBody } from '../api';
import { decodeBase64, hexDump, pretty } from '../bytes';
import { fmt, fmtBytes, fmtStamp } from '../format';
import { Segmented } from './common';

const LIMIT = 8192;

/** A captured request body as text or bytes. Everything renders as plain text; nothing captured ever runs. */
export function BodyView({ body, envelope = true }: { body: RequestBody; envelope?: boolean }) {
  const [mode, setMode] = useState<'text' | 'bytes'>(body.decodedText === null && body.bodyLength > 0 ? 'bytes' : 'text');
  const bytes = useMemo(() => decodeBase64(body.base64), [body]);
  const rows = useMemo(() => hexDump(bytes, LIMIT), [bytes]);
  const save = () => {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `request-${body.requestId}.bin`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url));
  };
  return (
    <div className="body-view">
      {envelope && (
        <dl className="facts">
          <div><dt>Time</dt><dd>{fmtStamp(body.createdDate)}</dd></div>
          <div><dt>Host header</dt><dd><bdi>{body.targetHost || 'Not sent'}</bdi></dd></div>
          <div><dt>Content type</dt><dd><bdi>{body.contentType || 'Not sent'}</bdi></dd></div>
          <div><dt>Query string</dt><dd><bdi>{body.queryString || 'None'}</bdi></dd></div>
        </dl>
      )}
      {body.bodyLength === 0 ? <p className="quiet">This request had no body.</p> : (
        <>
          <div className="body-tools">
            <Segmented label="Show body as" value={mode} onChange={setMode} options={[['text', 'Text'], ['bytes', 'Bytes']]} />
            <span>{fmtBytes(body.bodyLength)}, {body.encodingGuess}</span>
            <button className="button" onClick={save}><Download size={14} aria-hidden="true" />Save as .bin</button>
          </div>
          {mode === 'text' ? <pre className="code">{body.decodedText === null ? 'This body isn’t readable text. Switch to Bytes.' : pretty(body.decodedText)}</pre> : (
            <>
              <pre className="code hex">{rows.map((r) => <span key={r.offset}><i>{r.offset}</i>  {r.hex}  <b>{r.ascii}</b>{'\n'}</span>)}</pre>
              {bytes.length > LIMIT && <p className="panel-foot">First {fmt.int(LIMIT)} bytes of {fmt.int(bytes.length)}. Save the file to see the rest.</p>}
            </>
          )}
        </>
      )}
    </div>
  );
}
