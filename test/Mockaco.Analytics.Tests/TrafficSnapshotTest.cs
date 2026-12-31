using Mockaco.Analytics;
using Xunit;

namespace Mockaco.Analytics.Tests;

public class TrafficSnapshotTest
{
    [Fact]
    public void Hourly_counts_keep_exact_routes_share_sources_and_retain_unattributed_traffic()
    {
        var start = new DateTime(2026, 11, 1);
        var window = new AnalysisWindow(start, start.AddDays(1));
        var snapshot = TrafficSnapshot.Build(window, new TrafficAggregate[]
        {
            new(9007199254740993, "192.0.2.1", "GET", "/api/1", 3, start, start.AddMinutes(4)),
            new(9007199254740993, "192.0.2.1", "GET", "/api/1", 7, start.AddHours(1), start.AddHours(1)),
            new(9007199254740993, "192.0.2.1", "POST", "/api/1", 2, start, start),
            new(null, null, "GET", "/API/1", 1, start, start)
        });

        Assert.Equal("9007199254740993", Assert.Single(snapshot.Sources).HostId);
        Assert.Equal(3, snapshot.Routes.Count);
        Assert.All(snapshot.Routes, route => Assert.Equal("APIs & applications", route.Family));
        Assert.Equal(new[] { 0, 0, 1, 2 }, snapshot.Hours.Select(hour => hour.Route));
        Assert.Equal(new int?[] { 0, 0, 0, null }, snapshot.Hours.Select(hour => hour.Source));
        Assert.Equal(13, snapshot.Hours.Sum(hour => hour.Requests));
        Assert.Equal(start.AddMinutes(4), snapshot.Hours[0].LastSeen);
    }

    [Fact]
    public void Relative_dates_include_the_last_capture_day_and_stop_at_the_next_midnight()
    {
        var last = new DateTime(2024, 3, 1, 17, 12, 0);
        Assert.Equal(new AnalysisWindow(new DateTime(2024, 2, 24), new DateTime(2024, 3, 2)),
            AnalysisWindow.EndingOn(last, 7));
        Assert.Throws<ArgumentException>(() => AnalysisWindow.EndingOn(last, 0));
    }
}
