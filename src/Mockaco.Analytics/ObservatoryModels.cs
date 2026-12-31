namespace Mockaco.Analytics;

public sealed record TimelineBucket(string Bucket, string StartDate, string EndDate, long Requests,
    long UniqueHosts, long BodyRequests);

public sealed record MethodBreakdown(string Method, long Requests, long UniqueHosts, long BodyRequests);

public sealed record TargetHostBreakdown(string TargetHost, long Requests, long UniqueHosts);

public sealed record ProviderCoverage(string Provider, long Pending, long Completed, long Running,
    long Failed, long EvidenceRecords);

public sealed record ExplorerTimeline(
    IReadOnlyList<TimelineBucket> Months,
    IReadOnlyList<TimelineBucket> RecentDays,
    IReadOnlyList<MethodBreakdown> Methods,
    IReadOnlyList<TargetHostBreakdown> TargetHosts,
    IReadOnlyList<ProviderCoverage> Providers,
    DateTimeOffset LoadedAt);

public sealed record GeoCluster(
    string Key,
    string Country,
    string? City,
    double Latitude,
    double Longitude,
    long HostCount,
    long RequestCount,
    long CveHostCount,
    string? TopOrg,
    IReadOnlyList<long> SampleHostIds);

public sealed record GeoCountry(string Country, long HostCount, long RequestCount, long CveHostCount);

public sealed record ExplorerGeo(
    IReadOnlyList<GeoCluster> Clusters,
    IReadOnlyList<GeoCountry> Countries,
    long TotalGeolocatedHosts,
    long TotalGeolocatedRequests,
    DateTimeOffset LoadedAt);

public sealed record PortExposure(
    int PortNumber,
    long DistinctHosts,
    long Observations,
    long NmapObservations,
    long ShodanObservations,
    string? TopService);

public sealed record CveExposure(
    string CveId,
    long HostCount,
    double? MaxCvss,
    long VerifiedHosts,
    string? Summary,
    IReadOnlyList<long> SampleHostIds);

public sealed record CvssBand(string Key, string Label, long DistinctCves, long HostAssociations);

public sealed record AttackListItem(
    long AttackId,
    long HostId,
    string IpAddress,
    string AttackName,
    int AttackType,
    int Status,
    DateTime CreatedAt,
    bool? Success,
    string? ErrorMessage);

public sealed record AttackOverview(
    bool Available,
    long TotalAttacks,
    long DistinctHosts,
    long Succeeded,
    long Failed,
    long FindingsCount,
    IReadOnlyList<AttackListItem> RecentAttacks);

public sealed record ExplorerSurface(
    IReadOnlyList<PortExposure> Ports,
    IReadOnlyList<CveExposure> Vulnerabilities,
    IReadOnlyList<CvssBand> CvssBands,
    AttackOverview Attacks,
    DateTimeOffset LoadedAt);

public sealed record PayloadItem(
    long RequestId,
    long? HostId,
    string? IpAddress,
    string Method,
    string Target,
    string? QueryString,
    string? TargetHost,
    string? ContentType,
    long BodyLength,
    DateTime CreatedDate,
    string EncodingGuess,
    string Preview);

public sealed record PayloadCollection(
    IReadOnlyList<PayloadItem> Items,
    IReadOnlyList<CollectionFacet> Methods,
    IReadOnlyList<CollectionFacet> ContentTypes,
    long Total,
    int Page,
    int PageSize,
    DateTimeOffset LoadedAt);

public sealed record RequestBodyDetail(
    long RequestId,
    long? HostId,
    string? IpAddress,
    string Method,
    string Target,
    string? QueryString,
    string? TargetHost,
    string? ContentType,
    DateTime CreatedDate,
    long BodyLength,
    string EncodingGuess,
    string? DecodedText,
    string Base64);

public sealed record HostAttackFinding(
    long FindingId,
    string FindingType,
    string Severity,
    string Title,
    string? Description,
    string? Evidence,
    bool Exploitable);

public sealed record HostAttackRecord(
    long AttackId,
    string AttackName,
    int AttackType,
    int Status,
    DateTime CreatedAt,
    DateTime UpdatedAt,
    string? Result,
    bool? Success,
    string? Response,
    string? ErrorMessage,
    IReadOnlyList<HostAttackFinding> Findings);
