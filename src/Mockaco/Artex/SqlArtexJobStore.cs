using Dapper;
using Microsoft.Extensions.Options;
using System;
using System.Collections.Generic;
using System.Data.SqlClient;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

namespace Mockaco.Artex
{
    public sealed class SqlArtexJobStore : IArtexJobStore
    {
        public const string ProviderName = "Artex";
        public const string JobName = "ArtexHostTask";

        private readonly ArtexOptions _options;

        public SqlArtexJobStore(IOptions<ArtexOptions> options)
        {
            _options = options.Value;
        }

        public async Task<ArtexHostJob> ClaimAsync(CancellationToken cancellationToken)
        {
            using var connection = new SqlConnection(_options.ConnectionString);
            await connection.OpenAsync(cancellationToken);
            using var transaction = connection.BeginTransaction();

            const string claimSql = @"
DECLARE @LockResult int;
EXEC @LockResult = sys.sp_getapplock @Resource = 'Mockaco.Artex.Claim',
    @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
IF @LockResult < 0 THROW 50001, 'Could not acquire ARTEX claim lock', 1;

DECLARE @JobId bigint;
SELECT @JobId = JobId FROM dbo.Job WHERE Provider = @Provider;
IF @JobId IS NULL
BEGIN
    INSERT dbo.Job (Name, Provider) VALUES (@JobName, @Provider);
    SET @JobId = SCOPE_IDENTITY();
    IF @OnlyNewHosts = 1
    BEGIN
        INSERT INTO dbo.HostJob (HostId, JobId, State, LastError, UpdatedAt)
        SELECT h.HostId, @JobId, 1, N'Skipped pre-existing host', GETDATE()
        FROM dbo.Host h
        WHERE NOT EXISTS (SELECT 1 FROM dbo.HostJob hj WHERE hj.HostId = h.HostId AND hj.JobId = @JobId);
    END;
END;

DECLARE @Id bigint;
SELECT TOP (1) @Id = hj.HostJobId
FROM dbo.HostJob hj WITH (UPDLOCK)
WHERE hj.JobId = @JobId
  AND (hj.State = 0 OR (hj.State = 2 AND hj.LeaseUntil < SYSUTCDATETIME()))
ORDER BY hj.HostJobId;

IF @Id IS NULL
BEGIN
    INSERT INTO dbo.HostJob (HostId, JobId, State)
    SELECT TOP (1) h.HostId, @JobId, 0
    FROM dbo.Host h
    WHERE NOT EXISTS (SELECT 1 FROM dbo.HostJob hj WHERE hj.HostId = h.HostId AND hj.JobId = @JobId)
      AND (@WaitForRecon = 0 OR EXISTS (
          SELECT 1 FROM dbo.HostJob nhj
          JOIN dbo.Job nj ON nj.JobId = nhj.JobId
          WHERE nhj.HostId = h.HostId AND nj.Provider = N'Nmap' AND nhj.State = 1
      ))
    ORDER BY h.HostId;
    IF @@ROWCOUNT > 0 SET @Id = SCOPE_IDENTITY();
END;

IF @Id IS NOT NULL
BEGIN
    UPDATE dbo.HostJob
    SET State = 2,
        LeaseToken = @Token,
        LeaseUntil = DATEADD(second, @LeaseSeconds, SYSUTCDATETIME()),
        UpdatedAt = GETDATE(),
        LastError = NULL
    WHERE HostJobId = @Id;

    SELECT hj.HostJobId, hj.HostId, h.IpAddress AS Target, hj.LeaseToken
    FROM dbo.HostJob hj
    JOIN dbo.Host h ON h.HostId = hj.HostId
    WHERE hj.HostJobId = @Id;
END;";

            var leaseSeconds = checked(_options.RequestTimeoutSeconds + 120);
            var claimed = await connection.QuerySingleOrDefaultAsync<ClaimedRow>(new CommandDefinition(
                claimSql,
                new
                {
                    Provider = ProviderName,
                    JobName,
                    OnlyNewHosts = _options.OnlyNewHosts ? 1 : 0,
                    WaitForRecon = _options.WaitForRecon ? 1 : 0,
                    Token = Guid.NewGuid(),
                    LeaseSeconds = leaseSeconds
                },
                transaction,
                cancellationToken: cancellationToken));

            transaction.Commit();
            if (claimed == null) return null;

            var hostnames = (await connection.QueryAsync<string>(new CommandDefinition(
                "SELECT DISTINCT Hostname FROM dbo.Hostname WHERE HostId = @HostId AND Hostname IS NOT NULL;",
                new { claimed.HostId }, cancellationToken: cancellationToken)))
                .Where(h => !string.IsNullOrWhiteSpace(h))
                .Select(h => h.Trim())
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToArray();

            var ports = (await connection.QueryAsync<PortRow>(new CommandDefinition(@"
SELECT PortNumber, CONVERT(nvarchar(max), DiscoveryDetail) AS DiscoveryDetail
FROM dbo.Discovery
WHERE HostId = @HostId AND DiscoveryType = N'Port' AND PortNumber IS NOT NULL;",
                new { claimed.HostId }, cancellationToken: cancellationToken)))
                .Where(p => p.PortNumber is >= 1 and <= 65535)
                .GroupBy(p => p.PortNumber)
                .Select(g => new ArtexPortService(g.Key, ExtractServiceName(g.First().DiscoveryDetail)))
                .OrderBy(p => p.Port)
                .ToArray();

            return new ArtexHostJob(claimed.HostJobId, claimed.HostId, claimed.Target, claimed.LeaseToken, hostnames, ports);
        }

