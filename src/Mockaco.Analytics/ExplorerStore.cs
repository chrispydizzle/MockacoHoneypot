using System.Data.SqlClient;
using Dapper;

namespace Mockaco.Analytics;

/// <summary>Columnar activity grain for the Swarm explorer: one entry per source, day and hour.</summary>
public sealed record ActivityGrid(long[] Hosts, int[] Days, int[] Hours, long[] Counts, DateTimeOffset LoadedAt);

/// <summary>Latest Shodan placement and ownership for every source that has a profile.</summary>
public sealed record GeoGrid(long[] Hosts, double?[] Lat, double?[] Lon, string?[] CountryCode,
    string?[] Country, string?[] City, string?[] Org, string?[] Asn, int[] Cves, string?[] Tags,
    DateTimeOffset LoadedAt);

/// <summary>
/// Read-only, compact aggregates for the React explorer. Both results are cached briefly because
/// they scan the whole capture; pass refresh to reread SQL.
/// </summary>
public sealed class ExplorerStore(IConfiguration configuration)
{
    private static readonly TimeSpan CacheLifetime = TimeSpan.FromMinutes(5);
    private static readonly DateTime Epoch = new(1970, 1, 1);
    private readonly string _connectionString = configuration.GetConnectionString("HttpDb")
        ?? "Data Source=localhost;Initial Catalog=HttpDb;Integrated Security=True;Encrypt=False;";
    private readonly SemaphoreSlim _activityGate = new(1);
    private readonly SemaphoreSlim _geoGate = new(1);
    private ActivityGrid? _activity;
    private GeoGrid? _geo;

    public async Task<ActivityGrid> ActivityAsync(bool refresh, CancellationToken cancellationToken)
    {
        await _activityGate.WaitAsync(cancellationToken);
        try
        {
            if (!refresh && _activity is { } cached && DateTimeOffset.UtcNow - cached.LoadedAt < CacheLifetime)
                return cached;
            using var connection = new SqlConnection(_connectionString);
            var rows = (await connection.QueryAsync<(long HostId, DateTime Day, int Hour, long Count)>(
                new CommandDefinition("""
                    SELECT SourceHostId AS HostId, CAST(CreatedDate AS date) AS Day,
                        DATEPART(hour, CreatedDate) AS Hour, COUNT_BIG(*) AS Count
                    FROM dbo.Request WHERE SourceHostId IS NOT NULL
                    GROUP BY SourceHostId, CAST(CreatedDate AS date), DATEPART(hour, CreatedDate)
                    ORDER BY Day, Hour, HostId;
                    """, commandTimeout: 120, cancellationToken: cancellationToken))).ToArray();
            _activity = new ActivityGrid(
                rows.Select(r => r.HostId).ToArray(),
                rows.Select(r => (int)(r.Day - Epoch).TotalDays).ToArray(),
                rows.Select(r => r.Hour).ToArray(),
                rows.Select(r => r.Count).ToArray(),
                DateTimeOffset.UtcNow);
            return _activity;
        }
        finally { _activityGate.Release(); }
    }

    public async Task<GeoGrid> GeoAsync(bool refresh, CancellationToken cancellationToken)
    {
        await _geoGate.WaitAsync(cancellationToken);
        try
        {
            if (!refresh && _geo is { } cached && DateTimeOffset.UtcNow - cached.LoadedAt < CacheLifetime)
                return cached;
            using var connection = new SqlConnection(_connectionString);
            var rows = (await connection.QueryAsync<GeoRow>(new CommandDefinition("""
                WITH Evidence AS (
                    SELECT hj.HostId, e.ResponseJson AS Json,
                        ROW_NUMBER() OVER (PARTITION BY hj.HostId ORDER BY e.RetrievedAtUtc DESC, e.HostJobId DESC) AS Position
                    FROM dbo.ReconEvidence e JOIN dbo.HostJob hj ON hj.HostJobId = e.HostJobId
                    JOIN dbo.Job j ON j.JobId = hj.JobId
                    WHERE j.Provider = N'Shodan' AND e.StatusCode = 200 AND ISJSON(e.ResponseJson) = 1
                )
                -- One OPENJSON pass per document: the evidence is large, and each JSON_VALUE reparses it.
                SELECT e.HostId, x.Lat, x.Lon, x.CountryCode, x.Country, x.City, x.Org, x.Asn,
                    ISNULL(v.Cves, 0) AS Cves, t.Tags
                FROM Evidence e
                CROSS APPLY OPENJSON(e.Json) WITH (
                    Lat float '$.latitude', Lon float '$.longitude', CountryCode nvarchar(8) '$.country_code',
                    Country nvarchar(200) '$.country_name', City nvarchar(200) '$.city', Org nvarchar(400) '$.org',
                    Asn nvarchar(40) '$.asn', Vulns nvarchar(max) '$.vulns' AS JSON, TagJson nvarchar(max) '$.tags' AS JSON
                ) x
                -- Shodan's top-level vulns already holds the union of every banner's vulns.
                OUTER APPLY (SELECT COUNT(*) AS Cves FROM OPENJSON(x.Vulns)) v
                OUTER APPLY (
                    SELECT STRING_AGG(CONVERT(nvarchar(200), [value]), N',') AS Tags FROM OPENJSON(x.TagJson)
                ) t
                WHERE e.Position = 1
                ORDER BY e.HostId;
                """, commandTimeout: 180, cancellationToken: cancellationToken))).ToArray();
            _geo = new GeoGrid(
                rows.Select(r => r.HostId).ToArray(), rows.Select(r => r.Lat).ToArray(),
                rows.Select(r => r.Lon).ToArray(), rows.Select(r => r.CountryCode).ToArray(),
                rows.Select(r => r.Country).ToArray(), rows.Select(r => r.City).ToArray(),
                rows.Select(r => r.Org).ToArray(), rows.Select(r => r.Asn).ToArray(),
                rows.Select(r => r.Cves).ToArray(), rows.Select(r => r.Tags).ToArray(),
                DateTimeOffset.UtcNow);
            return _geo;
        }
        finally { _geoGate.Release(); }
    }

    private sealed record GeoRow(long HostId, double? Lat, double? Lon, string? CountryCode, string? Country,
        string? City, string? Org, string? Asn, int Cves, string? Tags);
}
