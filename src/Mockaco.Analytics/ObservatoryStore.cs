using System.Data.SqlClient;
using System.Globalization;
using System.Text;
using Dapper;

namespace Mockaco.Analytics;

public static class PayloadDecoder
{
    public sealed record DecodedPayload(string EncodingGuess, string? DecodedText, string Preview);

    public static DecodedPayload Decode(byte[]? bytes, int previewLimit = 220)
    {
        if (bytes is null || bytes.Length == 0)
            return new("empty", null, "");

        if (LooksLikeUtf16Le(bytes))
        {
            var text = Encoding.Unicode.GetString(bytes);
            return new("utf-16le", text, BuildPreview(text, previewLimit));
        }

        if (TryDecodeStrictUtf8(bytes, out var utf8) && PrintableRatio(utf8) >= 0.85)
            return new("utf-8", utf8, BuildPreview(utf8, previewLimit));

        var ascii = ExtractPrintableAscii(bytes, previewLimit);
        return new("binary", null, ascii);
    }

    private static bool LooksLikeUtf16Le(byte[] bytes)
    {
        if (bytes.Length < 4 || bytes.Length % 2 != 0) return false;
        var samplePairs = Math.Min(bytes.Length / 2, 64);
        var asciiPairs = 0;
        for (var i = 0; i < samplePairs; i++)
        {
            var low = bytes[i * 2];
            var high = bytes[i * 2 + 1];
            if (high == 0 && (low is >= 0x20 and <= 0x7E or 0x09 or 0x0A or 0x0D))
                asciiPairs++;
        }
        return asciiPairs >= samplePairs * 0.75;
    }

    private static bool TryDecodeStrictUtf8(byte[] bytes, out string text)
    {
        try
        {
            var strict = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);
            text = strict.GetString(bytes);
            return true;
        }
        catch (DecoderFallbackException)
        {
            text = "";
            return false;
        }
    }

    private static double PrintableRatio(string text)
    {
        if (text.Length == 0) return 1.0;
        var sampleLength = Math.Min(text.Length, 512);
        var printable = 0;
        for (var i = 0; i < sampleLength; i++)
        {
            var ch = text[i];
            if (ch == '\r' || ch == '\n' || ch == '\t' || (!char.IsControl(ch) && ch != '\0'))
                printable++;
        }
        return (double)printable / sampleLength;
    }

    private static string BuildPreview(string text, int limit)
    {
        var sb = new StringBuilder(Math.Min(text.Length, limit));
        var lastWasSpace = false;
        foreach (var ch in text)
        {
            if (char.IsWhiteSpace(ch))
            {
                if (sb.Length > 0 && !lastWasSpace)
                {
                    sb.Append(' ');
                    lastWasSpace = true;
                }
            }
            else if (!char.IsControl(ch))
            {
                sb.Append(ch);
                lastWasSpace = false;
            }
            if (sb.Length >= limit) break;
        }
        return sb.ToString().Trim();
    }

    private static string ExtractPrintableAscii(byte[] bytes, int limit)
    {
        var sb = new StringBuilder(Math.Min(bytes.Length, limit));
        var lastDot = false;
        foreach (var b in bytes)
        {
            if (b is >= 0x20 and <= 0x7E)
            {
                sb.Append((char)b);
                lastDot = false;
            }
            else if (!lastDot && sb.Length > 0)
            {
                sb.Append('·');
                lastDot = true;
            }
            if (sb.Length >= limit) break;
        }
        return sb.ToString().Trim('·');
    }
}

public sealed class ObservatoryStore(IConfiguration configuration) : IDisposable
{
    private readonly string _connectionString = configuration.GetConnectionString("HttpDb")
        ?? "Data Source=localhost;Initial Catalog=HttpDb;Integrated Security=True;Encrypt=False;";
    private readonly SemaphoreSlim _timelineGate = new(1);
    private readonly SemaphoreSlim _geoGate = new(1);
    private readonly SemaphoreSlim _surfaceGate = new(1);

    private ExplorerTimeline? _timelineCache;
    private ExplorerGeo? _geoCache;
    private ExplorerSurface? _surfaceCache;

    public async Task InvalidateAsync(CancellationToken cancellationToken)
    {
        await _timelineGate.WaitAsync(cancellationToken);
        try { _timelineCache = null; } finally { _timelineGate.Release(); }
        await _geoGate.WaitAsync(cancellationToken);
        try { _geoCache = null; } finally { _geoGate.Release(); }
        await _surfaceGate.WaitAsync(cancellationToken);
        try { _surfaceCache = null; } finally { _surfaceGate.Release(); }
    }

