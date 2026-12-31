import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { api, type ActivityGrid, type GeoGrid, type SimilarSource, type Snapshot } from './api';
import {
  buildDataset, computeMask, EMPTY_FILTERS, formatHash, parseHash,
  type Dataset, type Dimension, type Filters, type Location, type View,
} from './data';

interface Store {
  data: Dataset;
  filters: Filters;
  mask: Uint8Array;
  matchCount: number;
  view: View;
  source: number | null;
  inventory: string | null;
  neighbors: SimilarSource[];
  geoState: 'loading' | 'ready' | 'error';
  /** Goes up on every refresh, so views that read their own endpoint know to read it again. */
  tick: number;
  refreshing: boolean;
  refreshError: string | null;
  setView: (v: View) => void;
  setFilters: (update: (f: Filters) => Filters) => void;
  clear: (dimension?: Dimension) => void;
  openSource: (id: number | null) => void;
  setNeighbors: (n: SimilarSource[]) => void;
  setInventory: (query: string | null) => void;
  /** Opens the full host inventory with a search already filled in. */
  searchInventory: (query: string) => void;
  maskExcept: (...d: Dimension[]) => Uint8Array;
  refresh: () => void;
}

/** The server keeps the snapshot until someone refreshes, but renews activity every few minutes. */
const STALE_MS = 15 * 60_000;

const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore outside StoreProvider');
  return store;
}

export type LoadState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; data: Dataset };

export function StoreProvider({ children, fallback }: { children: ReactNode; fallback: (s: LoadState) => ReactNode }) {
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' });
  const [place, setPlace] = useState<Location>(() => parseHash(location.hash));
  const [neighbors, setNeighbors] = useState<SimilarSource[]>([]);
  const [geoState, setGeoState] = useState<Store['geoState']>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const lastGeo = useRef<GeoGrid | null>(null);
  const owner = useRef<AbortController | null>(null);

  const fetchAll = useCallback(async (refresh: boolean) => {
    owner.current?.abort();
    const controller = new AbortController();
    owner.current = controller;
    const { signal } = controller;
    setRefreshing(refresh);
    setRefreshError(null);
    setGeoState((s) => (s === 'ready' ? s : 'loading'));
    let base: [Snapshot, ActivityGrid];
    try {
      base = await Promise.all([api.snapshot(refresh, signal), api.activity(refresh, signal)]);
    } catch (error) {
      if (signal.aborted) return;
      const message = (error as Error).message;
      setRefreshing(false);
      setRefreshError(message);
      setLoad((s) => (s.kind === 'ready' ? s : { kind: 'error', message }));
      return;
    }
    if (signal.aborted) return;
    setLoad({ kind: 'ready', data: buildDataset(...base, lastGeo.current) });
    if (refresh) setTick((n) => n + 1);
    // An old snapshot would leave recent sources out. Show it, then replace it with a fresh one.
    if (!refresh && Date.parse(base[1].loadedAt) - Date.parse(base[0].loadedAt) > STALE_MS) {
      setRefreshing(true);
      try {
        base = [await api.snapshot(true, signal), base[1]];
        if (signal.aborted) return;
        setLoad({ kind: 'ready', data: buildDataset(...base, lastGeo.current) });
      } catch (error) {
        if (signal.aborted) return;
        setRefreshError((error as Error).message);
      }
    }
    // Geo parses every stored Shodan profile. It arrives later and fills in the same dataset.
    try {
      const geo = await api.geo(refresh, signal);
      if (signal.aborted) return;
      lastGeo.current = geo;
      setLoad({ kind: 'ready', data: buildDataset(...base, geo) });
      setGeoState('ready');
    } catch {
      if (!signal.aborted) setGeoState((s) => (s === 'ready' ? s : 'error'));
    }
    if (!signal.aborted) setRefreshing(false);
  }, []);

  useEffect(() => {
    fetchAll(false);
    return () => owner.current?.abort();
  }, [fetchAll]);

  // The address always describes the current view. A change of view is a step Back can undo.
  const lastView = useRef(place.view);
  useEffect(() => {
    const next = formatHash(place);
    if (next !== location.hash.slice(1)) {
      const url = `${location.pathname}${location.search}${next ? `#${next}` : ''}`;
      if (place.view === lastView.current) history.replaceState(null, '', url);
      else history.pushState(null, '', url);
    }
    lastView.current = place.view;
  }, [place]);

  useEffect(() => {
    const follow = () => {
      const next = parseHash(location.hash);
      lastView.current = next.view;
      setPlace((p) => ({ ...next, filters: { ...next.filters, selection: p.filters.selection } }));
    };
    window.addEventListener('hashchange', follow);
    window.addEventListener('popstate', follow);
    return () => {
      window.removeEventListener('hashchange', follow);
      window.removeEventListener('popstate', follow);
    };
  }, []);

  const data = load.kind === 'ready' ? load.data : null;
  const { filters, view, source, inventory } = place;
  const mask = useMemo(() => (data ? computeMask(data, filters) : new Uint8Array()), [data, filters]);
  const matchCount = useMemo(() => mask.reduce((a, b) => a + b, 0), [mask]);

  const maskExcept = useMemo(() => {
    const cache = new Map<string, Uint8Array>();
    return (...except: Dimension[]) => {
      if (!data) return new Uint8Array();
      const key = except.join();
      let m = cache.get(key);
      if (!m) cache.set(key, (m = computeMask(data, filters, ...except)));
      return m;
    };
  }, [data, filters]);

  const actions = useMemo(() => ({
    setView: (v: View) => setPlace((p) => ({ ...p, view: v })),
    setFilters: (update: (f: Filters) => Filters) => setPlace((p) => ({ ...p, filters: update(p.filters) })),
    clear: (dimension?: Dimension) => setPlace((p) => ({
      ...p, filters: dimension ? { ...p.filters, [dimension]: EMPTY_FILTERS[dimension] } : EMPTY_FILTERS,
    })),
    openSource: (id: number | null) => {
      setNeighbors([]);
      setPlace((p) => ({ ...p, source: id }));
    },
    setInventory: (query: string | null) => setPlace((p) => ({ ...p, inventory: query })),
    searchInventory: (query: string) => setPlace((p) => ({ ...p, view: 'hosts', inventory: query, source: null })),
  }), []);
  const refresh = useCallback(() => { fetchAll(true); }, [fetchAll]);

  if (!data) return <>{fallback(load)}</>;
  return (
    <StoreContext.Provider value={{
      data, filters, mask, matchCount, view, source, inventory, neighbors, geoState, tick, refreshing, refreshError,
      setNeighbors, maskExcept, refresh, ...actions,
    }}>
      {children}
    </StoreContext.Provider>
  );
}

