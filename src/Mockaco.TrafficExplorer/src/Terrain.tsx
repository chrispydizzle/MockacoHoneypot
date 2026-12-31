import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ChartNoAxesCombined, Grid3x3, Mountain, MousePointer2, RotateCcw } from "lucide-react";
import { color, FamilyIcon, number, share, shortDay, spanLabel, stepLabel, timeOfDay } from "./display";
import { DAY, zoom, type Range, type Terrain } from "./model";

type Metric = "requests" | "sources";
type View = "ridges" | "heatmap";

// Anchor the curve at each bin centre. Control points stay between adjacent values.
function ridge(values: number[]) {
    let path = `M0 ${values[0]} H5`;
    for (let i = 1; i < values.length; i++) {
        const x = i * 10;
        path += `C${x - 1} ${values[i - 1]} ${x + 1} ${values[i]} ${x + 5} ${values[i]}`;
    }
    return `${path} H${values.length * 10}`;
}

export function Trace({ values, max, log, heatmap, small }: {
    values: number[]; max: number; log: boolean; heatmap?: boolean; small?: boolean;
}) {
    const id = useId();
    const width = values.length * 10;
    const heights = values.map(value => log ? Math.log1p(value) / Math.log1p(max) : value / max);
    const box = `0 0 ${width} 42`;
    if (heatmap) {
        return <svg className="trace" viewBox={box} preserveAspectRatio="none" aria-hidden="true">
            {heights.map((value, i) => <rect key={i} x={i * 10 + 0.5} y="4" width="9" height="34" rx="1"
                fill="currentColor" opacity={value ? 0.14 + value * 0.86 : 0.045} />)}
        </svg>;
    }
    const y = heights.map(value => Math.round((40 - value * 35) * 10) / 10);
    const path = ridge(y);
    const peak = values.indexOf(Math.max(...values));
    return <span className="trace" aria-hidden="true">
        <svg viewBox={box} preserveAspectRatio="none">
            <defs>
                <linearGradient id={id} x1="0" x2="0" y1="0" y2="100%">
                    <stop stopColor="currentColor" stopOpacity=".55" />
                    <stop offset="1" stopColor="currentColor" stopOpacity=".045" />
                </linearGradient>
            </defs>
            <path d={`${path} V40 H0Z`} fill={`url(#${id})`} />
            <g fill="none" stroke="currentColor" strokeLinejoin="round">
                {!small && [0.44, 0.72].map(scale => <path key={scale} d={path} opacity=".22" strokeWidth=".85"
                    transform={`translate(0 ${40 * (1 - scale)}) scale(1 ${scale})`} vectorEffect="non-scaling-stroke" />)}
                <path d={path} strokeWidth={small ? 1.35 : 1.65} vectorEffect="non-scaling-stroke" />
            </g>
        </svg>
        {!small && values[peak] > 0 && <i className="peak" style={{
            left: `${100 * (peak + 0.5) / values.length}%`, top: `${100 * y[peak] / 42}%`
        }} />}
    </span>;
}

function Ticks({ plot, width }: { plot: Terrain; width: number }) {
    const span = plot.range.end - plot.range.start;
    const showHours = span <= DAY || (span <= 3 * DAY && width >= 240);
    const stride = showHours ? 1 : Math.max(1, DAY / plot.step);
    const last = Math.floor((plot.count - 1) / stride);
    const gap = showHours && span > DAY ? 120 : 88;
    const slots = Math.min(last + 1, Math.max(2, Math.floor(width / gap) + 1));
    return Array.from({ length: slots }, (_, i) => {
        const bin = slots === 1 ? 0 : Math.round(i * last / (slots - 1)) * stride;
        const time = plot.range.start + bin * plot.step;
        let label = shortDay(time);
        if (span <= DAY) label = timeOfDay(time);
        else if (showHours) label += ` ${timeOfDay(time)}`;
        else if (span / slots >= 31 * DAY) label = new Date(time).toLocaleDateString("en-US", {
            month: "short", year: "numeric", timeZone: "UTC"
        });
        return <span className="tick" key={bin} style={{ left: `${bin / plot.count * 100}%` }}>
            <span>{label}</span>
        </span>;
    });
}

