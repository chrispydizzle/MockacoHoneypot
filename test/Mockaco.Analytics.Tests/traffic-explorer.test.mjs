import assert from "node:assert/strict";
import test from "node:test";
import { prepare, terrain, filterHours, rank, zoom } from "../../src/Mockaco.TrafficExplorer/src/model.ts";

const day = "2026-11-01T";
const payload = {
    loadedAt: "2026-11-04T01:00:00Z",
    window: { from: day + "00:00:00", before: "2026-11-02T00:00:00" },
    routes: [
        { method: "GET", target: "/", family: "Site discovery" },
        { method: "GET", target: "/robots.txt", family: "Site discovery" },
        { method: "POST", target: "/login", family: "Authentication" }
    ],
    sources: [
        { hostId: "1", ipAddress: "192.0.2.1" },
        { hostId: "2", ipAddress: "192.0.2.2" }
    ],
    hours: [
        { route: 0, source: 0, requests: 20, firstSeen: day + "00:05:00", lastSeen: day + "00:57:00" },
        { route: 1, source: 0, requests: 3, firstSeen: day + "00:15:00", lastSeen: day + "00:59:00" },
        { route: 1, source: 1, requests: 1, firstSeen: day + "00:50:00", lastSeen: day + "00:50:00" },
        { route: 2, source: 0, requests: 7, firstSeen: day + "01:02:00", lastSeen: day + "01:59:00" },
        { route: 0, source: null, requests: 4, firstSeen: day + "23:58:00", lastSeen: day + "23:59:59.997" }
    ]
};

test("volume includes unlinked requests, while reach counts each known source once per bin and family", () => {
    const plot = terrain(prepare(payload));
    assert.equal(plot.requests, 35);
    assert.equal(plot.sources, 2);
    assert.equal(plot.unattributed, 4);
    const site = plot.families.find(f => f.name === "Site discovery");
    assert.equal(site.requests, 28);
    assert.equal(site.sources, 2);
    assert.equal(site.bins.length, 24);
    assert.deepEqual(site.bins[0], { requests: 24, sources: 2 });
    assert.deepEqual(site.bins[1], { requests: 0, sources: 0 });
    assert.deepEqual(site.bins[23], { requests: 4, sources: 0 });
});

test("a reverse drag uses whole database hours and excludes the next hour", () => {
    const capture = prepare(payload);
    const selected = zoom(terrain(capture), 1, 0);
    assert.deepEqual(selected, { start: Date.UTC(2026, 10, 1), end: Date.UTC(2026, 10, 1, 2) });
    const plot = terrain(capture, selected);
    assert.equal(plot.requests, 31);
    assert.equal(terrain(capture, zoom(plot, 0, 0)).requests, 24);
});

test("search and family filters agree in both directions of a route / source drill-down", () => {
    const capture = prepare(payload);
    const hours = filterHours(capture, capture.hours, { family: "Site discovery", query: " 192.0.2.1 " });
    const sources = rank(hours, "source", "requests");
    assert.equal(sources.length, 1);
    assert.equal(sources[0].peers, 2);
    assert.equal(sources[0].requests, 23);
    assert.deepEqual(rank(sources[0].hours, "route", "last").map(row => row.id), [1, 0]);
    const robots = filterHours(capture, capture.hours, { query: "ROBOTS", method: "GET" });
    assert.equal(rank(robots, "route", "requests")[0].peers, 2);
    assert.deepEqual(filterHours(capture, capture.hours, { query: "robots", method: "POST" }), []);
    assert.equal(rank(capture.hours, "source", "requests").length, 2);
});

test("all-time ranges fit sparse data, include the last partial bin and handle an empty capture", () => {
    const window = { from: null, before: null };
    const last = { ...payload.hours[0], firstSeen: "2023-01-15T08:00:00", lastSeen: "2023-01-15T08:00:00" };
    const plot = terrain(prepare({ ...payload, window, hours: [...payload.hours, last] }));
    assert.equal(plot.range.start, Date.UTC(2023, 0, 15));
    assert.equal(zoom(plot, 0, plot.count - 1).end, Date.UTC(2026, 10, 2));
    const site = plot.families.find(f => f.name === "Site discovery");
    assert.equal(site.bins.reduce((sum, b) => sum + b.requests, 0), 48);
    const empty = terrain(prepare({ ...payload, window, hours: [], sources: [], routes: [] }));
    assert.equal(empty.requests, 0);
    assert.deepEqual(empty.families, []);
});

test("pivoting by index preserves a zero ID and doesn't fold in another route or unknown source", () => {
    const capture = prepare(payload);
    const onlyRoot = filterHours(capture, capture.hours, { route: 0 });
    assert.deepEqual(rank(onlyRoot, "source", "requests").map(r => r.requests), [20]);
    const oneSource = filterHours(capture, capture.hours, { source: 0 });
    assert.deepEqual(rank(oneSource, "route", "requests", false).map(r => r.requests), [3, 7, 20]);
    assert.throws(() => prepare({ ...payload, sources: [] }), /invalid/i);
});
