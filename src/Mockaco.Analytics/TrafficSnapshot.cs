using System.Globalization;

namespace Mockaco.Analytics;

public sealed record TrafficAggregate(long? HostId, string? IpAddress, string Method, string Target,
    long Count, DateTime FirstSeen, DateTime LastSeen);
public sealed record TrafficRoute(string Method, string Target, string Family);
public sealed record TrafficSource(string HostId, string IpAddress);
public sealed record TrafficHour(int Route, int? Source, long Requests, DateTime FirstSeen, DateTime LastSeen);

public sealed record TrafficSnapshot(AnalysisWindow Window, DateTimeOffset LoadedAt,
    IReadOnlyList<TrafficRoute> Routes, IReadOnlyList<TrafficSource> Sources, IReadOnlyList<TrafficHour> Hours)
{
    // Each hour references the two dictionaries by index, not by database ID.
    public static TrafficSnapshot Build(AnalysisWindow window, IEnumerable<TrafficAggregate> rows,
        CancellationToken cancellationToken = default)
    {
        var routes = new List<TrafficRoute>();
        var sources = new List<TrafficSource>();
        var hours = new List<TrafficHour>();
        var routeIndices = new Dictionary<(string Method, string Target), int>();
        var sourceIndices = new Dictionary<long, int>();
        foreach (var row in rows)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var key = (row.Method, row.Target);
            if (!routeIndices.TryGetValue(key, out var route))
            {
                route = routes.Count;
                routeIndices.Add(key, route);
                routes.Add(new(row.Method, row.Target, BehaviorAnalysis.ClassifyPath(row.Target)));
            }

            int? source = null;
            if (row.HostId is long hostId)
            {
                if (!sourceIndices.TryGetValue(hostId, out var index))
                {
                    index = sources.Count;
                    sourceIndices.Add(hostId, index);
                    sources.Add(new(hostId.ToString(CultureInfo.InvariantCulture),
                        row.IpAddress ?? throw new InvalidOperationException("Source address missing.")));
                }
                source = index;
            }
            hours.Add(new(route, source, row.Count, row.FirstSeen, row.LastSeen));
        }
        return new(window, DateTimeOffset.UtcNow, routes, sources, hours);
    }
}
