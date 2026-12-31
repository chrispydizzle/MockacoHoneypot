import { useMemo, useState } from 'react';
import * as d3 from 'd3';
import { sankey, sankeyLinkHorizontal, type SankeyNode, type SankeyLink } from 'd3-sankey';
import { useStore } from '../store';
import { FAMILIES, FAMILY_COLORS } from '../theme';
import { fmt, flag } from '../format';
import { Segmented, Tooltip, useSize, Empty, ViewHead, type TipState } from '../components/common';
import { Matrix } from './Matrix';
import { countryOf, NO_SERVICES, toggle, UNKNOWN_COUNTRY, type Filters } from '../data';

type Column = 'country' | 'family' | 'service';
interface NodeDatum { id: string; column: Column; label: string; value?: number; key: string | number | null; cc?: string | null }
interface LinkDatum { source: string; target: string; value: number; family: number }
type N = SankeyNode<NodeDatum, LinkDatum>;
type L = SankeyLink<NodeDatum, LinkDatum>;

const TOP_COUNTRIES = 9;
const TOP_SERVICES = 11;
const OTHER = 'Other';

export function Flows() {
  const [shape, setShape] = useState<'flow' | 'matrix'>('flow');
  return (
    <div className={`view flows ${shape === 'matrix' ? 'scroll' : ''}`}>
      <ViewHead title="Flows" controls={<Segmented label="Show as" value={shape} onChange={setShape} options={[['flow', 'Diagram'], ['matrix', 'Matrix']]} />}>
        What sources asked for, set against what their own hosts leave open. Select anything to filter by it.
      </ViewHead>
      {shape === 'flow' ? <Diagram /> : <Matrix />}
    </div>
  );
}

/**
 * Where attackers come from -> what they asked the honeypot for -> what they themselves expose.
 * Link width is sources. A source exposing several services is split evenly across them, so every
 * column sums to the same number of sources.
 */
