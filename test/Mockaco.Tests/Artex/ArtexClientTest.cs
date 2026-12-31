using Microsoft.Extensions.Options;
using Mockaco.Artex;
using System;
using System.Collections.Generic;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Xunit;

namespace Mockaco.Tests.Artex
{
    public class ArtexClientTest
    {
        [Fact]
        public async Task LogsInUpsertsAssetCreatesTaskAndAttachesAsset()
        {
            var requests = new List<(string Method, string Path, string Auth, string Body)>();
            using var http = CreateClient(async (req, _) =>
            {
                var body = req.Content == null ? string.Empty : await req.Content.ReadAsStringAsync();
                requests.Add((req.Method.Method, req.RequestUri.AbsolutePath, req.Headers.Authorization?.ToString(), body));

                return req.RequestUri.AbsolutePath switch
                {
                    "/api/auth/login" => JsonResponse(HttpStatusCode.OK, "{\"token\":\"jwt-1\"}"),
                    "/api/assets" => JsonResponse(HttpStatusCode.OK, "{\"results\":[{\"index\":0,\"id\":42,\"type\":\"ip\"}],\"errors\":[]}"),
                    "/api/tasks" => JsonResponse(HttpStatusCode.Created, "{\"id\":\"99\",\"status\":\"running\"}"),
                    "/api/tasks/99/assets" => JsonResponse(HttpStatusCode.OK, "{\"attached\":1}"),
                    _ => JsonResponse(HttpStatusCode.NotFound, "{}")
                };
            });

            using var client = new ArtexClient(http, Options.Create(new ArtexOptions
            {
                BaseUrl = "http://192.168.1.3:8787",
                Username = "ARTEX",
                Password = "secret",
                TaskGoalTemplate = "Short goal"
            }));

            var job = new ArtexHostJob(
                10, 20, "::ffff:8.8.8.8", Guid.NewGuid(),
                new[] { "dns.google" },
                new[] { new ArtexPortService(443, "https") });

            var result = await client.FeedHostAndStartTaskAsync(job, CancellationToken.None);

            Assert.Equal(99, result.TaskId);
            Assert.Equal(42, result.AssetId);
            Assert.Equal(201, result.StatusCode);
            Assert.Equal(4, requests.Count);

            Assert.Equal("/api/auth/login", requests[0].Path);
            Assert.Contains("\"username\":\"ARTEX\"", requests[0].Body);

            Assert.Equal("/api/assets", requests[1].Path);
            Assert.Equal("Bearer jwt-1", requests[1].Auth);
            using (var assetDoc = JsonDocument.Parse(requests[1].Body))
            {
                var asset = assetDoc.RootElement.GetProperty("assets")[0];
                Assert.Equal("ip", asset.GetProperty("type").GetString());
                Assert.Equal("8.8.8.8", asset.GetProperty("ip").GetString());
                Assert.Equal("dns.google", asset.GetProperty("bound_domains")[0].GetString());
                Assert.Equal(443, asset.GetProperty("open_ports")[0].GetProperty("port").GetInt32());
            }

            Assert.Equal("/api/tasks", requests[2].Path);
            using (var taskDoc = JsonDocument.Parse(requests[2].Body))
            {
                var goal = taskDoc.RootElement.GetProperty("goal").GetString();
                Assert.Contains("8.8.8.8", goal);
                Assert.True(goal.Length >= 80);
                Assert.True(taskDoc.RootElement.GetProperty("turbo").GetBoolean());
            }

            Assert.Equal("/api/tasks/99/assets", requests[3].Path);
            Assert.Contains("\"asset_ids\":[42]", requests[3].Body);
        }

        [Fact]
        public async Task RespectsExplicitTurboOptionWhenDisabled()
        {
            string taskBody = null;
            using var http = CreateClient(async (req, _) =>
            {
                if (req.RequestUri.AbsolutePath == "/api/tasks")
                    taskBody = await req.Content.ReadAsStringAsync();

                return req.RequestUri.AbsolutePath switch
                {
                    "/api/assets" => JsonResponse(HttpStatusCode.OK, "{\"results\":[{\"index\":0,\"id\":5,\"type\":\"ip\"}]}"),
                    "/api/tasks" => JsonResponse(HttpStatusCode.Created, "{\"id\":\"78\"}"),
                    "/api/tasks/78/assets" => JsonResponse(HttpStatusCode.OK, "{\"attached\":1}"),
                    _ => JsonResponse(HttpStatusCode.NotFound, "{}")
                };
            });

            using var client = new ArtexClient(http, Options.Create(new ArtexOptions
            {
                BaseUrl = "http://192.168.1.3:8787",
                Token = "static-jwt",
                Turbo = false
            }));

            var job = new ArtexHostJob(1, 2, "8.8.4.4", Guid.NewGuid(), Array.Empty<string>(), Array.Empty<ArtexPortService>());
            await client.FeedHostAndStartTaskAsync(job, CancellationToken.None);

            using var doc = JsonDocument.Parse(taskBody);
            Assert.False(doc.RootElement.GetProperty("turbo").GetBoolean());
        }

