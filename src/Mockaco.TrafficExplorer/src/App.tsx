import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    Activity, Aperture, ArrowUpRight, Braces, CalendarDays, ChevronDown, CircleHelp,
    Globe2, Layers3, RefreshCw, Route, Waypoints
} from "lucide-react";
import { atlas, dateLabel, Dialog, isoDay, number, sampleMode, timeOfDay } from "./display";
import { clock, DAY, terrain, type Capture, type Range, type Terrain } from "./model";
import { loadTraffic, type Period } from "./traffic";
import { TerrainPanel } from "./Terrain";
import { Evidence } from "./Evidence";

interface Result { period: Period; capture: Capture }

function Masthead({ result, busy, refresh }: { result?: Result; busy: boolean; refresh: () => void }) {
    const [help, setHelp] = useState(false);
    const loaded = result?.capture.loadedAt;
    return (
        <header className="masthead">
            <div className="frame mast-inner">
                <a className="brand" href={sampleMode ? "?sample" : "./"}>
                    <img alt="" src={`${import.meta.env.BASE_URL}mark.svg`} width="39" height="39" />Mockaco
                </a>
                <nav aria-label="Analytics views">
                    <a aria-current="page" href="#traffic"><Activity />Traffic explorer</a>
                    <a href={`${atlas}/?view=behavior`}><Waypoints />Behavior atlas</a>
                    <a href={`${atlas}/?view=intelligence`}><Layers3 />Intelligence</a>
                </nav>
                <div className="tools">
                    {sampleMode ? <a className="sample-link" href="./">Sample data <span>Exit</span></a> :
                        <span className={`status ${busy ? "busy" : loaded ? "ready" : ""}`} role="status">
                            <i />{busy ? "Loading traffic" : loaded ?
                                <>SQL snapshot <time dateTime={loaded} title={loaded}>{timeOfDay(Date.parse(loaded))} UTC</time></>
                                : "Not connected"}
                        </span>}
                    <button className="icon-button" aria-label="Refresh traffic" title="Reload this date range"
                        disabled={busy} onClick={refresh}><RefreshCw className={busy ? "spinning" : ""} /></button>
                    <button className="icon-button" aria-label="How to read this view" title="How to read this view"
                        onClick={() => setHelp(true)}><CircleHelp /></button>
                </div>
            </div>
            {help && <Dialog title="Reading the traffic" close={() => setHelp(false)}>
                <div className="guide">
                    <h3>Is it one busy IP or a crowd?</h3>
                    <p>Switch from requests to sources. An IP counts once per time bin and once in the family total.
                        The same IP can visit several families. The share next to each total uses all traffic or all known sources in view.</p>
                    <h3>Read across a ridge</h3>
                    <p>Each row groups paths by the rules in Behavior Atlas. The dot marks the highest bin.
                        A shared log scale makes small bursts visible. Switch it off for a linear scale.</p>
                    <p>Point or tap to inspect. Drag across the plot to zoom. With the plot in focus, use the arrow keys
                        to move between times and families. Enter zooms to a bin. Escape resets the zoom.</p>
                    <h3>Follow a request</h3>
                    <p>Select a family name to filter the lists below. A route pairs the HTTP method with the exact path,
                        without the query string. Open any row for its breakdown.</p>
                    <h3>Time and scope</h3>
                    <p>Dates use the database clock. Presets end on the last day with a request.
                        Refresh reads stored traffic, not live hosts. The other atlas views have their own date ranges.</p>
                    <a href={sampleMode ? "./" : "?sample"}>{sampleMode ? "Return to SQL data" : "Explore a sample capture"} <ArrowUpRight /></a>
                </div>
            </Dialog>}
        </header>
    );
}

function Statistics({ plot }: { plot?: Terrain }) {
    const totals = [
        ["requests", "Requests", plot?.requests, Activity],
        ["sources", "Source IPs", plot?.sources, Globe2],
        ["routes", "Routes", plot?.routes, Route],
        ["methods", "Methods", plot?.methods.length, Braces]
    ] as const;
    return <dl className="stats" aria-label="Totals for the visible time range">
        {totals.map(([id, label, count, Icon]) => (
            <div key={id}>
                <dt><Icon size={15} />{label}</dt>
                <dd data-stat={id}>{count === undefined ? "\u2014" : number(count)}</dd>
            </div>
        ))}
    </dl>;
}

