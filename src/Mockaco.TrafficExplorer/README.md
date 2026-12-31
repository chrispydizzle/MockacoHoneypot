# Mockaco traffic explorer

Did one IP send a burst of requests, or did many IPs ask for the same path?
The traffic explorer lets you check both views of the same spike.

## Run it

Install the .NET 10 SDK and Node.js 22.13 or later. Run this from the root of
the repo:

```powershell
dotnet run --project .\src\Mockaco.Analytics --no-launch-profile
```

The first build uses npm to fetch the packages in the lock file. Then Vite
builds the React app. The .NET server serves the app, its fonts, and the data
on one port.

**No database yet?** [Try the sample](http://127.0.0.1:15004/traffic/?sample).
The browser builds 90 days of made-up traffic. The sample makes no calls to
the database. Choose **Exit** to switch back.

**Have a capture?** [Open the explorer](http://127.0.0.1:15004/traffic/).
By default the server uses your Windows account to read `HttpDb` on the local
SQL Server. Set `ConnectionStrings__HttpDb` before you start the server to use
another database. See the [setup guide](../../README.md#run-locally) for the
schema. You don't need to run the collector to read past traffic.

![Sample traffic grouped by path family, with the busiest routes below the chart](traffic-explorer.png)

## Follow a spike

1. Pick a date range. **30D** ends on the last day with a request. The calendar
   includes both dates you pick. Times use the database clock.
2. Point at a peak to see the counts. Drag across it to zoom. Switch from
   **Requests** to **Sources**. If one IP sent 800 requests, it counts as one
   source. A big drop can help you spot repeat visits.
3. Select a family name to filter the lists below the chart. You can also
   search for part of a path or IP, or limit the list to one HTTP method.
4. Open a route, then choose **Show matching sources**. Open a source to see
   which routes it used. The host dossier links to records for all time.

The dot on each ridge marks its peak. **Log scale** makes small peaks easier
to see. Turn it off to compare heights on a straight scale. Switch to the
heatmap to spot gaps. A blank bin means no requests were logged in that bin.
It can't tell you if the collector was on.

With the chart in focus, use the arrow keys to move through time and across
rows. Press **Enter** to zoom in and **Escape** to reset.

## How the counts work

The React app uses TypeScript. It reads `GET /api/traffic` from the same
ASP.NET Core app as Behavior Atlas. The explorer only reads stored data.
It doesn't send requests to the IPs in the log.

**SQL.** `AnalyticsStore.TrafficAsync` joins each row in `Request` to `Host`
by its source ID. It groups requests by hour, source, method, and path. Each
group keeps its count and the first and last times it was seen. A request
with no host still counts as traffic, but adds no IP to the source count.

**C#.** `TrafficSnapshot.Build` makes one list of routes and one of sources.
Each hourly group points to those lists by index. This saves space when a
long path shows up often. A route pairs a method with the exact path, so
`GET /News` and `GET /news` stay distinct. Query strings and bodies aren't
part of this view. `BehaviorAnalysis.ClassifyPath` puts each route in the
same family it uses in the atlas.

**Browser.** `src/model.ts` groups the hours into time bins. It adds up the
request counts but uses sets to count each source just once per bin, family,
or range. One IP can visit two families, so their shares may add up to more
than 100%. Zoom and search use the data in memory. Pick new dates or press
**Refresh** to read SQL again. If a read fails, the last good view stays put.

For example, `/api/traffic?days=7` reads the latest week. To read just May 1,
use `/api/traffic?from=2026-05-01&before=2026-05-02`. The end date in the API
is the first day to leave out. Omit both bounds to read the full log.

## Change the app

After the first build, run these commands from the repo root:

```powershell
npm --prefix .\src\Mockaco.TrafficExplorer test
dotnet test .\test\Mockaco.Analytics.Tests
npm --prefix .\src\Mockaco.TrafficExplorer run dev
```

The last command starts Vite. Open the URL it prints. It forwards data calls
to the .NET server on port 15004. For a release, publish `Mockaco.Analytics`.
The build puts the web files in `wwwroot\traffic`. The published app doesn't
need Node.js.
