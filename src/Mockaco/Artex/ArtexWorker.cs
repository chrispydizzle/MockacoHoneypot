using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using System;
using System.Threading;
using System.Threading.Tasks;

namespace Mockaco.Artex
{
    public sealed class ArtexWorker(
        IArtexJobStore store,
        IArtexClient client,
        IOptions<ArtexOptions> options,
        ILogger<ArtexWorker> logger) : BackgroundService
    {
        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            var settings = options.Value;
            if (!settings.Enabled)
            {
                logger.LogInformation("ARTEX integration is disabled via configuration.");
                return;
            }
            if (string.IsNullOrWhiteSpace(settings.BaseUrl))
            {
                logger.LogInformation("ARTEX integration is disabled; no BaseUrl configured.");
                return;
            }
            if (string.IsNullOrWhiteSpace(settings.Password) && string.IsNullOrWhiteSpace(settings.Token))
            {
                logger.LogInformation("ARTEX integration is disabled; configure Artex:Password or Artex:Token to enable.");
                return;
            }

            logger.LogInformation("ARTEX integration enabled targeting {BaseUrl} (OnlyNewHosts={OnlyNewHosts}, WaitForRecon={WaitForRecon})",
                settings.BaseUrl, settings.OnlyNewHosts, settings.WaitForRecon);

            var backoff = settings.RetryDelaySeconds;
            while (!stoppingToken.IsCancellationRequested)
            {
                ArtexHostJob job = null;
                var delay = TimeSpan.FromSeconds(settings.RequestIntervalSeconds);
                var pause = false;
                try
                {
                    job = await store.ClaimAsync(stoppingToken);
                    if (job == null)
                    {
                        delay = TimeSpan.FromSeconds(settings.PollIntervalSeconds);
                    }
                    else if (settings.SkipNonPublicAddresses
                        && ArtexAddressPolicy.GetNonPublicReason(job.Target) is { } skipReason)
                    {
                        await store.SkipAsync(job, skipReason, stoppingToken);
                        logger.LogDebug("ARTEX job {JobId} for {Target} skipped: {Reason}",
                            job.HostJobId, job.Target, skipReason);
                        delay = TimeSpan.Zero;
                    }
                    else
                    {
                        var result = await client.FeedHostAndStartTaskAsync(job, stoppingToken);
                        await store.CompleteAsync(job, result, stoppingToken);
                        backoff = settings.RetryDelaySeconds;
                        logger.LogInformation("ARTEX job {JobId} for {Target} completed: task #{TaskId}, asset #{AssetId}",
                            job.HostJobId, job.Target, result.TaskId, result.AssetId);
                    }
                }
                catch (Exception exception)
                {
                    var cancelled = exception is OperationCanceledException && stoppingToken.IsCancellationRequested;
                    var artex = exception as ArtexClientException;
                    var retry = cancelled || artex?.Retryable == true || job == null;
                    pause = artex?.Pause == true;

                    if (!cancelled)
                        logger.LogWarning("ARTEX job {JobId} for {Target}: {Error}",
                            job?.HostJobId, job?.Target, exception.Message);

                    if (job != null)
                    {
                        using var cleanup = new CancellationTokenSource(TimeSpan.FromSeconds(10));
                        try
                        {
                            await store.FailAsync(job, exception.Message, retry, cleanup.Token);
                        }
                        catch (Exception failure)
                        {
                            logger.LogError(failure, "Could not release ARTEX job {JobId}; its lease will expire", job.HostJobId);
                        }
                    }

                    if (stoppingToken.IsCancellationRequested) return;
                    if (retry)
                    {
                        delay = TimeSpan.FromSeconds(Math.Max(settings.RequestIntervalSeconds, backoff));
                        if (artex?.RetryAfter is { } retryAfter && retryAfter > delay) delay = retryAfter;
                        backoff = Math.Min(backoff * 2, settings.MaxRetryDelaySeconds);
                    }
                }

                if (delay > TimeSpan.Zero || pause)
                {
                    try { await Task.Delay(pause ? Timeout.InfiniteTimeSpan : delay, stoppingToken); }
                    catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
                }
            }
        }
    }
}
