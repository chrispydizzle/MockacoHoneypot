import { prepare, type Payload } from "./model";

export type Period = { days: number | null } | { from: string; before: string };

export async function loadTraffic(period: Period, sample: boolean, signal: AbortSignal) {
    if (sample) {
        const { sampleTraffic } = await import("./sample");
        return prepare(sampleTraffic(period));
    }
    const query = new URLSearchParams();
    if ("days" in period) {
        if (period.days) query.set("days", String(period.days));
    } else {
        query.set("from", period.from);
        query.set("before", period.before);
    }
    const response = await fetch(`/api/traffic?${query}`, { signal, cache: "no-store" });
    if (!response.ok) {
        const problem = response.headers.get("content-type")?.includes("application/json")
            ? await response.json() : null;
        throw new Error(problem?.error || `Could not read traffic (HTTP ${response.status}). Check the analytics server.`);
    }
    const payload: Payload = await response.json();
    return prepare(payload);
}
