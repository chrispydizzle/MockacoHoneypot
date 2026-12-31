export function decodeBase64(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64 || '');
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** Rows of 16 bytes: offset, hex in two groups of eight, then printable ASCII. */
export function hexDump(bytes: Uint8Array, limit = 8192): { offset: string; hex: string; ascii: string }[] {
  const end = Math.min(bytes.length, limit);
  const rows = [];
  for (let offset = 0; offset < end; offset += 16) {
    const slice = [...bytes.subarray(offset, Math.min(offset + 16, end))];
    const hex = slice.map((b) => b.toString(16).padStart(2, '0'));
    rows.push({
      offset: offset.toString(16).padStart(6, '0'),
      hex: `${hex.slice(0, 8).join(' ').padEnd(23)}  ${hex.slice(8).join(' ').padEnd(23)}`,
      ascii: slice.map((b) => (b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : '.')).join(''),
    });
  }
  return rows;
}

/** Indents JSON and splits XML or HTML by tag. Anything else comes back as it was sent. */
export function pretty(text: string): string {
  const trimmed = text.trim();
  if (/^[{[]/.test(trimmed)) {
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch {
      return text;
    }
  }
  return trimmed.startsWith('<') && trimmed.endsWith('>') ? trimmed.replace(/>\s*</g, '>\n<') : text;
}
