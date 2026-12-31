# Mockaco Observatory (React + TypeScript)

Mockaco Observatory is a web app for exploring honeypot traffic and host scan data. It reads live records from SQL Server through the `Mockaco.Analytics` .NET API. You can map where probes come from, group hosts by how they act, inspect raw request bodies, and check open ports or CVEs.

## What You Can Explore

The app splits the data into four clear views. Every IP address in every view opens the same Host Dossier drawer on the right.

1. **Observatory** — Three spatial views of your capture, plus a time bar at the bottom:
   - **Behavioral Galaxy**: Plots hosts and shared URL patterns in 2D space. Click a host to draw arcs to its closest matches.
   - **World Signal Map**: Plots all geolocated Shodan hosts on a vector world map. Click any city beacon to see its top hosts and filter by place.
   - **Resonance Matrix**: Connects what hosts ask for on the left to the ports they leave open on the right. A full searchable grid sits below the flow chart.
   - **Capture Chronometer**: Shows monthly or daily traffic bars. Click any bar to filter the galaxy to that date window.
2. **Intelligence** — Lists every source host in the database. Filter by IP, company, country, hostname, CVE, or Shodan status.
3. **Payload Lab** — Shows HTTP requests that sent a body, plus rare HTTP verbs and host headers. Pick any row to view decoded text, formatted JSON or XML, and a full Hex + ASCII byte dump.
4. **Exposure Atlas** — Ranks the top exposed ports and Shodan-reported CVEs by severity band. When attack tables exist in SQL, it also lists recent attack runs.

## How the Data Model Works

All data lives in the SQL Server database named `HttpDb`. Eight main tables hold the story:

- `dbo.Host` — One row per source IP address.
- `dbo.Request` — Every HTTP hit the honeypot logged. Stores path, verb, query string, target host, time, content type, and raw `VARBINARY` body bytes.
- `dbo.Job` and `dbo.HostJob` — Track background scan jobs for Nmap, Shodan, and Artex.
- `dbo.Discovery` — Stores each open port and service banner found on a host.
- `dbo.ReconEvidence` — Stores full raw JSON responses from Shodan, Nmap XML wrappers, and Artex tasks.
- `dbo.Hostname` — Stores DNS names tied to each host.
- `dbo.Attack`, `dbo.AttackResult`, `dbo.AttackFinding` — Optional tables for automated attack runs and findings.

## How the Backend Works

The .NET 10 API lives in `src/Mockaco.Analytics`. It queries `HttpDb` using Dapper and returns clean JSON. No scans run when you browse.

### Existing Endpoints Used

- `GET /api/snapshot` — Groups requests per host, normalizes IDs in paths, runs TF-IDF weighting, and projects hosts into 2D coordinates with sparse PCA.
- `GET /api/sources/{hostId}` and `/neighbors` — Loads a host's paths, jobs, services, recent requests, and cosine-similarity matches.
- `GET /api/sources/{hostId}/evidence/{hostJobId}` — Streams raw stored JSON or downloads it as a file.
- `GET /api/intelligence` — Runs server-side search, filtering, and 50-row paging across all hosts.
- `GET /api/intelligence/non-public-hosts` and `POST .../purge` — Previews and removes private, local, or reserved IPs.

### New Observatory Endpoints (`ObservatoryStore.cs`)

- `GET /api/observatory/timeline` — Returns monthly and 45-day traffic bars, top HTTP verbs, top `Host` headers, and provider job counts.
- `GET /api/observatory/geo` — Groups all Shodan hosts with lat/lon coordinates into city beacons and country totals.
- `GET /api/observatory/surface` — Aggregates the top 40 open ports, top 80 reported CVEs, CVSS bands, and optional attack runs.
- `GET /api/observatory/payloads` — Pages through requests with bodies (or any HTTP verb) and builds safe text previews.
- `GET /api/observatory/requests/{requestId}/body` — Returns full raw body bytes in Base64 plus smart UTF-8 or UTF-16LE text decoding.
- `GET /api/sources/{hostId}/attacks` — Returns attack runs and findings for one host when `dbo.Attack` exists.

Heavy read-only summaries (`timeline`, `geo`, `surface`, and `snapshot`) stay cached in memory after the first query. Clicking **Refresh SQL** or purging hosts clears those caches right away.

## How the React App Works

The frontend lives in `src/Mockaco.Analytics.Web`. It uses React 19, TypeScript, Vite, and HTML5 Canvas.

- **Canvas Rendering (`GalaxyCanvas.tsx`, `WorldSignalCanvas.tsx`)** — High-DPI 2D canvases draw tens of thousands of nodes smoothly with mouse pan, wheel zoom, and keyboard controls. The world map builds crisp borders offline from `world-atlas` and `topojson-client`, so it needs no map tiles or API keys.
- **Bipartite Flow & Matrix (`ResonanceView.tsx`)** — Draws smooth SVG ribbons between attack families and open services, paired with a paged table covering every observed service.
- **Byte & Hex Inspector (`PayloadLabView.tsx`, `analytics.ts`)** — Decodes UTF-8, legacy UTF-16LE text, and raw binary frames (like Jenkins CLI exploits) into a 16-byte aligned Hex + ASCII view with one-click `.bin` download.
- **Safe Async State (`useAsyncResource.ts`)** — Each data domain owns its own `AbortController` and request counter. If an old network call finishes late or a new call fails, the last good data and date filter stay intact. The Host Dossier drawer runs on its own lifecycle so background refreshes never break what you are reading.

## How to Run Locally

You need the .NET 10 SDK, Node.js 20+, and access to SQL Server `HttpDb`.

### Option 1: Dev Mode (Hot Reload)

Start the .NET API in terminal 1:

```powershell
dotnet run --project .\src\Mockaco.Analytics\Mockaco.Analytics.csproj
```

Install packages and start Vite in terminal 2:

```powershell
cd .\src\Mockaco.Analytics.Web
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. Vite forwards all `/api` calls to `http://127.0.0.1:15004`. To point Vite at another API port, set `VITE_API_TARGET` before running `npm run dev`.

### Option 2: Built-In Static Route

Build the production bundle once:

```powershell
cd .\src\Mockaco.Analytics.Web
npm run build
```

Then start `Mockaco.Analytics`. `npm run build` outputs the bundle to `src/Mockaco.Analytics/wwwroot/observatory/`, so the .NET server hosts the React app directly at `http://127.0.0.1:15004/observatory/`. The classic dashboard remains untouched at `/`.

## How to Run Tests

Run the frontend unit and async state tests:

```powershell
cd .\src\Mockaco.Analytics.Web
npm test
```

Run the backend .NET tests and legacy Node checks from the repo root:

```powershell
dotnet test .\test\Mockaco.Analytics.Tests\Mockaco.Analytics.Tests.csproj
node --test .\test\Mockaco.Analytics.Tests\dashboard.test.mjs .\test\Mockaco.Analytics.Tests\intelligence.test.mjs
```
