import { clock, DAY, HOUR, type Payload } from "./model";
import type { Period } from "./traffic";

const paths = [
    ["GET", "/", "Site discovery"],
    ["GET", "/robots.txt", "Site discovery"],
    ["GET", "/news", "Other paths"],
    ["HEAD", "/assets", "Other paths"],
    ["GET", "/config.json", "Secrets & config"],
    ["GET", "/status.php", "PHP endpoints"],
    ["POST", "/login", "Authentication"],
    ["GET", "/admin", "Control panels"],
    ["GET", "/api/posts", "APIs & applications"],
    ["POST", "/api/posts", "APIs & applications"],
    ["GET", "/wp-login.php", "WordPress"],
    ["GET", "/goform/", "Device interfaces"]
];

const localDate = (time: number) => new Date(time).toISOString().slice(0, -1);

// A fixed 90-day capture for offline exploration. No source IDs refer to the real database.
export function sampleTraffic(period: Period): Payload {
    const cutoff = Date.UTC(2026, 11, 19);
    const start = cutoff - 90 * DAY;
    const from = "days" in period ? cutoff - (period.days ?? 90) * DAY : clock(period.from + "T00:00:00");
    const before = "days" in period || !period.before ? cutoff : clock(period.before + "T00:00:00");
    const routes = paths.map(([method, target, family]) => ({ method, target, family }));
    const sources = Array.from({ length: 128 }, (_, i) => ({ hostId: String(i + 1), ipAddress: `192.0.2.${i + 1}` }));
    const hours: Payload["hours"] = [];
    let seed = 82;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let time = start; time < cutoff; time += HOUR) {
        const hour = (time - start) / HOUR;
        for (let route = 0; route < routes.length; route++) {
            const wave = Math.cos(hour / (9 + route) + route * 7) + Math.sin(hour / 35 - route);
            if (random() > 0.38 + wave * 0.29 - route * 0.025) continue;
            const count = 1 + Math.floor(random() * 6);
            const source = Math.floor(random() * sources.length);
            for (let i = 0; i < count; i++) {
                const requests = 1 + Math.floor(random() ** 4 * (13 - route) * 4);
                if (time < from || time >= before) continue;
                const first = time + i * 70_000;
                hours.push({ route, source: (source + i) % sources.length, requests,
                    firstSeen: localDate(first), lastSeen: localDate(first + (requests - 1) * 1000) });
            }
        }
    }
    return {
        loadedAt: new Date().toISOString(), window: { from: localDate(from), before: localDate(before) },
        routes, sources, hours
    };
}
