import { useLayoutEffect, useRef, type ReactNode } from "react";
import {
    Blocks, CircuitBoard, CircleDashed, CodeXml, Compass, FileCode2, FolderOpen,
    KeyRound, LayoutDashboard, LockKeyhole, X, type LucideIcon
} from "lucide-react";
import { DAY, HOUR, type Range } from "./model";

export const atlas = import.meta.env.DEV ? "http://127.0.0.1:15004" : "";
export const sampleMode = new URLSearchParams(location.search).has("sample");
export const number = new Intl.NumberFormat("en-US").format;

const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
export const shortDay = day.format;
export const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
export const timeOfDay = (time: number) => new Date(time).toISOString().slice(11, 16);
export const timestamp = (time: number) => `${date.format(time)} ${new Date(time).toISOString().slice(11, 19)}`;

export function dateLabel({ start, end }: Range) {
    return end > start ? date.formatRange(start, end - 1) : "Choose dates";
}

export function spanLabel(range: Range) {
    if (range.start % DAY === 0 && range.end % DAY === 0) return dateLabel(range);
    const start = `${shortDay(range.start)}, ${timeOfDay(range.start)}`;
    const end = shortDay(range.start) === shortDay(range.end) ? "" : `${shortDay(range.end)}, `;
    return `${start} \u2013 ${end}${timeOfDay(range.end)}`;
}

export function stepLabel(step: number) {
    return step >= DAY ? `${step / DAY}d` : `${step / HOUR}h`;
}

export function share(value: number, total: number) {
    if (!total) return "\u2014";
    const percent = 100 * value / total;
    return percent > 0 && percent < 0.1 ? "<0.1%" : `${percent.toFixed(1)}%`;
}

const families: Record<string, [string, LucideIcon]> = {
    "Site discovery": ["#62e3c5", Compass],
    "Other paths": ["#59d1ef", FolderOpen],
    "Secrets & config": ["#75afff", LockKeyhole],
    "PHP endpoints": ["#979eff", FileCode2],
    Authentication: ["#b996ff", KeyRound],
    "Control panels": ["#df91eb", LayoutDashboard],
    "APIs & applications": ["#f68bb1", CodeXml],
    WordPress: ["#ff9d87", Blocks],
    "Empty target": ["#ffb972", CircleDashed],
    "Device interfaces": ["#f4d375", CircuitBoard]
};

export const color = (family: string) => families[family]?.[0] ?? "#a1b3c9";

export function FamilyIcon({ name }: { name: string }) {
    const Icon = families[name]?.[1] ?? CircleDashed;
    return <Icon size={17} color={color(name)} aria-hidden="true" />;
}

export function Dialog({ title, close, children, drawer = false }: {
    title: string; close: () => void; children: ReactNode; drawer?: boolean;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    useLayoutEffect(() => {
        const node = ref.current!;
        node.showModal();
        return () => node.close();
    }, []);
    return (
        <dialog ref={ref} className={drawer ? "drawer" : ""} aria-label={title}
            onCancel={close} onClick={event => { if (event.target === event.currentTarget) close(); }}>
            <div className="dialog-content">
                <header>
                    <h2>{title}</h2>
                    <button className="icon-button" aria-label="Close" onClick={close}><X size={20} /></button>
                </header>
                {children}
            </div>
        </dialog>
    );
}
