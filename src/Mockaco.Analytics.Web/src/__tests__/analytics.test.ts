import { describe, expect, it } from "vitest";
import {
  NO_OBSERVATIONS,
  buildHexDump,
  buildMatrix,
  filterSources,
  formatUtc,
  paginateServices,
  summarizeEvidence,
  tryPrettyFormat
} from "../lib/analytics";
import type { SourcePoint } from "../types/api";

const sampleSources: SourcePoint[] = [
  {
    hostId: 1,
    ipAddress: "198.51.100.1",
    requests: 120,
    firstSeen: "2026-10-01T00:00:00",
    lastSeen: "2026-12-01T00:00:00",
    dominantFamily: "WordPress",
    families: ["WordPress", "Authentication", "WordPress"],
    services: ["ssh", "http", "ssh"],
    pathCount: 4,
    fingerprint: "fp-a",
    fingerprintLabel: "GET /wp-login.php",
    x: 0.2,
    y: -0.1
  },
  {
    hostId: 2,
    ipAddress: "198.51.100.2",
    requests: 3,
    firstSeen: "2026-10-02T00:00:00",
    lastSeen: "2026-12-02T00:00:00",
    dominantFamily: "WordPress",
    families: ["WordPress"],
    services: [],
    pathCount: 1,
    fingerprint: "fp-a",
    fingerprintLabel: "GET /wp-login.php",
    x: 0.2,
    y: -0.1
  },
  {
    hostId: 3,
    ipAddress: "203.0.113.9",
    requests: 15,
    firstSeen: "2026-11-01T00:00:00",
    lastSeen: "2026-12-10T00:00:00",
    dominantFamily: "Secrets & config",
    families: ["Secrets & config"],
    services: ["ssh"],
    pathCount: 2,
    fingerprint: "fp-b",
    fingerprintLabel: "GET /.env",
    x: -0.4,
    y: 0.5
  }
];

describe("analytics model", () => {
  it("counts distinct hosts in behavior-service matrix without double-counting repeated entries", () => {
    const matrix = buildMatrix(sampleSources);
    const wp = matrix.rows.find((r) => r.family === "WordPress")!;
    expect(wp.total).toBe(2);
    expect(wp.cells.get("ssh")).toBe(1);
    expect(wp.cells.get(NO_OBSERVATIONS)).toBe(1);
    expect(matrix.columns.find((c) => c.service === "ssh")!.total).toBe(2);
  });

  it("composes query, minimum requests, fingerprint, family, and service filters accurately", () => {
    expect(filterSources(sampleSources, { family: "WordPress", service: "ssh" }).map((s) => s.hostId)).toEqual([1]);
    expect(filterSources(sampleSources, { service: NO_OBSERVATIONS }).map((s) => s.hostId)).toEqual([2]);
    expect(filterSources(sampleSources, { query: "198.51.100", minimum: 10 }).map((s) => s.hostId)).toEqual([1]);
    expect(filterSources(sampleSources, { fingerprint: "fp-b" }).map((s) => s.hostId)).toEqual([3]);
  });

  it("paginates and searches services including the no-observations bucket", () => {
    const cols = ["ssh", "http", "https", NO_OBSERVATIONS].map((service) => ({ service, total: 1 }));
    expect(paginateServices(cols, "http", 0, 1).items.map((c) => c.service)).toEqual(["http"]);
    expect(paginateServices(cols, "no observations", 0, 2).items.map((c) => c.service)).toEqual([NO_OBSERVATIONS]);
    expect(paginateServices(cols, "", 99, 2).page).toBe(1);
  });

  it("merges host-level and port-level Shodan CVEs preserving CVSS 0 and verified false", () => {
    const result = summarizeEvidence({
      vulns: ["CVE-2026-0001"],
      data: [
        {
          port: 443,
          transport: "tcp",
          vulns: {
            "CVE-2026-0001": { cvss: 0, verified: false, summary: "Unverified zero" },
            "CVE-2026-9999": { cvss: 9.8, verified: true, summary: "Critical issue" }
          }
        }
      ]
    });
    expect(result.vulnerabilities.map((v) => v.id)).toEqual(["CVE-2026-9999", "CVE-2026-0001"]);
    expect(result.vulnerabilities[1].score).toBe(0);
    expect(result.vulnerabilities[1].verified).toBe(false);
    expect(result.vulnerabilities[1].ports).toEqual(["443/tcp"]);
  });

  it("builds 16-byte aligned hex and ASCII dumps for binary payloads", () => {
    const frame = new Uint8Array([0x00, 0x00, 0x00, 0x06, 0x63, 0x6c, 0x69, 0x0a]);
    const dump = buildHexDump(frame);
    expect(dump.truncated).toBe(false);
    expect(dump.lines).toHaveLength(1);
    expect(dump.lines[0].offset).toBe("000000");
    expect(dump.lines[0].hexLeft).toBe("00 00 00 06 63 6c 69 0a");
    expect(dump.lines[0].ascii.trim()).toBe("....cli.");
  });

  it("formats UTC timestamps and pretty-prints JSON/XML payloads", () => {
    expect(formatUtc("2026-12-18T03:04:05")).toBe("2026-12-18 03:04:05 UTC");
    expect(tryPrettyFormat('{"a":1}')?.kind).toBe("json");
    expect(tryPrettyFormat("<soap><x/></soap>")?.formatted).toContain("\n");
  });
});