function Diagram() {
  const { data, mask, filters, setFilters, geoState } = useStore();
  const [ref, size] = useSize<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [hideUnknown, setHideUnknown] = useState(true);
  const [signalOnly, setSignalOnly] = useState(false);

  // Optional view-only exclusions; the hidden counts are reported under the chart.
  // Until Shodan locations arrive every host is "unknown", so only hide unknowns once geo is ready.
  const hidingUnknown = hideUnknown && geoState === 'ready';
  const keep = useMemo(() => {
    const k = new Uint8Array(mask.length);
    let unknown = 0, noise = 0;
    data.sources.forEach((s, i) => {
      if (!mask[i]) return;
      if (hidingUnknown && countryOf(s) === UNKNOWN_COUNTRY) { unknown++; return; }
      if (signalOnly && s.family >= 7) { noise++; return; }
      k[i] = 1;
    });
    return { mask: k, unknown, noise };
  }, [data, mask, hidingUnknown, signalOnly]);

  const graph = useMemo(() => {
    const mask = keep.mask;
    const countryCounts = new Map<string, number>();
    const serviceCounts = new Map<string, number>();
    data.sources.forEach((s, i) => {
      if (!mask[i]) return;
      countryCounts.set(countryOf(s), (countryCounts.get(countryOf(s)) ?? 0) + 1);
      for (const svc of s.services) serviceCounts.set(svc, (serviceCounts.get(svc) ?? 0) + 1 / s.services.length);
    });
    const topCountries = new Set([...countryCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, TOP_COUNTRIES).map(([k]) => k));
    const topServices = new Set([...serviceCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, TOP_SERVICES).map(([k]) => k));

    const nodes = new Map<string, NodeDatum>();
    const links = new Map<string, LinkDatum>();
    const node = (column: Column, label: string, key: NodeDatum['key'], cc?: string | null) => {
      const id = `${column}:${label}`;
      if (!nodes.has(id)) nodes.set(id, { id, column, label, key, cc });
      return id;
    };
    const link = (a: string, b: string, family: number, value: number) => {
      const id = `${a}>${b}>${family}`;
      const l = links.get(id);
      if (l) l.value += value;
      else links.set(id, { source: a, target: b, value, family });
    };

    data.sources.forEach((s, i) => {
      if (!mask[i]) return;
      const country = countryOf(s);
      const c = topCountries.has(country) ? node('country', country, country, s.geo?.cc) : node('country', OTHER, null);
      const f = node('family', FAMILIES[s.family], s.family);
      link(c, f, s.family, 1);
      const svcs = s.services.length ? s.services : [NO_SERVICES];
      for (const svc of svcs) {
        const t = svc === NO_SERVICES ? node('service', 'No open port seen', NO_SERVICES)
          : topServices.has(svc) ? node('service', svc, svc) : node('service', `${OTHER} services`, null);
        link(f, t, s.family, 1 / svcs.length);
      }
    });
    return { nodes: [...nodes.values()], links: [...links.values()] };
  }, [data, keep]);

  const layout = useMemo(() => {
    if (!size.width || !graph.links.length) return null;
    const columnOrder: Record<Column, number> = { country: 0, family: 1, service: 2 };
    const gen = sankey<NodeDatum, LinkDatum>()
      .nodeId((d) => d.id)
      .nodeAlign((n) => columnOrder[n.column])
      .nodeWidth(10)
      .nodePadding(9)
      .nodeSort((a, b) => {
        // "Other" buckets sink to the bottom of their column.
        const ao = a.key === null ? 1 : 0;
        const bo = b.key === null ? 1 : 0;
        return ao - bo || (b.value ?? 0) - (a.value ?? 0);
      })
      .extent([[150, 24], [size.width - 170, size.height - 16]]);
    return gen({ nodes: graph.nodes.map((d) => ({ ...d })), links: graph.links.map((d) => ({ ...d })) });
  }, [graph, size]);


  const isActive = (n: N): boolean => {
    if (n.key === null) return false;
    if (n.column === 'country') return filters.countries.includes(n.key as string);
    if (n.column === 'family') return filters.families.includes(n.key as number);
    return filters.services.includes(n.key as string);
  };

  const onNode = (n: N) => {
    if (n.key === null) return;
    setFilters((f): Filters => {
      if (n.column === 'country') return { ...f, countries: toggle(f.countries, n.key as string) };
      if (n.column === 'family') return { ...f, families: toggle(f.families, n.key as number) };
      return { ...f, services: toggle(f.services, n.key as string) };
    });
  };

  const linkPath = sankeyLinkHorizontal<NodeDatum, LinkDatum>();
  const touches = (l: L) => hover === null || (l.source as N).id === hover || (l.target as N).id === hover;
  const total = d3.sum(layout?.nodes.filter((n) => n.column === 'family') ?? [], (n) => n.value ?? 0);

  return (
    <>
      <div className="flow-columns"><span>Reported origin</span><span>Mostly asks for</span><span>Exposes</span></div>
      <div className="flows-chart" ref={ref}>
        {!graph.links.length && <Empty>No sources match the current filters.</Empty>}
        {layout && (
          <svg width={size.width} height={size.height} role="img" aria-label="Sankey diagram from origin country to requested path family to services exposed by the source">
            <g className="links">
              {layout.links.map((l, i) => (
                <path
                  key={i}
                  d={linkPath(l) ?? ''}
                  stroke={FAMILY_COLORS[l.family]}
                  strokeWidth={Math.max(1, l.width ?? 1)}
                  strokeOpacity={touches(l) ? 0.42 : 0.06}
                  fill="none"
                  onPointerMove={(e) => {
                    const rect = ref.current!.getBoundingClientRect();
                    setTip({
                      x: e.clientX - rect.left, y: e.clientY - rect.top,
                      content: <><div className="tip-title">{(l.source as N).label} to {(l.target as N).label}</div><div className="tip-row">{fmt.int(Math.round(l.value))} sources</div></>,
                    });
                  }}
                  onPointerLeave={() => setTip(null)}
                />
              ))}
            </g>
            <g className="nodes">
              {layout.nodes.map((n) => {
                const left = n.column === 'country';
                const h = (n.y1 ?? 0) - (n.y0 ?? 0);
                const color = n.column === 'family' ? FAMILY_COLORS[n.key as number] : isActive(n) ? 'var(--accent)' : '#a3967f';
                return (
                  <g
                    key={n.id}
                    className={`node ${n.key === null ? 'bucket' : ''} ${isActive(n) ? 'active' : ''}`}
                    onPointerEnter={() => setHover(n.id)}
                    onPointerLeave={() => setHover(null)}
                    onClick={() => onNode(n)}
                    role={n.key === null ? undefined : 'button'}
                    aria-pressed={n.key === null ? undefined : isActive(n)}
                    tabIndex={n.key === null ? undefined : 0}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onNode(n)}
                  >
                    <rect x={n.x0} y={n.y0} width={(n.x1 ?? 0) - (n.x0 ?? 0)} height={Math.max(1, h)} rx={2} fill={color} />
                    <text
                      x={left ? (n.x0 ?? 0) - 8 : (n.x1 ?? 0) + 8}
                      y={((n.y0 ?? 0) + (n.y1 ?? 0)) / 2}
                      dy="0.32em"
                      textAnchor={left ? 'end' : 'start'}
                    >
                      {n.cc ? `${flag(n.cc)} ` : ''}{n.label}
                      <tspan className="node-value" dx={6}>{fmt.pct((n.value ?? 0) / (total || 1))}</tspan>
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        )}
        <Tooltip tip={tip} />
      </div>
      <div className="flow-foot">
        <label className="check"><input type="checkbox" checked={hideUnknown} disabled={geoState !== 'ready'} onChange={(e) => setHideUnknown(e.target.checked)} />Hide unknown origins{geoState === 'loading' && ' (locations still loading)'}</label>
        <label className="check"><input type="checkbox" checked={signalOnly} onChange={(e) => setSignalOnly(e.target.checked)} />Hide discovery and other</label>
        <p className="hint">
          Width is the number of sources. A host with several services is split evenly between them.
          {keep.unknown > 0 && ` ${fmt.int(keep.unknown)} sources with no known origin are hidden.`}
          {keep.noise > 0 && ` ${fmt.int(keep.noise)} discovery and other sources are hidden.`}
        </p>
      </div>
    </>
  );
}