type Position = { bin: number; row: number };
type Zoom = (range?: Range) => void;

function TimeCursor({ plot, onZoom }: { plot: Terrain; onZoom: Zoom }) {
    const track = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);
    const [cursor, setCursor] = useState<Position>();
    const [drag, setDrag] = useState<{ bin: number; x: number }>();
    useEffect(() => {
        const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
        observer.observe(track.current!);
        return () => observer.disconnect();
    }, []);

    const { count, families } = plot;
    const bin = Math.min(cursor?.bin ?? 0, count - 1);
    const row = Math.min(cursor?.row ?? 0, families.length - 1);
    const current = families[row];
    const values = current.bins[bin];
    const time = spanLabel(zoom(plot, bin, bin));
    const x = (bin + 0.5) / count * 100;
    const y = (row + 0.5) / families.length * 100;

    function locate(event: PointerEvent<HTMLDivElement>) {
        const rect = event.currentTarget.getBoundingClientRect();
        return {
            bin: Math.max(0, Math.min(count - 1, Math.floor((event.clientX - rect.left) / rect.width * count))),
            row: Math.max(0, Math.min(families.length - 1, Math.floor((event.clientY - rect.top) / rect.height * families.length)))
        };
    }

    function keyDown(event: KeyboardEvent) {
        switch (event.key) {
            case "ArrowLeft": setCursor({ bin: Math.max(0, bin - 1), row }); break;
            case "ArrowRight": setCursor({ bin: Math.min(count - 1, bin + 1), row }); break;
            case "ArrowUp": setCursor({ bin, row: Math.max(0, row - 1) }); break;
            case "ArrowDown": setCursor({ bin, row: Math.min(families.length - 1, row + 1) }); break;
            case "Home": setCursor({ bin: 0, row }); break;
            case "End": setCursor({ bin: count - 1, row }); break;
            case "Enter":
                if (count > 1) {
                    setCursor({ bin: 0, row: 0 });
                    onZoom(zoom(plot, bin, bin));
                }
                break;
            case "Escape": setCursor(undefined); setDrag(undefined); onZoom(); break;
            default: return;
        }
        event.preventDefault();
    }

    return <div ref={track} className="time-track" role="slider" tabIndex={0} aria-label="Inspect time bins"
        aria-description="Use left and right for time, up and down for families. Enter zooms in. Escape resets."
        aria-valuemin={0} aria-valuemax={count - 1} aria-valuenow={bin}
        aria-valuetext={`${time}, ${current.name}: ${values.requests} requests, ${values.sources} sources`}
        onKeyDown={keyDown} onFocus={() => setCursor({ bin, row })} onBlur={() => setCursor(undefined)}
        onPointerMove={event => { if (event.isPrimary) setCursor(locate(event)); }}
        onPointerLeave={event => { if (!drag && event.pointerType === "mouse") setCursor(undefined); }}
        onPointerCancel={() => { setDrag(undefined); setCursor(undefined); }}
        onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            const point = locate(event);
            setCursor(point);
            setDrag({ bin: point.bin, x: event.clientX });
        }}
        onPointerUp={event => {
            if (!event.isPrimary || !drag) return;
            const point = locate(event);
            if (Math.abs(event.clientX - drag.x) > 5 && Math.abs(point.bin - drag.bin) < count - 1) {
                setCursor(undefined);
                onZoom(zoom(plot, drag.bin, point.bin));
            }
            setDrag(undefined);
        }}>
        <Ticks plot={plot} width={width} />
        {drag && <div className="brush" style={{
            left: `${100 * Math.min(drag.bin, bin) / count}%`,
            width: `${100 * (Math.abs(drag.bin - bin) + 1) / count}%`
        }} />}
        {cursor && <>
            <span className="guide-line" style={{ left: `${x}%` }} />
            <span className="guide-band" style={{ top: `${100 * row / families.length}%`, height: `${100 / families.length}%` }} />
            <div className="readout" style={{
                left: `${x}%`, top: `${y}%`, borderColor: color(current.name),
                transform: `translate(${x > 50 ? "calc(-100% - 16px)" : "16px"}, ${y > 50 ? "calc(-100% - 4px)" : "4px"})`
            }}>
                {drag ? <strong>{spanLabel(zoom(plot, drag.bin, bin))}</strong> : <>
                    <strong><FamilyIcon name={current.name} />{current.name}</strong>
                    <time>{time}</time>
                    <span>Requests <b>{number(values.requests)}</b></span>
                    <span>Source IPs <b>{number(values.sources)}</b></span>
                </>}
            </div>
        </>}
    </div>;
}