    public async Task<ExplorerTimeline> TimelineAsync(bool refresh, CancellationToken cancellationToken)
    {
        await _timelineGate.WaitAsync(cancellationToken);
        try
        {
            if (!refresh && _timelineCache is not null) return _timelineCache;
            using var connection = new SqlConnection(_connectionString);
            await connection.OpenAsync(cancellationToken);
            using var results = await connection.QueryMultipleAsync(new CommandDefinition("""
                SET NOCOUNT ON;
                SELECT YEAR(CreatedDate) AS Yr, MONTH(CreatedDate) AS Mo,
                    COUNT_BIG(*) AS Requests,
                    CAST(COUNT(DISTINCT SourceHostId) AS bigint) AS UniqueHosts,
                    CAST(SUM(CASE WHEN Body IS NOT NULL AND DATALENGTH(Body) > 0 THEN 1 ELSE 0 END) AS bigint) AS BodyRequests
                FROM dbo.Request
                GROUP BY YEAR(CreatedDate), MONTH(CreatedDate)
                ORDER BY Yr, Mo;

                SELECT TOP(45) CONVERT(date, CreatedDate) AS DayDate,
                    COUNT_BIG(*) AS Requests,
                    CAST(COUNT(DISTINCT SourceHostId) AS bigint) AS UniqueHosts,
                    CAST(SUM(CASE WHEN Body IS NOT NULL AND DATALENGTH(Body) > 0 THEN 1 ELSE 0 END) AS bigint) AS BodyRequests
                FROM dbo.Request
                GROUP BY CONVERT(date, CreatedDate)
                ORDER BY DayDate DESC;

                SELECT TOP(20) Method, COUNT_BIG(*) AS Requests,
                    CAST(COUNT(DISTINCT SourceHostId) AS bigint) AS UniqueHosts,
                    CAST(SUM(CASE WHEN Body IS NOT NULL AND DATALENGTH(Body) > 0 THEN 1 ELSE 0 END) AS bigint) AS BodyRequests
                FROM dbo.Request
                GROUP BY Method
                ORDER BY Requests DESC;

                SELECT TOP(15) TargetHost, COUNT_BIG(*) AS Requests,
                    CAST(COUNT(DISTINCT SourceHostId) AS bigint) AS UniqueHosts
                FROM dbo.Request
                WHERE TargetHost IS NOT NULL AND LEN(TargetHost) > 0
                GROUP BY TargetHost
                ORDER BY Requests DESC;

                SELECT j.Provider,
                    CAST(SUM(CASE WHEN hj.State = 0 THEN 1 ELSE 0 END) AS bigint) AS Pending,
                    CAST(SUM(CASE WHEN hj.State = 1 THEN 1 ELSE 0 END) AS bigint) AS Completed,
                    CAST(SUM(CASE WHEN hj.State = 2 THEN 1 ELSE 0 END) AS bigint) AS Running,
                    CAST(SUM(CASE WHEN hj.State = 3 THEN 1 ELSE 0 END) AS bigint) AS Failed,
                    (SELECT COUNT_BIG(*) FROM dbo.ReconEvidence e
                     JOIN dbo.HostJob ehj ON ehj.HostJobId = e.HostJobId
                     JOIN dbo.Job ej ON ej.JobId = ehj.JobId
                     WHERE ej.Provider = j.Provider) AS EvidenceRecords
                FROM dbo.Job j
                LEFT JOIN dbo.HostJob hj ON hj.JobId = j.JobId
                GROUP BY j.Provider
                ORDER BY j.Provider;
                """, commandTimeout: 120, cancellationToken: cancellationToken));

            var monthRows = (await results.ReadAsync<(int Yr, int Mo, long Requests, long UniqueHosts, long BodyRequests)>()).ToArray();
            var months = monthRows.Select(m =>
            {
                var start = new DateTime(m.Yr, m.Mo, 1);
                var end = start.AddMonths(1);
                return new TimelineBucket(
                    $"{m.Yr:D4}-{m.Mo:D2}",
                    start.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    end.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    m.Requests, m.UniqueHosts, m.BodyRequests);
            }).ToArray();

            var dayRows = (await results.ReadAsync<(DateTime DayDate, long Requests, long UniqueHosts, long BodyRequests)>())
                .OrderBy(d => d.DayDate).ToArray();
            var recentDays = dayRows.Select(d => new TimelineBucket(
                d.DayDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                d.DayDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                d.DayDate.AddDays(1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                d.Requests, d.UniqueHosts, d.BodyRequests)).ToArray();

            var methods = (await results.ReadAsync<MethodBreakdown>()).ToArray();
            var targetHosts = (await results.ReadAsync<TargetHostBreakdown>()).ToArray();
            var providers = (await results.ReadAsync<ProviderCoverage>()).ToArray();

            _timelineCache = new(months, recentDays, methods, targetHosts, providers, DateTimeOffset.UtcNow);
            return _timelineCache;
        }
        finally { _timelineGate.Release(); }
    }

    public async Task<ExplorerGeo> GeoAsync(bool refresh, CancellationToken cancellationToken)
    {
        await _geoGate.WaitAsync(cancellationToken);
        try
        {
            if (!refresh && _geoCache is not null) return _geoCache;
            using var connection = new SqlConnection(_connectionString);
            await connection.OpenAsync(cancellationToken);
            var rows = (await connection.QueryAsync<GeoHostRow>(new CommandDefinition("""
                SET NOCOUNT ON;
                WITH Latest AS (
                    SELECT hj.HostId, e.ResponseJson,
                        ROW_NUMBER() OVER (PARTITION BY hj.HostId ORDER BY e.RetrievedAtUtc DESC, e.HostJobId DESC) AS rn
                    FROM dbo.ReconEvidence e
                    JOIN dbo.HostJob hj ON hj.HostJobId = e.HostJobId
                    JOIN dbo.Job j ON j.JobId = hj.JobId
                    WHERE j.Provider = N'Shodan' AND e.StatusCode = 200
                )
                SELECT l.HostId,
                    CASE WHEN ISJSON(l.ResponseJson) = 1 THEN l.ResponseJson ELSE N'{}' END AS Json,
                    CASE WHEN l.ResponseJson LIKE N'%CVE-%' THEN 1 ELSE 0 END AS HasCves
                INTO #LatestGeo
                FROM Latest l
                WHERE l.rn = 1;

                WITH RequestTotals AS (
                    SELECT SourceHostId, COUNT_BIG(*) AS Requests
                    FROM dbo.Request WHERE SourceHostId IS NOT NULL
                    GROUP BY SourceHostId
                )
                SELECT l.HostId,
                    ISNULL(r.Requests, 0) AS Requests,
                    JSON_VALUE(l.Json, '$.country_name') AS Country,
                    JSON_VALUE(l.Json, '$.city') AS City,
                    JSON_VALUE(l.Json, '$.org') AS Org,
                    TRY_CONVERT(float, JSON_VALUE(l.Json, '$.latitude')) AS Latitude,
                    TRY_CONVERT(float, JSON_VALUE(l.Json, '$.longitude')) AS Longitude,
                    l.HasCves
                FROM #LatestGeo l
                LEFT JOIN RequestTotals r ON r.SourceHostId = l.HostId;
                """, commandTimeout: 120, cancellationToken: cancellationToken))).ToArray();

            var valid = rows.Where(r => r.Latitude.HasValue && r.Longitude.HasValue
                && double.IsFinite(r.Latitude.Value) && double.IsFinite(r.Longitude.Value)
                && r.Latitude.Value is >= -90 and <= 90 && r.Longitude.Value is >= -180 and <= 180).ToArray();

            var clusters = valid
                .GroupBy(r => (
                    Country: string.IsNullOrWhiteSpace(r.Country) ? "Unknown" : r.Country.Trim(),
                    City: string.IsNullOrWhiteSpace(r.City) ? null : r.City.Trim(),
                    Lat: Math.Round(r.Latitude!.Value, 1),
                    Lon: Math.Round(r.Longitude!.Value, 1)))
                .Select(g =>
                {
                    var topOrg = g.Where(x => !string.IsNullOrWhiteSpace(x.Org))
                        .GroupBy(x => x.Org!)
                        .OrderByDescending(og => og.Count())
                        .Select(og => og.Key)
                        .FirstOrDefault();
                    var sampleIds = g.OrderByDescending(x => x.Requests).ThenBy(x => x.HostId)
                        .Take(8).Select(x => x.HostId).ToArray();
                    return new GeoCluster(
                        $"{g.Key.Country}|{g.Key.City ?? ""}|{g.Key.Lat:F1},{g.Key.Lon:F1}",
                        g.Key.Country,
                        g.Key.City,
                        g.Average(x => x.Latitude!.Value),
                        g.Average(x => x.Longitude!.Value),
                        g.Count(),
                        g.Sum(x => x.Requests),
                        g.Sum(x => x.HasCves),
                        topOrg,
                        sampleIds);
                })
                .OrderByDescending(c => c.HostCount).ThenByDescending(c => c.RequestCount)
                .ToArray();

            var countries = valid
                .GroupBy(r => string.IsNullOrWhiteSpace(r.Country) ? "Unknown" : r.Country.Trim())
                .Select(g => new GeoCountry(g.Key, g.Count(), g.Sum(x => x.Requests), g.Sum(x => x.HasCves)))
                .OrderByDescending(c => c.HostCount).ThenBy(c => c.Country, StringComparer.Ordinal)
                .ToArray();

            _geoCache = new(clusters, countries, valid.Length, valid.Sum(x => x.Requests), DateTimeOffset.UtcNow);
            return _geoCache;
        }
        finally { _geoGate.Release(); }
    }

    public async Task<ExplorerSurface> SurfaceAsync(bool refresh, CancellationToken cancellationToken)
    {
        await _surfaceGate.WaitAsync(cancellationToken);
        try
        {
            if (!refresh && _surfaceCache is not null) return _surfaceCache;
            using var connection = new SqlConnection(_connectionString);
            await connection.OpenAsync(cancellationToken);
            using var results = await connection.QueryMultipleAsync(new CommandDefinition("""
                SET NOCOUNT ON;
                WITH PortCounts AS (
                    SELECT TOP(40) d.PortNumber,
                        CAST(COUNT(DISTINCT d.HostId) AS bigint) AS DistinctHosts,
                        COUNT_BIG(*) AS Observations,
                        CAST(SUM(CASE WHEN j.Provider = N'Nmap' THEN 1 ELSE 0 END) AS bigint) AS NmapObservations,
                        CAST(SUM(CASE WHEN j.Provider = N'Shodan' THEN 1 ELSE 0 END) AS bigint) AS ShodanObservations,
                        MIN(d.DiscoveryId) AS SampleDiscoveryId
                    FROM dbo.Discovery d
                    JOIN dbo.HostJob hj ON hj.HostJobId = d.HostJobId
                    JOIN dbo.Job j ON j.JobId = hj.JobId
                    WHERE d.DiscoveryType = 'Port' AND d.PortNumber IS NOT NULL
                    GROUP BY d.PortNumber
                    ORDER BY DistinctHosts DESC, Observations DESC
                )
                SELECT p.PortNumber, p.DistinctHosts, p.Observations, p.NmapObservations, p.ShodanObservations,
                    LEFT(CONVERT(nvarchar(max), sd.DiscoveryDetail), 120) AS SampleDetail
                FROM PortCounts p
                LEFT JOIN dbo.Discovery sd ON sd.DiscoveryId = p.SampleDiscoveryId
                ORDER BY p.DistinctHosts DESC, p.Observations DESC;

                WITH Latest AS (
                    SELECT hj.HostId, e.ResponseJson,
                        ROW_NUMBER() OVER (PARTITION BY hj.HostId ORDER BY e.RetrievedAtUtc DESC, e.HostJobId DESC) AS rn
                    FROM dbo.ReconEvidence e
                    JOIN dbo.HostJob hj ON hj.HostJobId = e.HostJobId
                    JOIN dbo.Job j ON j.JobId = hj.JobId
                    WHERE j.Provider = N'Shodan' AND e.StatusCode = 200 AND e.ResponseJson LIKE N'%CVE-%'
                )
                SELECT l.HostId,
                    CASE WHEN ISJSON(l.ResponseJson) = 1 THEN l.ResponseJson ELSE N'{}' END AS Json
                INTO #CveDocs
                FROM Latest l
                WHERE l.rn = 1;

                WITH Parsed AS (
                    SELECT d.HostId,
                        CASE WHEN v.[type] = 1 THEN v.[value] ELSE v.[key] END AS CveId,
                        TRY_CONVERT(float, CASE WHEN v.[type] = 5 THEN COALESCE(JSON_VALUE(v.[value],'$.cvss'), JSON_VALUE(v.[value],'$.cvss_v3')) END) AS Cvss,
                        CASE WHEN v.[type] = 5 AND JSON_VALUE(v.[value],'$.verified') = 'true' THEN 1 ELSE 0 END AS Verified,
                        CASE WHEN v.[type] = 5 THEN LEFT(JSON_VALUE(v.[value],'$.summary'), 260) END AS Summary
                    FROM #CveDocs d
                    CROSS APPLY OPENJSON(d.Json, '$.vulns') v
                    UNION ALL
                    SELECT d.HostId,
                        CASE WHEN v.[type] = 1 THEN v.[value] ELSE v.[key] END AS CveId,
                        TRY_CONVERT(float, CASE WHEN v.[type] = 5 THEN COALESCE(JSON_VALUE(v.[value],'$.cvss'), JSON_VALUE(v.[value],'$.cvss_v3')) END) AS Cvss,
                        CASE WHEN v.[type] = 5 AND JSON_VALUE(v.[value],'$.verified') = 'true' THEN 1 ELSE 0 END AS Verified,
                        CASE WHEN v.[type] = 5 THEN LEFT(JSON_VALUE(v.[value],'$.summary'), 260) END AS Summary
                    FROM #CveDocs d
                    CROSS APPLY OPENJSON(d.Json, '$.data') b
                    CROSS APPLY OPENJSON(b.[value], '$.vulns') v
                )
                SELECT HostId, CveId, MAX(Cvss) AS Cvss, MAX(Verified) AS Verified, MAX(Summary) AS Summary
                FROM Parsed WHERE CveId LIKE N'CVE-%'
                GROUP BY HostId, CveId;
                """, commandTimeout: 120, cancellationToken: cancellationToken));

            var portRows = (await results.ReadAsync<PortExposureRow>()).ToArray();
            var ports = portRows.Select(p => new PortExposure(
                p.PortNumber, p.DistinctHosts, p.Observations, p.NmapObservations, p.ShodanObservations,
                ExtractServiceLabel(p.SampleDetail))).ToArray();

            var cveHostRows = (await results.ReadAsync<CveHostRow>()).ToArray();
            var cveGroups = cveHostRows.GroupBy(r => r.CveId, StringComparer.OrdinalIgnoreCase)
                .Select(g =>
                {
                    var maxCvss = g.Where(x => x.Cvss.HasValue).Select(x => x.Cvss!.Value).DefaultIfEmpty().Max();
                    var hasCvss = g.Any(x => x.Cvss.HasValue);
                    var summary = g.Select(x => x.Summary).FirstOrDefault(s => !string.IsNullOrWhiteSpace(s));
                    return new CveExposure(
                        g.Key,
                        g.Count(),
                        hasCvss ? maxCvss : null,
                        g.Sum(x => x.Verified),
                        summary,
                        g.Select(x => x.HostId).Distinct().OrderBy(id => id).Take(8).ToArray());
                })
                .OrderByDescending(c => c.HostCount).ThenByDescending(c => c.MaxCvss ?? -1)
                .ToArray();

            static string BandKey(double? score) => score switch
            {
                null => "unscored",
                >= 9.0 => "critical",
                >= 7.0 => "high",
                >= 4.0 => "medium",
                _ => "low"
            };

            var bandSpecs = new[]
            {
                ("critical", "Critical (9.0+)"),
                ("high", "High (7.0-8.9)"),
                ("medium", "Medium (4.0-6.9)"),
                ("low", "Low (<4.0)"),
                ("unscored", "Unscored")
            };
            var bands = bandSpecs.Select(spec =>
            {
                var matching = cveGroups.Where(c => BandKey(c.MaxCvss) == spec.Item1).ToArray();
                return new CvssBand(spec.Item1, spec.Item2, matching.Length, matching.Sum(c => c.HostCount));
            }).ToArray();

            var attacks = await ReadAttackOverviewAsync(connection, cancellationToken);
            _surfaceCache = new(ports, cveGroups.Take(80).ToArray(), bands, attacks, DateTimeOffset.UtcNow);
            return _surfaceCache;
        }
        finally { _surfaceGate.Release(); }
    }

    public async Task<PayloadCollection> PayloadsAsync(string? query, string? method, string? contentType,
        bool bodiesOnly, int page, CancellationToken cancellationToken)
    {
        if (page < 0) throw new ArgumentException("Page must be zero or greater.");
        const int pageSize = 40;
        var cleanQuery = (query ?? "").Trim().Replace("[", "[[]").Replace("%", "[%]").Replace("_", "[_]");
        var cleanMethod = string.IsNullOrWhiteSpace(method) || method == "all" ? null : method.Trim();
        var cleanCt = string.IsNullOrWhiteSpace(contentType) || contentType == "all" ? null : contentType.Trim();

        using var connection = new SqlConnection(_connectionString);
        await connection.OpenAsync(cancellationToken);
        using var results = await connection.QueryMultipleAsync(new CommandDefinition("""
            SET NOCOUNT ON;
            SELECT TOP(15) r.Method AS Name, COUNT_BIG(*) AS Hosts
            FROM dbo.Request r
            WHERE (@BodiesOnly = 0 OR (r.Body IS NOT NULL AND DATALENGTH(r.Body) > 0))
            GROUP BY r.Method
            ORDER BY Hosts DESC, r.Method;

            SELECT TOP(15) ISNULL(NULLIF(LTRIM(RTRIM(r.ContentType)), N''), N'(no content-type)') AS Name,
                COUNT_BIG(*) AS Hosts
            FROM dbo.Request r
            WHERE r.Body IS NOT NULL AND DATALENGTH(r.Body) > 0
            GROUP BY ISNULL(NULLIF(LTRIM(RTRIM(r.ContentType)), N''), N'(no content-type)')
            ORDER BY Hosts DESC, Name;

            DECLARE @Total bigint;
            SELECT @Total = COUNT_BIG(*)
            FROM dbo.Request r
            LEFT JOIN dbo.Host h ON h.HostId = r.SourceHostId
            WHERE (@BodiesOnly = 0 OR (r.Body IS NOT NULL AND DATALENGTH(r.Body) > 0))
                AND (@Method IS NULL OR r.Method = @Method)
                AND (@ContentType IS NULL
                    OR (@ContentType = N'(no content-type)' AND (r.ContentType IS NULL OR LTRIM(RTRIM(r.ContentType)) = N''))
                    OR r.ContentType = @ContentType)
                AND (@Search = N'%%'
                    OR CONVERT(nvarchar(max), r.Target) LIKE @Search
                    OR r.TargetHost LIKE @Search
                    OR r.QueryString LIKE @Search
                    OR r.ContentType LIKE @Search
                    OR h.IpAddress LIKE @Search);

            DECLARE @LastPage int = CASE WHEN @Total = 0 THEN 0 ELSE (@Total - 1) / @PageSize END;
            DECLARE @ActualPage int = CASE WHEN @Page > @LastPage THEN @LastPage ELSE @Page END;
            SELECT @Total AS Total, @ActualPage AS Page;

            SELECT r.RequestId, r.SourceHostId AS HostId, h.IpAddress, r.Method,
                CONVERT(nvarchar(max), r.Target) AS Target, r.QueryString, r.TargetHost,
                r.ContentType, ISNULL(DATALENGTH(r.Body), 0) AS BodyLength, r.CreatedDate,
                SUBSTRING(r.Body, 1, 512) AS BodyHead
            FROM dbo.Request r
            LEFT JOIN dbo.Host h ON h.HostId = r.SourceHostId
            WHERE (@BodiesOnly = 0 OR (r.Body IS NOT NULL AND DATALENGTH(r.Body) > 0))
                AND (@Method IS NULL OR r.Method = @Method)
                AND (@ContentType IS NULL
                    OR (@ContentType = N'(no content-type)' AND (r.ContentType IS NULL OR LTRIM(RTRIM(r.ContentType)) = N''))
                    OR r.ContentType = @ContentType)
                AND (@Search = N'%%'
                    OR CONVERT(nvarchar(max), r.Target) LIKE @Search
                    OR r.TargetHost LIKE @Search
                    OR r.QueryString LIKE @Search
                    OR r.ContentType LIKE @Search
                    OR h.IpAddress LIKE @Search)
            ORDER BY r.RequestId DESC
            OFFSET (@ActualPage * @PageSize) ROWS FETCH NEXT @PageSize ROWS ONLY;
            """, new
        {
            BodiesOnly = bodiesOnly ? 1 : 0,
            Method = cleanMethod,
            ContentType = cleanCt,
            Search = $"%{cleanQuery}%",
            Page = page,
            PageSize = pageSize
        }, commandTimeout: 120, cancellationToken: cancellationToken));

        var methods = (await results.ReadAsync<CollectionFacet>()).ToArray();
        var contentTypes = (await results.ReadAsync<CollectionFacet>()).ToArray();
        var paging = await results.ReadSingleAsync<(long Total, int Page)>();
        var rows = (await results.ReadAsync<PayloadSqlRow>()).ToArray();
        var items = rows.Select(row =>
        {
            var decoded = PayloadDecoder.Decode(row.BodyHead);
            return new PayloadItem(
                row.RequestId, row.HostId, row.IpAddress, row.Method, row.Target,
                row.QueryString, row.TargetHost, row.ContentType, row.BodyLength,
                row.CreatedDate, decoded.EncodingGuess, decoded.Preview);
        }).ToArray();

        return new(items, methods, contentTypes, paging.Total, paging.Page, pageSize, DateTimeOffset.UtcNow);
    }

    public async Task<RequestBodyDetail?> RequestBodyAsync(long requestId, CancellationToken cancellationToken)
    {
        if (requestId <= 0) throw new ArgumentException("Request ID must be positive.");
        using var connection = new SqlConnection(_connectionString);
        var row = await connection.QuerySingleOrDefaultAsync<RequestBodySqlRow>(new CommandDefinition("""
            SELECT r.RequestId, r.SourceHostId AS HostId, h.IpAddress, r.Method,
                CONVERT(nvarchar(max), r.Target) AS Target, r.QueryString, r.TargetHost,
                r.ContentType, r.CreatedDate, r.Body
            FROM dbo.Request r
            LEFT JOIN dbo.Host h ON h.HostId = r.SourceHostId
            WHERE r.RequestId = @RequestId;
            """, new { RequestId = requestId }, commandTimeout: 60, cancellationToken: cancellationToken));

        if (row is null) return null;
        var bytes = row.Body ?? Array.Empty<byte>();
        var decoded = PayloadDecoder.Decode(bytes);
        return new(
            row.RequestId, row.HostId, row.IpAddress, row.Method, row.Target,
            row.QueryString, row.TargetHost, row.ContentType, row.CreatedDate,
            bytes.LongLength, decoded.EncodingGuess, decoded.DecodedText,
            Convert.ToBase64String(bytes));
    }

    public async Task<IReadOnlyList<HostAttackRecord>> HostAttacksAsync(long hostId, CancellationToken cancellationToken)
    {
        using var connection = new SqlConnection(_connectionString);
        await connection.OpenAsync(cancellationToken);
        var exists = await connection.ExecuteScalarAsync<int>(new CommandDefinition(
            "SELECT CASE WHEN OBJECT_ID(N'dbo.Attack', N'U') IS NOT NULL THEN 1 ELSE 0 END;",
            cancellationToken: cancellationToken));
        if (exists == 0) return Array.Empty<HostAttackRecord>();

        using var results = await connection.QueryMultipleAsync(new CommandDefinition("""
            SELECT TOP(50) a.AttackId, a.AttackName, a.AttackType, a.Status, a.CreatedAt, a.UpdatedAt, a.Result,
                ar.Success, ar.Response, ar.ErrorMessage
            FROM dbo.Attack a
            OUTER APPLY (
                SELECT TOP(1) Success, Response, ErrorMessage
                FROM dbo.AttackResult WHERE AttackId = a.AttackId ORDER BY ResultId DESC
            ) ar
            WHERE a.HostId = @HostId
            ORDER BY a.AttackId DESC;

            SELECT f.FindingId, f.AttackId, f.FindingType, f.Severity, f.Title, f.Description, f.Evidence, f.Exploitable
            FROM dbo.AttackFinding f
            JOIN dbo.Attack a ON a.AttackId = f.AttackId
            WHERE a.HostId = @HostId
            ORDER BY f.FindingId DESC;
            """, new { HostId = hostId }, commandTimeout: 60, cancellationToken: cancellationToken));

        var attacks = (await results.ReadAsync<HostAttackSqlRow>()).ToArray();
        var findings = (await results.ReadAsync<HostAttackFindingSqlRow>())
            .GroupBy(f => f.AttackId)
            .ToDictionary(g => g.Key, g => (IReadOnlyList<HostAttackFinding>)g.Select(f =>
                new HostAttackFinding(f.FindingId, f.FindingType, f.Severity, f.Title,
                    f.Description, f.Evidence, f.Exploitable)).ToArray());

        return attacks.Select(a => new HostAttackRecord(
            a.AttackId, a.AttackName, a.AttackType, a.Status, a.CreatedAt, a.UpdatedAt,
            a.Result, a.Success, a.Response, a.ErrorMessage,
            findings.GetValueOrDefault(a.AttackId) ?? Array.Empty<HostAttackFinding>())).ToArray();
    }

    private static async Task<AttackOverview> ReadAttackOverviewAsync(SqlConnection connection, CancellationToken cancellationToken)
    {
        var exists = await connection.ExecuteScalarAsync<int>(new CommandDefinition(
            "SELECT CASE WHEN OBJECT_ID(N'dbo.Attack', N'U') IS NOT NULL THEN 1 ELSE 0 END;",
            cancellationToken: cancellationToken));
        if (exists == 0)
            return new(false, 0, 0, 0, 0, 0, Array.Empty<AttackListItem>());

        using var results = await connection.QueryMultipleAsync(new CommandDefinition("""
            SELECT COUNT_BIG(*) AS TotalAttacks,
                CAST(COUNT(DISTINCT HostId) AS bigint) AS DistinctHosts,
                CAST(SUM(CASE WHEN Status = 3 THEN 1 ELSE 0 END) AS bigint) AS Succeeded,
                CAST(SUM(CASE WHEN Status = 4 THEN 1 ELSE 0 END) AS bigint) AS Failed,
                (SELECT COUNT_BIG(*) FROM dbo.AttackFinding) AS FindingsCount
            FROM dbo.Attack;

            SELECT TOP(25) a.AttackId, a.HostId, ISNULL(h.IpAddress, N'(unknown)') AS IpAddress,
                a.AttackName, a.AttackType, a.Status, a.CreatedAt,
                ar.Success, ar.ErrorMessage
            FROM dbo.Attack a
            LEFT JOIN dbo.Host h ON h.HostId = a.HostId
            OUTER APPLY (
                SELECT TOP(1) Success, ErrorMessage FROM dbo.AttackResult
                WHERE AttackId = a.AttackId ORDER BY ResultId DESC
            ) ar
            ORDER BY a.AttackId DESC;
            """, commandTimeout: 60, cancellationToken: cancellationToken));

        var counts = await results.ReadSingleAsync<(long TotalAttacks, long DistinctHosts, long Succeeded, long Failed, long FindingsCount)>();
        var recent = (await results.ReadAsync<AttackListItem>()).ToArray();
        return new(true, counts.TotalAttacks, counts.DistinctHosts, counts.Succeeded, counts.Failed, counts.FindingsCount, recent);
    }

    private static string? ExtractServiceLabel(string? detail)
    {
        if (string.IsNullOrWhiteSpace(detail)) return null;
        var firstLine = detail.Split('\n', '\r')[0].Trim();
        var parts = firstLine.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length == 0) return null;
        var offset = parts[0] is "tcp" or "udp" or "sctp" ? 1 : 0;
        return parts.Length > offset ? string.Join(" ", parts.Skip(offset).Take(3)) : firstLine;
    }

