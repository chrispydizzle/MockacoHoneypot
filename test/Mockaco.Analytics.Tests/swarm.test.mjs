import assert from "node:assert/strict";
import test from "node:test";
import {
    buildDataset, computeMask, EMPTY_FILTERS, formatHash, NO_SERVICES, parseHash, periodTotals, requestsIn
} from "../../src/Mockaco.Explorer/src/data.ts";
import { decodeBase64, hexDump, pretty } from "../../src/Mockaco.Explorer/src/bytes.ts";
import { readEvidence, severityOf } from "../../src/Mockaco.Explorer/src/evidence.ts";
import { filterHours, prepare, rank, terrain } from "../../src/Mockaco.Explorer/src/traffic.ts";
import { respond } from "../../src/Mockaco.Explorer/src/sample.ts";

const data = buildDataset(respond("/api/snapshot"), respond("/api/explorer/activity"), respond("/api/explorer/geo"));
const sum = values => values.reduce((a, b) => a + b, 0);
const matches = filters => computeMask(data, { ...EMPTY_FILTERS, ...filters });
const week = [data.lastDay - 6, data.lastDay];
const isoDay = day => new Date(day * 86_400_000).toISOString().slice(0, 10);

test("a filtered link opens the same view, filters and host", () => {
    const place = {
        view: "routes", source: 1005, inventory: "CVE-2024-6387",
        filters: {
            ...EMPTY_FILTERS, families: [1, 3], asked: [2], countries: ["Germany", "Hong Kong"], services: ["ssh", NO_SERVICES],
            fingerprint: "SAMPLE003", days: week, cveOnly: true, minRequests: 5, query: "a&b=c #1"
        }
    };
    assert.deepEqual(parseHash("#" + formatHash(place)), place);
    assert.equal(formatHash(parseHash("")), "");
    assert.equal(parseHash("").view, "overview");
    assert.equal(parseHash("#fam=2").view, "constellation", "links saved before Overview existed");
    assert.deepEqual(parseHash("#v=nope&fam=99|x&t=9-3&min=-4&src=abc").filters, EMPTY_FILTERS);
});

test("asked-for families include every family, not only the dominant one", () => {
    const mostly = sum(matches({ families: [7] }));
    const asked = sum(matches({ asked: [7] }));
    assert.ok(asked > mostly && mostly > 0);
    assert.equal(asked, data.sources.filter(s => s.families.includes(7)).length);
    assert.equal(sum(matches({ services: [NO_SERVICES] })), data.sources.filter(s => !s.services.length).length);
});

test("leaving dimensions out of a mask keeps the other filters", () => {
    const filters = { ...EMPTY_FILTERS, asked: [1], services: ["ssh"], cveOnly: true };
    assert.deepEqual(computeMask(data, filters, "asked", "services"), matches({ cveOnly: true }));
});

test("a time filter counts only requests inside it", () => {
    const inside = requestsIn(data, week);
    const all = requestsIn(data, null);
    assert.ok(sum(inside) > 0 && sum(inside) < sum(all));
    assert.ok(inside.every((n, i) => n <= all[i]));
    assert.equal(sum(all), data.requestCount);
    const totals = periodTotals(data, matches({}), week);
    assert.equal(totals.requests, sum(inside));
    assert.equal(totals.sources, sum(matches({ days: week })));
    assert.equal(totals.newSources, data.sources.filter(s => s.firstDay >= week[0]).length);
});

test("Routes reads the same totals as the shared filters", () => {
    const capture = prepare(respond(`/api/traffic?from=${isoDay(week[0])}&before=${isoDay(week[1] + 1)}`));
    assert.equal(terrain(capture).requests, sum(requestsIn(data, week)));

    const everything = terrain(prepare(respond("/api/traffic")));
    assert.equal(everything.requests, data.requestCount + data.unattributed);
    assert.equal(everything.unattributed, data.unattributed);

    const mask = matches({ countries: ["Germany"], days: week });
    const keep = Uint8Array.from(capture.sources, s => mask[data.byId.get(s.hostId)]);
    const plot = terrain(capture, capture.range, keep);
    assert.equal(plot.sources, sum(mask));
    assert.equal(plot.requests, sum(requestsIn(data, week).filter((_, i) => mask[i])));
    assert.equal(sum(plot.lanes.flatMap(l => l.bins.map(b => b.requests))), plot.requests);
});

test("requests without a source count until a source filter is on", () => {
    const capture = prepare({
        window: { from: "2026-11-01T00:00:00", before: "2026-11-02T00:00:00" }, loadedAt: "2026-11-02T00:00:00Z",
        routes: [{ method: "GET", target: "/", family: "Site discovery" }, { method: "GET", target: "", family: "Empty target" }],
        sources: [{ hostId: "1", ipAddress: "192.0.2.1" }, { hostId: "2", ipAddress: "192.0.2.2" }],
        hours: [
            { route: 0, source: 0, requests: 20, firstSeen: "2026-11-01T00:05:00", lastSeen: "2026-11-01T00:57:00" },
            { route: 0, source: 1, requests: 3, firstSeen: "2026-11-01T00:15:00", lastSeen: "2026-11-01T00:59:00" },
            { route: 1, source: null, requests: 4, firstSeen: "2026-11-01T23:58:00", lastSeen: "2026-11-01T23:59:59.997" }
        ]
    });
    const all = terrain(capture);
    assert.deepEqual([all.requests, all.sources, all.unattributed, all.count], [27, 2, 4, 24]);
    const one = terrain(capture, capture.range, Uint8Array.of(1, 0));
    assert.deepEqual([one.requests, one.sources, one.unattributed], [20, 1, 0]);
    assert.deepEqual(rank(filterHours(capture, all.hours, { query: "192.0.2.2" }), "route", "requests").map(r => [r.id, r.requests, r.peers]), [[0, 3, 1]]);
});

test("bodies decode byte for byte", () => {
    const bytes = decodeBase64(Buffer.from([0, 255, 65, 10, ...Array(14).fill(66)]).toString("base64"));
    const rows = hexDump(bytes);
    assert.equal(rows.length, 2);
    assert.ok(rows[0].hex.startsWith("00 ff 41 0a 42"));
    assert.equal(rows[0].ascii, "..A." + "B".repeat(12));
    assert.equal(rows[1].offset, "000010");
    assert.equal(rows[0].hex.length, rows[1].hex.length);
    assert.equal(pretty('{"a":1}'), '{\n  "a": 1\n}');
    assert.equal(pretty("{broken"), "{broken");
});

test("CVE reports merge across host and banners", () => {
    const { vulnerabilities } = readEvidence({
        vulns: ["CVE-1-1", "MS17-010"],
        data: [null, { port: 22, vulns: { "CVE-1-1": { cvss: "7.5", verified: false }, "CVE-1-2": { cvss: null } } }, { port: 80, transport: "udp", vulns: { "CVE-1-1": { cvss: 9.8, summary: "Bad" } } }]
    });
    assert.deepEqual(vulnerabilities.map(v => [v.id, v.score, v.ports]), [["CVE-1-1", 9.8, ["22/tcp", "80/udp"]], ["CVE-1-2", null, ["22/tcp"]]]);
    assert.equal(readEvidence(null).vulnerabilities.length, 0);
    assert.deepEqual([9, 8.9, 4, 0, null].map(severityOf), ["critical", "high", "medium", "low", "unscored"]);
});
