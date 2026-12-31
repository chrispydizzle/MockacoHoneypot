import { Fragment, lazy, Suspense, useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import {
  Binary, Clock3, Fingerprint, Globe2, LayoutDashboard, ListOrdered, RefreshCw, Route, Search, ShieldAlert,
  Waypoints, Workflow, type LucideIcon,
} from 'lucide-react';
import { StoreProvider, useStore, type LoadState } from './store';
import { sampleMode } from './api';
import { isFiltered, NO_SERVICES, requestsIn, UNFILTERED_VIEWS, VIEWS, type View } from './data';
import { FAMILIES } from './theme';
import { fmt, fmtRange } from './format';
import { FamilyDot, LoadError, Loading } from './components/common';
import { Overview } from './views/Overview';
import { Constellation } from './views/Constellation';
import { Globe } from './views/Globe';
import { Pulse } from './views/Pulse';
import { Flows } from './views/Flows';
import { Campaigns } from './views/Campaigns';
import { Hosts } from './views/Hosts';
import { Dossier } from './components/Dossier';
import { CommandPalette } from './components/CommandPalette';
import { TimeStrip } from './components/TimeStrip';

const Routes = lazy(() => import('./views/Routes').then((m) => ({ default: m.Routes })));
const Payloads = lazy(() => import('./views/Payloads').then((m) => ({ default: m.Payloads })));
const Exposure = lazy(() => import('./views/Exposure').then((m) => ({ default: m.Exposure })));

export const NAV: Record<View, { label: string; Icon: LucideIcon; Body: ComponentType; group?: string }> = {
  overview: { label: 'Overview', Icon: LayoutDashboard, Body: Overview },
  pulse: { label: 'Pulse', Icon: Clock3, Body: Pulse, group: 'Traffic' },
  routes: { label: 'Routes', Icon: Route, Body: Routes },
  payloads: { label: 'Payloads', Icon: Binary, Body: Payloads },
  constellation: { label: 'Constellation', Icon: Waypoints, Body: Constellation, group: 'Sources' },
  campaigns: { label: 'Playbooks', Icon: Fingerprint, Body: Campaigns },
  hosts: { label: 'Hosts', Icon: ListOrdered, Body: Hosts },
  globe: { label: 'Globe', Icon: Globe2, Body: Globe },
  flows: { label: 'Flows', Icon: Workflow, Body: Flows, group: 'Exposure' },
  exposure: { label: 'Ports and CVEs', Icon: ShieldAlert, Body: Exposure },
};

export function App() {
  return (
    <StoreProvider fallback={(s) => <Splash state={s} />}>
      <Shell />
    </StoreProvider>
  );
}

function Shell() {
  const { view, setView, inventory, refreshError, refresh } = useStore();
  const [palette, setPalette] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      const typing = e.target instanceof HTMLElement && e.target.matches('input, select, textarea');
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        setPalette(true);
      } else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && /^[0-9]$/.test(e.key)) {
        setView(VIEWS[(Number(e.key) + 9) % 10]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setView]);

  useEffect(() => { document.title = `${NAV[view].label} | Swarm`; }, [view]);

  const { Body } = NAV[view];
  const filtered = !UNFILTERED_VIEWS.includes(view) && !(view === 'hosts' && inventory !== null);
  return (
    <div className="app">
      <a className="skip" href="#stage" onClick={(e) => { e.preventDefault(); document.getElementById('stage')?.focus(); }}>Skip to the view</a>
      <Masthead onSearch={() => setPalette(true)} />
      <nav className="rail" aria-label="Views">
        {VIEWS.map((v, i) => {
          const { label, Icon, group } = NAV[v];
          return (
            <Fragment key={v}>
              {group && <span className="rail-group">{group}</span>}
              <button aria-current={view === v ? 'page' : undefined} onClick={() => setView(v)} title={`${label} (press ${(i + 1) % 10})`}>
                <Icon size={18} strokeWidth={1.75} aria-hidden="true" /><span>{label}</span>
              </button>
            </Fragment>
          );
        })}
      </nav>
      <main className="stage" id="stage" tabIndex={-1}>
        <FilterBar active={filtered} />
        {refreshError && <LoadError message={refreshError} retry={refresh} stale />}
        <div className="stage-body">
          <Suspense fallback={<Loading>Opening the view</Loading>}><Body key={view} /></Suspense>
        </div>
        {filtered && view !== 'pulse' && <TimeStrip />}
      </main>
      <Dossier />
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  );
}

function Mark() {
  return (
    <svg viewBox="0 0 40 40" className="mark" aria-hidden="true">
      <path d="M20 2.5 35.2 11.2v17.6L20 37.5 4.8 28.8V11.2z" />
      <circle cx="20" cy="20" r="4.2" /><circle cx="12.6" cy="14.8" r="1.7" /><circle cx="27.4" cy="13.6" r="1.4" />
      <circle cx="26.6" cy="26.6" r="2" /><circle cx="13.4" cy="26.4" r="1.3" />
    </svg>
  );
}

