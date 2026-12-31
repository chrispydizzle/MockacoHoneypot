import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
    ArrowDown, ArrowRight, ArrowUp, ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight,
    ChevronsLeft, ChevronsRight, ChevronsUpDown, Globe2, ListFilter, Route, Search, X
} from "lucide-react";
import {
    atlas, color, Dialog, FamilyIcon, number, sampleMode, share, shortDay, spanLabel, timeOfDay, timestamp
} from "./display";
import {
    filterHours, rank, type Capture, type Dimension, type Filters, type Group, type Sort, type Terrain
} from "./model";
import { Trace } from "./Terrain";

const PAGE_SIZE = 15;

function groupFamily(capture: Capture, group: Group) {
    const totals = new Map<string, number>();
    for (const hour of group.hours) {
        const family = capture.routes[hour.route].family;
        totals.set(family, (totals.get(family) ?? 0) + hour.requests);
    }
    return [...totals].sort(([a, n], [b, m]) => m - n || a.localeCompare(b))[0][0];
}

function Name({ capture, by, id }: { capture: Capture; by: Dimension; id: number }) {
    if (by === "source") return <bdi className="address">{capture.sources[id].ipAddress}</bdi>;
    const route = capture.routes[id];
    return <>
        <bdi className="verb" data-method={route.method} title={route.method}>{route.method}</bdi>
        <bdi className="path" title={route.target}>{route.target || "(empty target)"}</bdi>
    </>;
}

function Activity({ plot, group, family, small }: {
    plot: Terrain; group: Group; family: string; small?: boolean;
}) {
    const bins = Array<number>(plot.count).fill(0);
    for (const hour of group.hours) bins[Math.floor((hour.first - plot.range.start) / plot.step)] += hour.requests;
    return <div className="activity" style={{ color: color(family) }}>
        <Trace small={small} values={bins} max={Math.max(...bins)} log />
    </div>;
}

function Inspector({ capture, plot, by, group, close, pivot }: {
    capture: Capture; plot: Terrain; by: Dimension; group: Group; close: () => void; pivot: () => void;
}) {
    const family = groupFamily(capture, group);
    const route = by === "route";
    const other = route ? "source" : "route";
    const peers = rank(group.hours, other, "requests");
    const unknown = group.requests - peers.reduce((sum, row) => sum + row.requests, 0);
    return <Dialog title={route ? "Route details" : "Source details"} close={close} drawer>
        <div className="inspector">
            <h3><Name capture={capture} by={by} id={group.id} /></h3>
            <p className="family"><FamilyIcon name={family} />{!route && "Top family: "}{family}</p>
            <dl className="stats">
                <div><dt>Requests</dt><dd>{number(group.requests)}</dd></div>
                <div><dt>{route ? "Source IPs" : "Routes"}</dt><dd>{number(group.peers)}</dd></div>
            </dl>
            <section className="inspection-plot">
                <h4>Requests in view</h4>
                <p>{spanLabel(plot.range)}</p>
                <Activity plot={plot} group={group} family={family} />
                <dl>
                    <div><dt>First seen</dt><dd>{timestamp(group.first)}</dd></div>
                    <div><dt>Last seen</dt><dd>{timestamp(group.last)}</dd></div>
                </dl>
            </section>
            <section className="peers">
                <h4>{route ? "Top sources" : "Top routes"}</h4>
                {peers.slice(0, 6).map(peer => <div key={peer.id}>
                    <div className="peer-label">
                        <Name capture={capture} by={other} id={peer.id} />
                        <strong>{number(peer.requests)}</strong><span>{share(peer.requests, group.requests)}</span>
                    </div>
                    <div className="share-bar"><i style={{ width: `${100 * peer.requests / group.requests}%`,
                        backgroundColor: color(groupFamily(capture, peer)) }} /></div>
                </div>)}
                {!!unknown && <p>{number(unknown)} requests have no known source.</p>}
                {peers.length > 0 && <button className="primary" onClick={pivot} aria-label={`Show matching ${other}s`}>
                    Show {number(peers.length)} matching {other}{peers.length !== 1 && "s"} <ArrowRight />
                </button>}
                {!route && !sampleMode && <a className="dossier-link" target="_blank" rel="noopener noreferrer"
                    href={`${atlas}/?view=intelligence&host=${encodeURIComponent(capture.sources[group.id].hostId)}&panel=traffic`}>
                    Open all-time host dossier <ArrowUpRight />
                </a>}
            </section>
        </div>
    </Dialog>;
}

