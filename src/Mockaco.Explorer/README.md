# Swarm: the honeypot dashboard

Swarm shows what the honeypot caught: who sent requests, what they asked for, when, from where, and
what their own hosts leave open. It brings four dashboards into one app. Pick a country, a playbook or
a week in any view and the others follow.

It is a React and TypeScript app that reads the `Mockaco.Analytics` API. Browsing only reads the
database. The one action that writes is **Clean up hosts**, which asks twice.

![Swarm overview with sample data](../../doc/screenshots/swarm-overview.png)

## Run it

You need the .NET 10 SDK and Node 22.13 or later. From the repo root:

```powershell
dotnet run --project .\src\Mockaco.Analytics --no-launch-profile
```

The build installs the npm packages and bundles Swarm when its source has changed. Then open
http://127.0.0.1:15004.

**No database?** Open http://127.0.0.1:15004/explorer/?sample for a made-up capture of 3,000 sources.
`?sample=26000` makes a bigger one.

**To work on Swarm with live reload,** keep the server running and start Vite in a second terminal:

```powershell
npm --prefix .\src\Mockaco.Explorer run dev
```

Open http://localhost:5173/explorer/. Set `EXPLORER_API` first to use an API on another port.

**With Docker,** `docker compose up -d --build analytics` builds Swarm too.

## The views

Press a number to switch views, and **Ctrl+K** or `/` to search.

| Key | View | What it answers |
|---|---|---|
| 1 | **Overview** | What does the capture hold, and what changed since the period before? |
| 2 | **Pulse** | Which days and hours were busy? |
| 3 | **Routes** | Which exact paths and IPs made a peak? Hourly, as ridges or a heatmap. |
| 4 | **Payloads** | What was in a request, as text or bytes? |
| 5 | **Constellation** | Which sources act alike? Shift and drag to pick a group. |
| 6 | **Playbooks** | Which sources sent exactly the same set of requests? |
| 7 | **Hosts** | Which hosts match? Also searches every stored host by hostname, CVE or lookup state. |
| 8 | **Globe** | Where does Shodan place them? |
| 9 | **Flows** | What did they ask for, against what they expose? As a diagram or a matrix. |
| 0 | **Ports and CVEs** | Which ports and reported CVEs are most common? Also lists attack runs, if stored. |

Open any IP for its dossier: requests with their bodies, services, CVEs, look-alikes and raw scan
results.

### Where things moved

| Before | Now |
|---|---|
| Recon atlas: totals, countries, networks, coverage | Overview |
| Recon atlas: source table and cleanup | Hosts |
| Behavior atlas: constellation, matrix | Constellation, Flows (Matrix) |
| Traffic explorer | Routes |
| Observatory: galaxy, world map, resonance, chronometer | Constellation, Globe, Flows, the time filter |
| Observatory: Payload Lab, Exposure Atlas | Payloads, Ports and CVEs |

## Filters

Active filters show as chips along the top. Select a chip to remove it. The strip along the bottom is
the time filter: drag to pick days, drag the selection to move it, or use the arrow keys.

The address holds the view, the filters and the open host, so you can bookmark or share it. A group
picked by hand is the exception, since it can hold thousands of hosts.

- **Mostly** filters use the family that got most of a source's requests. **Asked for** filters, set by
  the matrix, use any family it asked for.
- With a time filter on, request counts cover only those days. A source passes if it sent anything in them.
- A list ignores its own filter, so the country list still shows other countries to add.
- Payloads, Ports and CVEs, and the full inventory always cover every record. They say so at the top.

## How it works

Swarm loads three things at the start and joins them by host ID in `src/data.ts`. Filtering then
happens in the browser.

| Endpoint | What it holds |
|---|---|
| `GET /api/snapshot` | One row per source: totals, path families, services, fingerprint, map position |
| `GET /api/explorer/activity` | Requests per source, day and hour |
| `GET /api/explorer/geo` | Shodan location, owner, tags and CVE count. It arrives last because it reads every stored profile. |

Other views read their own endpoint when you open them: `/api/traffic`, `/api/intelligence` and
`/api/observatory/*`. The refresh button reads everything again. The server
keeps the snapshot until then, so Swarm asks for a new one itself when it is much older than the activity.

- **Constellation** places sources by a PCA of their TF-IDF weighted requests. Sources with the same
  request set share a position, so they fan out into a spiral.
- **Time axes** cut out gaps longer than 21 days.
- **Colors** belong to path families and never change with a filter. The seven attack families were
  checked for color blindness on the dark background. The two noisy families are gray.
- **Captured data** only ever renders as text. Nothing an attacker sent runs or loads.

| File | What it does |
|---|---|
| `src/data.ts` | Joins the data, filters it, reads and writes the address |
| `src/store.tsx` | Shared state, and `useResource` for views that read their own endpoint |
| `src/traffic.ts` | Bins and ranks hourly traffic for Routes |
| `src/sample.ts` | The made-up capture, answering every endpoint from one list of events |
| `src/theme.ts`, `src/styles.css` | Colors and layout |
| `src/views`, `src/components` | One file per view; shared pieces |

## Test it

```powershell
npm --prefix .\src\Mockaco.Explorer test
```

The tests check saved links, the filters, body decoding, CVE merging, and that Routes and the shared
filters reach the same totals.

## Good to know

- Times use the database clock.
- Requests whose host record is missing can't be tied to a source. Overview says how many there are, and
  Routes and Payloads show them.
- Locations, owners and CVEs are Shodan's reports, not proof. Many hosts have no profile, so they don't
  appear on the globe.
- Windows doesn't draw flag emoji, so you'll see two-letter country codes there.