    public void Dispose()
    {
        _timelineGate.Dispose();
        _geoGate.Dispose();
        _surfaceGate.Dispose();
    }

    private sealed class GeoHostRow
    {
        public long HostId { get; set; }
        public long Requests { get; set; }
        public string? Country { get; set; }
        public string? City { get; set; }
        public string? Org { get; set; }
        public double? Latitude { get; set; }
        public double? Longitude { get; set; }
        public int HasCves { get; set; }
    }

    private sealed class PortExposureRow
    {
        public int PortNumber { get; set; }
        public long DistinctHosts { get; set; }
        public long Observations { get; set; }
        public long NmapObservations { get; set; }
        public long ShodanObservations { get; set; }
        public string? SampleDetail { get; set; }
    }

    private sealed class CveHostRow
    {
        public string CveId { get; set; } = "";
        public long HostId { get; set; }
        public double? Cvss { get; set; }
        public int Verified { get; set; }
        public string? Summary { get; set; }
    }

    private sealed class PayloadSqlRow
    {
        public long RequestId { get; set; }
        public long? HostId { get; set; }
        public string? IpAddress { get; set; }
        public string Method { get; set; } = "";
        public string Target { get; set; } = "";
        public string? QueryString { get; set; }
        public string? TargetHost { get; set; }
        public string? ContentType { get; set; }
        public long BodyLength { get; set; }
        public DateTime CreatedDate { get; set; }
        public byte[]? BodyHead { get; set; }
    }

    private sealed class RequestBodySqlRow
    {
        public long RequestId { get; set; }
        public long? HostId { get; set; }
        public string? IpAddress { get; set; }
        public string Method { get; set; } = "";
        public string Target { get; set; } = "";
        public string? QueryString { get; set; }
        public string? TargetHost { get; set; }
        public string? ContentType { get; set; }
        public DateTime CreatedDate { get; set; }
        public byte[]? Body { get; set; }
    }

    private sealed class HostAttackSqlRow
    {
        public long AttackId { get; set; }
        public string AttackName { get; set; } = "";
        public int AttackType { get; set; }
        public int Status { get; set; }
        public DateTime CreatedAt { get; set; }
        public DateTime UpdatedAt { get; set; }
        public string? Result { get; set; }
        public bool? Success { get; set; }
        public string? Response { get; set; }
        public string? ErrorMessage { get; set; }
    }

    private sealed class HostAttackFindingSqlRow
    {
        public long FindingId { get; set; }
        public long AttackId { get; set; }
        public string FindingType { get; set; } = "";
        public string Severity { get; set; } = "";
        public string Title { get; set; } = "";
        public string? Description { get; set; }
        public string? Evidence { get; set; }
        public bool Exploitable { get; set; }
    }
}