export function TerrainPanel({ plot, family, onFamily, zoomed, onZoom }: {
    plot: Terrain; family?: string; onFamily: (family: string) => void; zoomed: boolean; onZoom: Zoom;
}) {
    const [metric, setMetric] = useState<Metric>("requests");
    const [view, setView] = useState<View>("ridges");
    const [log, setLog] = useState(true);
    const max = Math.max(1, ...plot.families.flatMap(item => item.bins.map(bin => bin[metric])));
    return <section className="panel terrain" aria-labelledby="chart-title">
        <div className="panel-head">
            <div className="heading">
                <h1 id="chart-title">Traffic by path family</h1>
                <span className="interval">{stepLabel(plot.step)} bins</span>
            </div>
            <div className="plot-options">
                <div className="segmented" role="group" aria-label="Measure">
                    <button aria-pressed={metric === "requests"} onClick={() => setMetric("requests")}>Requests</button>
                    <button aria-pressed={metric === "sources"} onClick={() => setMetric("sources")}>Sources</button>
                </div>
                <div className="segmented" role="group" aria-label="Plot style">
                    <button aria-label="Ridges" title="Ridges" aria-pressed={view === "ridges"}
                        onClick={() => setView("ridges")}><Mountain /></button>
                    <button aria-label="Heatmap" title="Heatmap" aria-pressed={view === "heatmap"}
                        onClick={() => setView("heatmap")}><Grid3x3 /></button>
                </div>
            </div>
        </div>
        {zoomed && <div className="zoom-bar">
            <span>{spanLabel(plot.range)}</span>
            <button onClick={() => onZoom()} autoFocus={!plot.families.length}
                onKeyDown={event => { if (event.key === "Escape") onZoom(); }}><RotateCcw size={15} />Reset zoom</button>
        </div>}
        {plot.families.length ? <div className="ridges">
            {plot.families.map(item => <div key={item.name}
                className={`lane ${family === item.name ? "selected" : family ? "muted" : ""}`}>
                <button aria-pressed={family === item.name} onClick={() => onFamily(item.name)}
                    title={`Filter results by ${item.name}`}>
                    <FamilyIcon name={item.name} /><span>{item.name}</span>
                </button>
                <div className="plot" style={{ color: color(item.name) }}>
                    <Trace values={item.bins.map(bin => bin[metric])} max={max} log={log} heatmap={view === "heatmap"} />
                </div>
                <div className="lane-total" title={`${number(item[metric])} ${metric} across the visible time range`}>
                    <strong>{number(item[metric])}</strong>
                    <span>{share(item[metric], plot[metric])}</span>
                </div>
            </div>)}
            <TimeCursor plot={plot} onZoom={onZoom} />
        </div> : <p className="no-data">No requests in this part of the capture. Reset the zoom to see other times.</p>}
        <div className="plot-footer">
            <span className="hint"><MousePointer2 size={15} />Drag to zoom
                <i />{family ? <a href="#results">See filtered results</a> : "Select a family to filter results"}</span>
            <span className="clock">Database time</span>
            <button className="scale" aria-pressed={log} title="Toggle log and linear scales" onClick={() => setLog(!log)}>
                <ChartNoAxesCombined size={16} />Log scale <i />
            </button>
        </div>
    </section>;
}