export function Evidence({ capture, plot, family, clearFamily, busy }: {
    capture: Capture; plot: Terrain; family?: string; clearFamily: () => void; busy: boolean;
}) {
    const [by, setBy] = useState<Dimension>("route");
    const [sort, setSort] = useState<{ key: Sort; descending: boolean }>({ key: "requests", descending: true });
    const [filters, setFilters] = useState<Filters>({});
    const [page, setPage] = useState(0);
    const [reading, setReading] = useState<Group>();
    const section = useRef<HTMLElement>(null);
    const deferred = useDeferredValue(filters);
    const hours = useMemo(() => filterHours(capture, plot.hours, { ...deferred, family }),
        [capture, plot, deferred, family]);
    const rows = useMemo(() => rank(hours, by, sort.key, sort.descending), [hours, by, sort]);
    const totals = useMemo(() => {
        const routes = new Set<number>(), sources = new Set<number>();
        let unknown = 0;
        for (const hour of hours) {
            routes.add(hour.route);
            if (hour.source === null) unknown += hour.requests;
            else sources.add(hour.source);
        }
        return { route: routes.size, source: sources.size, unknown };
    }, [hours]);
    useEffect(() => { setPage(0); }, [rows]);
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    const start = Math.min(page, pages - 1) * PAGE_SIZE;
    const hasFilters = family || filters.method || filters.query || filters.source !== undefined || filters.route !== undefined;
    const route = by === "route";

    function clear() {
        setFilters({});
        clearFamily();
    }

    function changePage(next: number) {
        setPage(next);
        section.current?.scrollIntoView({ block: "start" });
    }

    function order(key: Sort, label: string, className?: string) {
        const selected = sort.key === key;
        const Icon = !selected ? ChevronsUpDown : sort.descending ? ArrowDown : ArrowUp;
        return <th className={className} scope="col" aria-sort={!selected ? "none" : sort.descending ? "descending" : "ascending"}>
            <button onClick={() => setSort({ key, descending: !selected || !sort.descending })}>{label}<Icon size={13} /></button>
        </th>;
    }

    return <section className="panel evidence" ref={section} id="results" aria-label="Routes and sources" tabIndex={-1}>
        <div className="panel-head">
            <div className="evidence-tabs" role="group" aria-label="Group results by">
                <button onClick={() => setBy("route")} aria-pressed={route}><Route />Routes <span>{number(totals.route)}</span></button>
                <button onClick={() => setBy("source")} aria-pressed={!route}><Globe2 />Sources <span>{number(totals.source)}</span></button>
            </div>
            <div className="filters">
                <label className="search">
                    <Search size={17} /><input type="search" aria-label="Filter paths or IPs" placeholder="Filter paths or IPs"
                        value={filters.query ?? ""} onChange={event => setFilters({ ...filters, query: event.target.value })} />
                </label>
                <label className="method">
                    <ListFilter size={17} />
                    <select aria-label="HTTP method" value={filters.method ?? ""}
                        onChange={event => setFilters({ ...filters, method: event.target.value })}>
                        <option value="">All methods</option>
                        {filters.method && !plot.methods.includes(filters.method) && <option>{filters.method}</option>}
                        {plot.methods.map(method => <option key={method}>{method}</option>)}
                    </select>
                    <ChevronDown size={15} />
                </label>
            </div>
        </div>
        {hasFilters && <div className="filter-bar">
            {family && <button className="chip" onClick={clearFamily} aria-label={`Remove ${family} filter`}>
                <FamilyIcon name={family} />{family}<X size={14} /></button>}
            {(["route", "source"] as const).map(key => {
                const id = filters[key];
                return id === undefined ? null : <button className="chip" key={key} aria-label={`Remove ${key} filter`}
                    onClick={() => setFilters({ ...filters, [key]: undefined })}>
                    <Name capture={capture} by={key} id={id} /><X size={14} /></button>;
            })}
            <button className="clear" onClick={clear}>Clear filters</button>
        </div>}
        {totals.unknown > 0 && <p className="unknown">{number(totals.unknown)} requests count toward routes but have no known source.</p>}
        <table aria-label={route ? "Matching routes" : "Matching sources"} aria-busy={deferred !== filters || busy}>
            <thead><tr>
                <th scope="col" className="identity-col">{route ? "Method & path" : "Source IP"}</th>
                <th scope="col" className="family-col">{route ? "Path family" : "Top family"}</th>
                <th scope="col" className="activity-col" title="Requests on a log scale, relative to this row's peak">Activity</th>
                {order("requests", "Requests")}
                {order("peers", route ? "Sources" : "Routes")}
                {order("last", "Last seen", "time-col")}
                <th className="arrow-col" aria-label="Details" />
            </tr></thead>
            <tbody>
                {rows.slice(start, start + PAGE_SIZE).map(group => {
                    const name = groupFamily(capture, group);
                    return <tr key={group.id} onClick={() => { if (!busy) setReading(group); }}>
                        <th scope="row"><button disabled={busy}>
                            <Name capture={capture} by={by} id={group.id} />
                        </button></th>
                        <td className="family-col"><span className="family"><i style={{ background: color(name) }} />{name}</span></td>
                        <td className="activity-col"><Activity plot={plot} group={group} family={name} small /></td>
                        <td>{number(group.requests)}</td>
                        <td>{number(group.peers)}</td>
                        <td className="time-col" title={timestamp(group.last)}>{shortDay(group.last)} <span>{timeOfDay(group.last)}</span></td>
                        <td className="arrow-col"><ChevronRight size={16} /></td>
                    </tr>;
                })}
            </tbody>
        </table>
        {!rows.length && <p className="no-data" role="status">No matching {by}s. {hasFilters ?
            "Clear filters or try another search." : "Try a wider time range."}</p>}
        {!!rows.length && <div className="pagination">
            <span role="status">{number(start + 1)}&ndash;{number(Math.min(rows.length, start + PAGE_SIZE))} of {number(rows.length)} {by}{rows.length !== 1 && "s"}</span>
            <div>
                <button aria-label="First page" disabled={page === 0} onClick={() => changePage(0)}><ChevronsLeft /></button>
                <button aria-label="Previous page" disabled={page === 0} onClick={() => changePage(page - 1)}><ChevronLeft /></button>
                <span>{number(page + 1)} / {number(pages)}</span>
                <button aria-label="Next page" disabled={page >= pages - 1} onClick={() => changePage(page + 1)}><ChevronRight /></button>
                <button aria-label="Last page" disabled={page >= pages - 1} onClick={() => changePage(pages - 1)}><ChevronsRight /></button>
            </div>
        </div>}
        {reading && <Inspector by={by} group={reading} plot={plot} capture={capture} close={() => setReading(undefined)}
            pivot={() => {
                setFilters({ ...filters, [by]: reading.id });
                setBy(route ? "source" : "route");
                setReading(undefined);
                section.current?.scrollIntoView({ block: "start" });
            }} />}
    </section>;
}