export interface Resource<T> { data: T | null; loading: boolean; error: string | null; reload: () => void }

const kept = new Map<string, { tick: number; data: unknown }>();

/**
 * Reads one endpoint for a view. The last good answer stays up while a new one loads or if it fails, and
 * a late answer never replaces a newer one. `keep` remembers the answer between visits until a refresh.
 */
export function useResource<T>(key: string | null, load: (refresh: boolean, signal: AbortSignal) => Promise<T>, options: { keep?: boolean; delay?: number } = {}): Resource<T> {
  const { tick } = useStore();
  const { keep = false, delay = 0 } = options;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<Omit<Resource<T>, 'reload'>>({ data: null, loading: key !== null, error: null });
  const loader = useRef(load);
  loader.current = load;

  useEffect(() => {
    if (key === null) return;
    const hit = keep ? kept.get(key) : undefined;
    if (hit && hit.tick === tick) {
      setState({ data: hit.data as T, loading: false, error: null });
      return;
    }
    const controller = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    const timer = setTimeout(() => {
      loader.current(tick > 0, controller.signal).then(
        (data) => {
          if (controller.signal.aborted) return;
          if (keep) kept.set(key, { tick, data });
          setState({ data, loading: false, error: null });
        },
        (error: Error) => {
          if (!controller.signal.aborted) setState((s) => ({ ...s, loading: false, error: error.message }));
        },
      );
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, tick, attempt, keep, delay]);

  return { ...state, reload: useCallback(() => setAttempt((n) => n + 1), []) };
}
