using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Mockaco.Artex;
using Moq;
using System;
using System.Threading;
using System.Threading.Tasks;
using Xunit;

namespace Mockaco.Tests.Artex
{
    public class ArtexWorkerTest
    {
        [Fact]
        public async Task WithoutCredentialsDoesNotClaimOrSend()
        {
            var store = new Mock<IArtexJobStore>(MockBehavior.Strict);
            var client = new Mock<IArtexClient>(MockBehavior.Strict);
            using var worker = new ArtexWorker(store.Object, client.Object,
                Options.Create(new ArtexOptions { BaseUrl = "http://192.168.1.3:8787" }),
                NullLogger<ArtexWorker>.Instance);

            await worker.StartAsync(CancellationToken.None);
            await worker.ExecuteTask.WaitAsync(TimeSpan.FromSeconds(3));
            store.VerifyNoOtherCalls();
            client.VerifyNoOtherCalls();
        }

        [Fact]
        public async Task SkipsNonPublicAddressesWhenConfigured()
        {
            var job = new ArtexHostJob(1, 1, "192.168.1.50", Guid.NewGuid(),
                Array.Empty<string>(), Array.Empty<ArtexPortService>());
            var skipped = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            var store = new Mock<IArtexJobStore>();
            store.SetupSequence(s => s.ClaimAsync(It.IsAny<CancellationToken>()))
                .ReturnsAsync(job)
                .ReturnsAsync((ArtexHostJob)null);
            store.Setup(s => s.SkipAsync(job, It.IsAny<string>(), It.IsAny<CancellationToken>()))
                .Returns(() => { skipped.TrySetResult(true); return Task.CompletedTask; });

            var client = new Mock<IArtexClient>(MockBehavior.Strict);
            using var worker = CreateWorker(store.Object, client.Object);
            try
            {
                await worker.StartAsync(CancellationToken.None);
                await skipped.Task.WaitAsync(TimeSpan.FromSeconds(3));
            }
            finally { await worker.StopAsync(CancellationToken.None).WaitAsync(TimeSpan.FromSeconds(3)); }

            store.Verify(s => s.SkipAsync(job, It.Is<string>(r => r.Contains("Private")), It.IsAny<CancellationToken>()), Times.Once);
            client.VerifyNoOtherCalls();
        }

        [Fact]
        public async Task TransientFailureRetriesThenCompletes()
        {
            var job = new ArtexHostJob(1, 1, "8.8.8.8", Guid.NewGuid(),
                Array.Empty<string>(), Array.Empty<ArtexPortService>());
            var completed = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            var store = new Mock<IArtexJobStore>();
            store.Setup(s => s.ClaimAsync(It.IsAny<CancellationToken>())).ReturnsAsync(job);
            store.Setup(s => s.FailAsync(job, It.IsAny<string>(), true, It.IsAny<CancellationToken>()))
                .Returns(Task.CompletedTask);
            store.Setup(s => s.CompleteAsync(job, It.IsAny<ArtexSyncResult>(), It.IsAny<CancellationToken>()))
                .Returns(() => { completed.TrySetResult(true); return Task.CompletedTask; });

            var attempts = 0;
            var client = new Mock<IArtexClient>();
            client.Setup(c => c.FeedHostAndStartTaskAsync(job, It.IsAny<CancellationToken>()))
                .Returns(() =>
                {
                    if (Interlocked.Increment(ref attempts) == 1)
                        return Task.FromException<ArtexSyncResult>(new ArtexClientException("HTTP 503", retryable: true));
                    return Task.FromResult(new ArtexSyncResult(55, 11, 201, "{}"));
                });

            using var worker = CreateWorker(store.Object, client.Object);
            try
            {
                await worker.StartAsync(CancellationToken.None);
                await completed.Task.WaitAsync(TimeSpan.FromSeconds(3));
            }
            finally { await worker.StopAsync(CancellationToken.None).WaitAsync(TimeSpan.FromSeconds(3)); }

            Assert.Equal(2, attempts);
            store.Verify(s => s.FailAsync(job, It.IsAny<string>(), true, It.IsAny<CancellationToken>()), Times.Once);
            store.Verify(s => s.CompleteAsync(job, It.Is<ArtexSyncResult>(r => r.TaskId == 55), It.IsAny<CancellationToken>()), Times.Once);
        }

        [Fact]
        public async Task ShutdownCancelsInFlightSyncAndReleasesLease()
        {
            var started = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            var job = new ArtexHostJob(1, 1, "1.1.1.1", Guid.NewGuid(),
                Array.Empty<string>(), Array.Empty<ArtexPortService>());
            var store = new Mock<IArtexJobStore>();
            store.Setup(s => s.ClaimAsync(It.IsAny<CancellationToken>())).ReturnsAsync(job);

            var client = new Mock<IArtexClient>();
            client.Setup(c => c.FeedHostAndStartTaskAsync(job, It.IsAny<CancellationToken>()))
                .Returns<ArtexHostJob, CancellationToken>(async (_, ct) =>
                {
                    started.TrySetResult(true);
                    await Task.Delay(Timeout.Infinite, ct);
                    return new ArtexSyncResult(1, 1, 201, "{}");
                });

            using var worker = CreateWorker(store.Object, client.Object);
            try
            {
                await worker.StartAsync(CancellationToken.None);
                await started.Task.WaitAsync(TimeSpan.FromSeconds(3));
            }
            finally { await worker.StopAsync(CancellationToken.None).WaitAsync(TimeSpan.FromSeconds(3)); }

            store.Verify(s => s.FailAsync(job, It.IsAny<string>(), true, It.IsAny<CancellationToken>()), Times.Once);
            store.Verify(s => s.CompleteAsync(It.IsAny<ArtexHostJob>(), It.IsAny<ArtexSyncResult>(), It.IsAny<CancellationToken>()), Times.Never);
        }

        private static ArtexWorker CreateWorker(IArtexJobStore store, IArtexClient client) =>
            new(store, client, Options.Create(new ArtexOptions
            {
                BaseUrl = "http://192.168.1.3:8787",
                Token = "test-jwt",
                RequestIntervalSeconds = 0.05,
                PollIntervalSeconds = 0.05,
                RetryDelaySeconds = 0.05,
                MaxRetryDelaySeconds = 0.1
            }), NullLogger<ArtexWorker>.Instance);
    }
}