        [Fact]
        public async Task RefreshesJwtOnceOnUnauthorized()
        {
            var logins = 0;
            var assetCalls = 0;
            using var http = CreateClient((req, _) =>
            {
                if (req.RequestUri.AbsolutePath == "/api/auth/login")
                {
                    var n = Interlocked.Increment(ref logins);
                    return Task.FromResult(JsonResponse(HttpStatusCode.OK, $"{{\"token\":\"jwt-{n}\"}}"));
                }
                if (req.RequestUri.AbsolutePath == "/api/assets")
                {
                    if (Interlocked.Increment(ref assetCalls) == 1)
                        return Task.FromResult(JsonResponse(HttpStatusCode.Unauthorized, "{\"error\":\"expired\"}"));
                    Assert.Equal("Bearer jwt-1", req.Headers.Authorization?.ToString());
                    return Task.FromResult(JsonResponse(HttpStatusCode.OK, "{\"results\":[{\"index\":0,\"id\":7,\"type\":\"ip\"}]}"));
                }
                if (req.RequestUri.AbsolutePath == "/api/tasks")
                    return Task.FromResult(JsonResponse(HttpStatusCode.Created, "{\"id\":12}"));
                if (req.RequestUri.AbsolutePath == "/api/tasks/12/assets")
                    return Task.FromResult(JsonResponse(HttpStatusCode.OK, "{\"attached\":1}"));
                return Task.FromResult(JsonResponse(HttpStatusCode.NotFound, "{}"));
            });

            using var client = new ArtexClient(http, Options.Create(new ArtexOptions
            {
                BaseUrl = "http://192.168.1.3:8787",
                Password = "secret",
                Token = "stale-jwt"
            }));

            var job = new ArtexHostJob(1, 2, "1.1.1.1", Guid.NewGuid(), Array.Empty<string>(), Array.Empty<ArtexPortService>());
            var result = await client.FeedHostAndStartTaskAsync(job, CancellationToken.None);

            Assert.Equal(12, result.TaskId);
            Assert.Equal(7, result.AssetId);
            Assert.Equal(1, logins);
            Assert.Equal(2, assetCalls);
        }

        [Fact]
        public async Task AttachFailureAfterTaskCreationRecordsWarningWithoutThrowing()
        {
            using var http = CreateClient((req, _) => req.RequestUri.AbsolutePath switch
            {
                "/api/assets" => Task.FromResult(JsonResponse(HttpStatusCode.OK, "{\"results\":[{\"index\":0,\"id\":5,\"type\":\"ip\"}]}")),
                "/api/tasks" => Task.FromResult(JsonResponse(HttpStatusCode.Created, "{\"id\":\"77\"}")),
                "/api/tasks/77/assets" => Task.FromResult(JsonResponse(HttpStatusCode.InternalServerError, "{\"error\":\"boom\"}")),
                _ => Task.FromResult(JsonResponse(HttpStatusCode.NotFound, "{}"))
            });

            using var client = new ArtexClient(http, Options.Create(new ArtexOptions
            {
                BaseUrl = "http://192.168.1.3:8787",
                Token = "static-jwt"
            }));

            var job = new ArtexHostJob(1, 2, "8.8.4.4", Guid.NewGuid(), Array.Empty<string>(), Array.Empty<ArtexPortService>());
            var result = await client.FeedHostAndStartTaskAsync(job, CancellationToken.None);

            Assert.Equal(77, result.TaskId);
            Assert.Equal(5, result.AssetId);
            Assert.Contains("attach_warning", result.ResponseJson);
            Assert.Contains("500", result.ResponseJson);
        }

        internal static HttpClient CreateClient(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> handler) =>
            new(new DelegateHandler(handler));

        internal static HttpResponseMessage JsonResponse(HttpStatusCode status, string json) =>
            new(status) { Content = new StringContent(json, Encoding.UTF8, "application/json") };

        private sealed class DelegateHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> send)
            : HttpMessageHandler
        {
            protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
                send(request, cancellationToken);
        }
    }
}