        public async Task CompleteAsync(ArtexHostJob job, ArtexSyncResult result, CancellationToken cancellationToken)
        {
            using var connection = new SqlConnection(_options.ConnectionString);
            await connection.OpenAsync(cancellationToken);
            using var transaction = connection.BeginTransaction();

            var owned = await connection.ExecuteScalarAsync<int>(new CommandDefinition(@"
SELECT COUNT(*) FROM dbo.HostJob WITH (UPDLOCK, HOLDLOCK)
WHERE HostJobId = @HostJobId AND State = 2 AND LeaseToken = @LeaseToken
  AND LeaseUntil > SYSUTCDATETIME();",
                job, transaction, cancellationToken: cancellationToken));
            if (owned != 1) throw new InvalidOperationException($"ARTEX job {job.HostJobId} lease was lost.");

            if (!string.IsNullOrWhiteSpace(result?.ResponseJson))
            {
                await connection.ExecuteAsync(new CommandDefinition(@"
UPDATE dbo.ReconEvidence
SET StatusCode = @StatusCode, RetrievedAtUtc = @RetrievedAtUtc, ResponseJson = @ResponseJson
WHERE HostJobId = @HostJobId;
IF @@ROWCOUNT = 0
    INSERT dbo.ReconEvidence (HostJobId, StatusCode, RetrievedAtUtc, ResponseJson)
    VALUES (@HostJobId, @StatusCode, @RetrievedAtUtc, @ResponseJson);",
                    new
                    {
                        job.HostJobId,
                        StatusCode = (int?)result.StatusCode,
                        RetrievedAtUtc = DateTime.UtcNow,
                        result.ResponseJson
                    },
                    transaction, cancellationToken: cancellationToken));
            }

            await connection.ExecuteAsync(new CommandDefinition(@"
UPDATE dbo.HostJob
SET State = 1, LeaseToken = NULL, LeaseUntil = NULL, LastError = NULL, UpdatedAt = GETDATE()
WHERE HostJobId = @HostJobId;",
                job, transaction, cancellationToken: cancellationToken));

            transaction.Commit();
        }

        public async Task SkipAsync(ArtexHostJob job, string reason, CancellationToken cancellationToken)
        {
            using var connection = new SqlConnection(_options.ConnectionString);
            await connection.OpenAsync(cancellationToken);
            using var transaction = connection.BeginTransaction();

            await connection.ExecuteAsync(new CommandDefinition(@"
UPDATE dbo.HostJob
SET State = 1, LeaseToken = NULL, LeaseUntil = NULL, LastError = @Reason, UpdatedAt = GETDATE()
WHERE HostJobId = @HostJobId AND State = 2 AND LeaseToken = @LeaseToken;",
                new { job.HostJobId, job.LeaseToken, Reason = $"Skipped: {reason}" },
                transaction, cancellationToken: cancellationToken));

            transaction.Commit();
        }

        public async Task FailAsync(ArtexHostJob job, string error, bool retryable, CancellationToken cancellationToken)
        {
            using var connection = new SqlConnection(_options.ConnectionString);
            await connection.OpenAsync(cancellationToken);
            using var transaction = connection.BeginTransaction();

            await connection.ExecuteAsync(new CommandDefinition(@"
UPDATE dbo.HostJob
SET State = @State, LastError = @Error, LeaseToken = NULL, LeaseUntil = NULL, UpdatedAt = GETDATE()
WHERE HostJobId = @HostJobId AND State = 2 AND LeaseToken = @LeaseToken;",
                new { job.HostJobId, job.LeaseToken, State = retryable ? 0 : 3, Error = error },
                transaction, cancellationToken: cancellationToken));

            transaction.Commit();
        }

        private static string ExtractServiceName(string detail)
        {
            if (string.IsNullOrWhiteSpace(detail)) return string.Empty;
            var firstLine = detail.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault()?.Trim()
                ?? string.Empty;
            var tokens = firstLine.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (tokens.Length == 0) return string.Empty;
            if ((tokens[0].Equals("tcp", StringComparison.OrdinalIgnoreCase)
                || tokens[0].Equals("udp", StringComparison.OrdinalIgnoreCase)) && tokens.Length > 1)
                return tokens[1];
            return tokens[0];
        }

        private sealed class ClaimedRow
        {
            public long HostJobId { get; set; }
            public long HostId { get; set; }
            public string Target { get; set; }
            public Guid LeaseToken { get; set; }
        }

        private sealed class PortRow
        {
            public int PortNumber { get; set; }
            public string DiscoveryDetail { get; set; }
        }
    }
}
