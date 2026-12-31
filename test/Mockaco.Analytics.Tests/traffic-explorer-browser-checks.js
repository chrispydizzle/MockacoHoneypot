// Evaluate on a freshly loaded /traffic/ page. All subsequent loads use a local fixture.
(async () => {
    const assert = (ok, message) => { if (!ok) throw new Error(message); };
    const find = selector => document.querySelector(selector);
    const button = label => [...document.querySelectorAll("button")].find(node => node.textContent.trim() === label);
    const wait = async check => {
        const limit = Date.now() + 5000;
        while (!check()) {
            if (Date.now() > limit) throw new Error(`Timed out: ${check}`);
            await new Promise(resolve => setTimeout(resolve, 20));
        }
    };
    const date = "2026-11-01T";
    const fixture = {
        window: { from: date + "00:00:00", before: "2026-11-02T00:00:00" },
        loadedAt: "2026-11-02T04:00:00Z",
        routes: [
            { method: "GET", target: "/", family: "Site discovery" },
            { method: "POST", target: "/login/<strong>text</strong>", family: "Authentication" }
        ],
        sources: [{ hostId: "10", ipAddress: "192.0.2.10" }, { hostId: "11", ipAddress: "192.0.2.11" }],
        hours: [
            { route: 0, source: 0, requests: 9, firstSeen: date + "00:03:00", lastSeen: date + "00:07:00" },
            { route: 1, source: 0, requests: 2, firstSeen: date + "05:25:00", lastSeen: date + "05:40:00" },
            { route: 1, source: 1, requests: 1, firstSeen: date + "05:42:00", lastSeen: date + "05:42:00" }
        ]
    };
    const original = window.fetch;
    const pending = new Map();
    const requests = () => find('[data-stat="requests"]')?.textContent;
    const rows = () => [...document.querySelectorAll("tbody tr")];
    try {
        assert(find('[aria-label="Refresh traffic"]'), "Traffic explorer is not mounted.");
        window.fetch = resource => new Promise(resolve => {
            pending.set(new URL(resource, location.origin).searchParams.get("days"), resolve);
        });
        button("7D").click();
        await wait(() => pending.has("7"));
        button("1D").click();
        await wait(() => pending.has("1"));
        pending.get("1")(Response.json(fixture));
        await wait(() => requests() === "12");
        pending.get("7")(Response.json({ ...fixture, hours: [] }));
        await new Promise(resolve => setTimeout(resolve, 100));
        assert(requests() === "12" && rows().length === 2, "An older result replaced a newer snapshot.");
        button("90D").click();
        await wait(() => pending.has("90"));
        pending.get("90")(Response.json({ error: "Fixture outage" }, { status: 503 }));
        await wait(() => find('[role="alert"]')?.textContent.includes("Fixture outage"));
        assert(requests() === "12" && button("1D").getAttribute("aria-pressed") === "true",
            "A failed load changed the committed data or date range.");
        button("Authentication").click();
        await wait(() => rows().length === 1);
        assert(rows()[0].textContent.includes("<strong>text</strong>"), "The path was not rendered as text.");
        rows()[0].querySelector("button").click();
        await wait(() => find("dialog[open]"));
        assert(find("dialog").textContent.includes("192.0.2.11"), "Route breakdown lost its second source.");
        find('dialog [aria-label="Show matching sources"]').click();
        await wait(() => !find("dialog[open]") && rows().length === 2);
        assert(rows().every(row => row.textContent.includes("192.0.2.")), "Route pivot did not show the source list.");
        button("Clear filters").click();
        await wait(() => !button("Clear filters"));
        const cursor = find('[role="slider"]');
        cursor.focus();
        cursor.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
        await wait(() => cursor.getAttribute("aria-valuenow") === "0");
        cursor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        await wait(() => requests() === "9");
        assert(document.activeElement === cursor, "Keyboard zoom lost focus on the plot.");
        cursor.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        await wait(() => requests() === "12");
        const calendar = find('[aria-label="Choose dates"]');
        calendar.focus();
        calendar.click();
        await wait(() => find("dialog[open]"));
        find('dialog [aria-label="Close"]').click();
        await wait(() => !find("dialog"));
        assert(document.activeElement === calendar, "Closing the calendar lost its opener.");
        pending.delete("7");
        button("7D").click();
        await wait(() => pending.has("7"));
        pending.get("7")(Response.json({ ...fixture, window: { ...fixture.window, before: "2026-11-08T00:00:00" } }));
        await wait(() => button("7D").getAttribute("aria-pressed") === "true");
        const ticks = [...document.querySelectorAll(".tick")].map(tick => tick.textContent);
        assert(ticks.length >= 2 && ticks.length === new Set(ticks).size, "The week axis repeats date labels.");
        assert(document.documentElement.scrollWidth <= innerWidth, "Page has horizontal overflow.");
        return "Latest load, failed load, filter, drill-down, keyboard focus, zoom, reset and axis passed.";
    } finally {
        window.fetch = original;
    }
})();
