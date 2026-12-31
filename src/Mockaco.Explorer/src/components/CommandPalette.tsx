import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { FAMILIES, FAMILY_COLORS } from '../theme';
import { fmt, flag } from '../format';
import { countryOf, toggle, UNKNOWN_COUNTRY, VIEWS } from '../data';
import { NAV } from '../App';

interface Item {
  group: string;
  label: string;
  hint?: string;
  icon?: React.ReactNode;
  run: () => void;
}

/** Ctrl/⌘+K or "/" — jump to a source, filter by anything, or switch views from the keyboard. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data, setFilters, setView, openSource, clear, searchInventory } = useStore();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { document.getElementById(`palette-item-${active}`)?.scrollIntoView({ block: 'nearest' }); }, [active]);

  useEffect(() => {
    if (open) {
      setQ('');
      setActive(0);
    }
  }, [open]);

  // Search indices are built once per dataset.
  const index = useMemo(() => {
    const countries = new Map<string, { n: number; cc: string | null }>();
    const orgs = new Map<string, number>();
    const services = new Map<string, number>();
    for (const s of data.sources) {
      const c = countryOf(s);
      if (c !== UNKNOWN_COUNTRY) {
        const e = countries.get(c);
        countries.set(c, { n: (e?.n ?? 0) + 1, cc: s.geo?.cc ?? null });
      }
      if (s.geo?.org) orgs.set(s.geo.org, (orgs.get(s.geo.org) ?? 0) + 1);
      for (const v of s.services) services.set(v, (services.get(v) ?? 0) + 1);
    }
    const playbooks = [...data.campaigns.values()].filter((c) => c.members.length > 1).sort((a, b) => b.members.length - a.members.length);
    return { countries, orgs, services, playbooks };
  }, [data]);

  const items = useMemo((): Item[] => {
    const query = q.trim().toLowerCase();
    const close = (fn: () => void) => () => { fn(); onClose(); };
    const out: Item[] = [];
    if (!query) {
      VIEWS.forEach((v) => out.push({ group: 'Go to', label: NAV[v].label, run: close(() => setView(v)) }));
      out.push({ group: 'Actions', label: 'Clear all filters', run: close(() => clear()) });
      out.push({ group: 'Actions', label: 'Only sources with reported CVEs', run: close(() => setFilters((f) => ({ ...f, cveOnly: true }))) });
      return out;
    }
    if (/^[\d.:a-f]+$/.test(query)) {
      let k = 0;
      for (const s of data.sources) {
        if (s.ip.startsWith(query)) {
          out.push({ group: 'Sources', label: s.ip, hint: `${fmt.int(s.requests)} requests, ${s.geo?.org ?? FAMILIES[s.family]}`, icon: flag(s.geo?.cc), run: close(() => openSource(s.id)) });
          if (++k >= 8) break;
        }
      }
    }
    FAMILIES.forEach((name, f) => {
      if (name.toLowerCase().includes(query)) {
        out.push({ group: 'Path families', label: name, icon: <span className="family-dot" style={{ background: FAMILY_COLORS[f] }} />, run: close(() => setFilters((x) => ({ ...x, families: toggle(x.families, f) }))) });
      }
    });
    const take = <T,>(entries: [string, T][], n: number) => entries.filter(([k]) => k.toLowerCase().includes(query)).slice(0, n);
    for (const [name, c] of take([...index.countries.entries()].sort((a, b) => b[1].n - a[1].n), 5)) {
      out.push({ group: 'Countries', label: name, hint: `${fmt.int(c.n)} sources`, icon: flag(c.cc), run: close(() => setFilters((f) => ({ ...f, countries: toggle(f.countries, name) }))) });
    }
    for (const [name, n] of take([...index.orgs.entries()].sort((a, b) => b[1] - a[1]), 5)) {
      out.push({ group: 'Networks', label: name, hint: `${fmt.int(n)} sources`, run: close(() => setFilters((f) => ({ ...f, query: name.toLowerCase() }))) });
    }
    for (const [name, n] of take([...index.services.entries()].sort((a, b) => b[1] - a[1]), 5)) {
      out.push({ group: 'Exposed services', label: name, hint: `${fmt.int(n)} sources`, run: close(() => setFilters((f) => ({ ...f, services: toggle(f.services, name) }))) });
    }
    let k = 0;
    for (const c of index.playbooks) {
      if (!c.label.toLowerCase().includes(query)) continue;
      out.push({
        group: 'Playbooks', label: c.label, hint: `${fmt.int(c.members.length)} sources`,
        icon: <span className="family-dot" style={{ background: FAMILY_COLORS[c.family] }} />,
        run: close(() => { setFilters((f) => ({ ...f, fingerprint: c.fingerprint })); setView('campaigns'); }),
      });
      if (++k >= 6) break;
    }
    const everywhere: Item = { group: 'Search', label: `Filter everything matching “${q.trim()}”`, hint: 'IP, network, city, tag, service or path', run: close(() => setFilters((f) => ({ ...f, query: q.trim() }))) };
    const inventory: Item = { group: 'Search', label: `Search the full inventory for “${q.trim()}”`, hint: 'Hostnames and CVEs too', run: close(() => searchInventory(q.trim())) };
    out.push(...(/^cve-/.test(query) ? [inventory, everywhere] : [everywhere, inventory]));
    return out;
  }, [q, data, index, onClose, setFilters, setView, openSource, clear, searchInventory]);

  useEffect(() => setActive(0), [q]);

  if (!open) return null;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); items[active]?.run(); }
    else if (e.key === 'Escape') onClose();
  };

  let lastGroup = '';
  return (
    <div className="palette-scrim" onClick={onClose}>
      <div className="palette" role="dialog" aria-label="Command palette" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          placeholder="IP, network, country, service, playbook, hostname or CVE"
          aria-label="Search"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-results"
          aria-activedescendant={`palette-item-${active}`}
        />
        <ul id="palette-results" role="listbox">
          {items.map((item, i) => {
            const header = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            return (
              <li key={`${item.group}-${item.label}-${i}`} role="presentation">
                {header && <div className="palette-group">{header}</div>}
                <button
                  id={`palette-item-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className={i === active ? 'active' : ''}
                  onMouseEnter={() => setActive(i)}
                  onClick={item.run}
                >
                  <span className="palette-icon">{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                  {item.hint && <span className="hint">{item.hint}</span>}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="palette-foot hint"><kbd>↑</kbd><kbd>↓</kbd> move <kbd>Enter</kbd> choose <kbd>Esc</kbd> close</div>
      </div>
    </div>
  );
}