function Masthead({ onSearch }: { onSearch: () => void }) {
  const { data, refresh, refreshing, geoState } = useStore();
  const loaded = new Date(data.loadedAt);
  const today = loaded.toDateString() === new Date().toDateString();
  return (
    <header className="masthead">
      <div className="brand"><Mark /><h1>Swarm</h1></div>
      <button className="search-button" onClick={onSearch}>
        <Search size={16} aria-hidden="true" /><span>Find an IP, network, country, service or playbook</span><kbd>Ctrl K</kbd>
      </button>
      <div className="mast-status">
        {geoState === 'loading' && <span role="status"><span className="spinner" />Reading Shodan profiles</span>}
        {sampleMode
          ? <span className="sample-flag">Sample data <a href={location.pathname}>Use the database</a></span>
          : <span>Read from SQL <time dateTime={data.loadedAt}>{loaded.toLocaleString([], { hour: '2-digit', minute: '2-digit', ...(today ? {} : { month: 'short', day: 'numeric' }) })}</time></span>}
        <button className="icon-button" onClick={refresh} disabled={refreshing} title="Read SQL again" aria-label="Refresh data">
          <RefreshCw size={16} className={refreshing ? 'spin' : ''} />
        </button>
      </div>
    </header>
  );
}

function FilterBar({ active }: { active: boolean }) {
  const { data, filters, mask, matchCount, setFilters, clear, view } = useStore();
  const requests = useMemo(() => {
    const totals = requestsIn(data, filters.days);
    let sum = 0;
    for (let i = 0; i < mask.length; i++) if (mask[i]) sum += totals[i];
    return sum;
  }, [data, filters.days, mask]);

  const chips: { key: string; label: ReactNode; remove: () => void }[] = [];
  const drop = <K extends 'families' | 'asked' | 'countries' | 'services'>(key: K, value: (typeof filters)[K][number]) => () =>
    setFilters((f) => ({ ...f, [key]: (f[key] as unknown[]).filter((x) => x !== value) }));
  filters.families.forEach((f) => chips.push({ key: `fam${f}`, label: <><FamilyDot family={f} />Mostly {FAMILIES[f]}</>, remove: drop('families', f) }));
  filters.asked.forEach((f) => chips.push({ key: `ask${f}`, label: <><FamilyDot family={f} />Asked for {FAMILIES[f]}</>, remove: drop('asked', f) }));
  filters.countries.forEach((c) => chips.push({ key: `cc${c}`, label: c === 'Unknown' ? 'No known country' : c, remove: drop('countries', c) }));
  filters.services.forEach((s) => chips.push({ key: `svc${s}`, label: s === NO_SERVICES ? 'No open ports seen' : <>Exposes <code>{s}</code></>, remove: drop('services', s) }));
  if (filters.fingerprint) {
    chips.push({ key: 'fp', label: <>Playbook <code>{data.campaigns.get(filters.fingerprint)?.label ?? 'not in this capture'}</code></>, remove: () => clear('fingerprint') });
  }
  if (filters.days) chips.push({ key: 'days', label: fmtRange(...filters.days), remove: () => clear('days') });
  if (filters.minRequests > 1) chips.push({ key: 'min', label: `${fmt.int(filters.minRequests)} or more requests`, remove: () => clear('minRequests') });
  if (filters.cveOnly) chips.push({ key: 'cve', label: 'Reported CVEs', remove: () => clear('cveOnly') });
  if (filters.selection) chips.push({ key: 'sel', label: `${fmt.int(filters.selection.length)} picked sources`, remove: () => clear('selection') });
  if (filters.query) chips.push({ key: 'q', label: <>Matches “{filters.query}”</>, remove: () => clear('query') });

  if (!active) {
    return (
      <div className="filter-bar" role="region" aria-label="Filters">
        <span className="filter-note">This view covers every stored record{isFiltered(filters) ? '. Your filters are kept for the other views.' : '.'}</span>
      </div>
    );
  }
  return (
    <div className="filter-bar" role="region" aria-label="Filters">
      <p className="tally" aria-live="polite">
        {view === 'overview' && !isFiltered(filters) ? 'Select anything here to filter every view by it.' : <>
        <strong>{fmt.int(matchCount)}</strong>{matchCount !== data.sources.length && <> of {fmt.int(data.sources.length)}</>} sources, <strong>{fmt.int(requests)}</strong> requests
        </>}
      </p>
      <div className="chips">
        {chips.map((c) => (
          <button key={c.key} className="chip" onClick={c.remove} title="Remove this filter">
            <bdi>{c.label}</bdi><span aria-hidden="true">✕</span><span className="sr-only">Remove filter</span>
          </button>
        ))}
        {isFiltered(filters) && <button className="link" onClick={() => clear()}>Clear all</button>}
      </div>
      <div className="quick-filters">
        <label><input type="checkbox" checked={filters.cveOnly} onChange={(e) => setFilters((f) => ({ ...f, cveOnly: e.target.checked }))} />Reported CVEs</label>
        <label>
          <span>Min. requests</span>
          <select value={filters.minRequests} onChange={(e) => setFilters((f) => ({ ...f, minRequests: Number(e.target.value) }))}>
            {[...new Set([1, 2, 5, 10, 50, 100, 1000, filters.minRequests])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{fmt.int(n)}</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}

function Splash({ state }: { state: LoadState }) {
  return (
    <div className="splash">
      <Mark />
      {state.kind === 'error' ? (
        <div role="alert">
          <h1>Swarm can’t read the capture</h1>
          <p>{state.message}</p>
          <p>Start Mockaco.Analytics, check its database connection, then try again.</p>
          <div className="splash-actions">
            <button className="button primary" onClick={() => location.reload()}>Try again</button>
            <a className="button" href="?sample">Open the sample capture</a>
          </div>
        </div>
      ) : (
        <div role="status"><h1>Swarm</h1><p>Reading the capture. A large one can take a minute the first time.</p></div>
      )}
    </div>
  );
}