function Dates({ result, load }: { result?: Result; load: (period: Period) => void }) {
    const [draft, setDraft] = useState<{ from: string; through: string }>();
    const range = result?.capture.range;
    const hasDates = range && range.end > range.start;
    const selected = result && "days" in result.period ? result.period.days : undefined;
    return <div className="date-controls">
        <div className="segmented presets" role="group" aria-label="Capture days">
            {([1, 7, 30, 90, null] as const).map(days => (
                <button key={days ?? "all"} aria-pressed={days === selected}
                    title={days ? `Last ${days} capture ${days === 1 ? "day" : "days"}` : "All time"}
                    onClick={() => load({ days })}>{days ? `${days}D` : "All"}</button>
            ))}
        </div>
        <button className="calendar" aria-haspopup="dialog" aria-label="Choose dates"
            title="Choose dates on the database clock" onClick={() => setDraft({
                from: hasDates ? isoDay(range.start) : "", through: hasDates ? isoDay(range.end - 1) : ""
            })}>
            <CalendarDays />{hasDates ? dateLabel(range) : "Choose dates"}<ChevronDown size={15} />
        </button>
        {draft && <Dialog title="Choose dates" close={() => setDraft(undefined)}>
            <form className="date-form" onSubmit={event => {
                event.preventDefault();
                const { from, through } = draft;
                const before = through === "9999-12-31" ? "" : isoDay(clock(through + "T00:00:00") + DAY);
                setDraft(undefined);
                load({ from, before });
            }}>
                <p>Include both days, using the database clock.</p>
                <div>
                    <label>From<input type="date" name="from" min="1753-01-01" max="9999-12-31" required
                        value={draft.from} onChange={event => setDraft({ ...draft, from: event.target.value })} /></label>
                    <label>Through<input type="date" name="through" min={draft.from || "1753-01-01"} max="9999-12-31" required
                        value={draft.through} onChange={event => setDraft({ ...draft, through: event.target.value })} /></label>
                </div>
                <button className="primary">Apply dates</button>
            </form>
        </Dialog>}
    </div>;
}

export function App() {
    const owner = useRef<AbortController | null>(null);
    const [result, setResult] = useState<Result>();
    const [busy, setBusy] = useState(true);
    const [failure, setFailure] = useState<{ message: string; period: Period }>();
    const [zoom, setZoom] = useState<Range>();
    const [family, setFamily] = useState<string>();
    const plot = useMemo(() => result && terrain(result.capture, zoom), [result, zoom]);

    const load = useCallback(async (period: Period) => {
        owner.current?.abort();
        const request = new AbortController();
        owner.current = request;
        setBusy(true);
        setFailure(undefined);
        try {
            const capture = await loadTraffic(period, sampleMode, request.signal);
            if (request.signal.aborted) return;
            setResult({ period, capture });
            setZoom(undefined);
            setFamily(undefined);
        } catch (error) {
            if (!request.signal.aborted)
                setFailure({ message: error instanceof Error ? error.message : String(error), period });
        } finally {
            if (!request.signal.aborted) setBusy(false);
        }
    }, []);

    useEffect(() => {
        load({ days: 30 });
        return () => owner.current?.abort();
    }, [load]);

    return <>
        <a className="skip" href="#results">Skip to routes and sources</a>
        <Masthead result={result} busy={busy} refresh={() => load(result?.period ?? { days: 30 })} />
        <main className="frame" id="traffic">
            <div className="overview">
                <Statistics plot={plot} />
                <Dates result={result} load={load} />
            </div>
            {failure && <div role="alert" className="load-error">
                <p>{failure.message}{result && " The previous range is still shown."}</p>
                <button onClick={() => load(failure.period)}>Try again</button>
                {!sampleMode && <a href="?sample">Open sample</a>}
            </div>}
            {!result && busy && <div className="panel message" role="status">
                <Aperture className="spinning" /><h1>Reading captured requests&hellip;</h1>
            </div>}
            {result && plot && (result.capture.hours.length ? <>
                <TerrainPanel plot={plot} family={family} zoomed={!!zoom} onZoom={setZoom}
                    onFamily={name => setFamily(name === family ? undefined : name)} />
                <Evidence key={result.capture.loadedAt} capture={result.capture} plot={plot} busy={busy}
                    family={family} clearFamily={() => setFamily(undefined)} />
            </> : <div className="panel message">
                <CalendarDays /><h1>No requests in this range</h1>
                <p>Pick other dates or load the full capture.</p>
                <button onClick={() => load({ days: null })}>Show all time</button>
                {!sampleMode && <a href="?sample">Open sample</a>}
            </div>)}
        </main>
    </>;
}
