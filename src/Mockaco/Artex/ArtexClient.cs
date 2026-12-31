using Microsoft.Extensions.Options;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace Mockaco.Artex
{
    public sealed class ArtexClient : IArtexClient, IDisposable
    {
        private const int GoalMinLength = 80;

        private readonly HttpClient _client;
        private readonly ArtexOptions _options;
        private readonly string _baseUrl;
        private readonly SemaphoreSlim _authLock = new(1, 1);
        private string _cachedToken;

        public ArtexClient(HttpClient client, IOptions<ArtexOptions> options)
        {
            _client = client;
            _options = options.Value;
            _baseUrl = (_options.BaseUrl ?? string.Empty).Trim().TrimEnd('/');
            if (!string.IsNullOrWhiteSpace(_options.Token))
                _cachedToken = _options.Token.Trim();
        }

        public async Task<ArtexSyncResult> FeedHostAndStartTaskAsync(ArtexHostJob job, CancellationToken cancellationToken)
        {
            if (job == null) throw new ArgumentNullException(nameof(job));
            if (!ArtexAddressPolicy.TryNormalizeIp(job.Target, out var target))
                throw new ArtexClientException($"Invalid host IP address '{job.Target}'.", retryable: false);

            var assetId = await UpsertIpAssetAsync(target, job.Hostnames, job.OpenPorts, cancellationToken);
            var (taskId, taskStatusCode, taskResponseJson) = await CreateTaskAsync(target, job.Hostnames, job.OpenPorts, cancellationToken);

            string attachWarning = null;
            if (assetId.HasValue)
            {
                try
                {
                    await AttachAssetToTaskAsync(taskId, assetId.Value, cancellationToken);
                }
                catch (ArtexClientException ex)
                {
                    // The task is already running in ARTEX; record the attach warning rather than retrying and duplicating the task.
                    attachWarning = ex.Message;
                }
            }

            var evidence = JsonSerializer.Serialize(new
            {
                task_id = taskId,
                asset_id = assetId,
                target,
                attach_warning = attachWarning,
                task_response = TryParseRawJson(taskResponseJson)
            });

            return new ArtexSyncResult(taskId, assetId, taskStatusCode, evidence);
        }

        private async Task<long?> UpsertIpAssetAsync(string target, IReadOnlyList<string> hostnames,
            IReadOnlyList<ArtexPortService> openPorts, CancellationToken cancellationToken)
        {
            var payload = new
            {
                task_id = 0,
                assets = new[]
                {
                    new
                    {
                        type = "ip",
                        ip = target,
                        bound_domains = hostnames?.Count > 0 ? hostnames : null,
                        open_ports = openPorts?.Count > 0
                            ? openPorts.Select(p => new { port = p.Port, service = p.Service }).ToArray()
                            : null
                    }
                }
            };

            var (status, body) = await SendAuthenticatedJsonAsync(HttpMethod.Post, "/api/assets", payload, cancellationToken);
            if (status < 200 || status >= 300)
                throw BuildHttpException("ARTEX POST /api/assets", status, body, null);

            try
            {
                using var doc = JsonDocument.Parse(body);
                if (doc.RootElement.TryGetProperty("results", out var results) && results.ValueKind == JsonValueKind.Array)
                {
                    foreach (var item in results.EnumerateArray())
                    {
                        if (item.TryGetProperty("id", out var idElement) && idElement.TryGetInt64(out var id))
                            return id;
                    }
                }
                if (doc.RootElement.TryGetProperty("errors", out var errors) && errors.ValueKind == JsonValueKind.Array && errors.GetArrayLength() > 0)
                    throw new ArtexClientException($"ARTEX rejected asset '{target}': {errors.GetRawText()}", retryable: false);
                return null;
            }
            catch (JsonException ex)
            {
                throw new ArtexClientException("ARTEX POST /api/assets returned malformed JSON.", retryable: true, innerException: ex);
            }
        }

        private async Task<(long TaskId, int StatusCode, string Body)> CreateTaskAsync(string target,
            IReadOnlyList<string> hostnames, IReadOnlyList<ArtexPortService> openPorts, CancellationToken cancellationToken)
        {
            var context = BuildHostContext(hostnames, openPorts);
            var name = ApplyTemplate(_options.TaskNameTemplate, target, context);
            var description = ApplyTemplate(_options.TaskDescriptionTemplate, target, context);
            var goal = EnsureValidGoal(ApplyTemplate(_options.TaskGoalTemplate, target, context), target);

            var payload = new Dictionary<string, object>
            {
                ["name"] = name,
                ["description"] = description,
                ["goal"] = goal,
                ["timeout_seconds"] = Math.Max(0, _options.TimeoutSeconds)
            };
            if (_options.CategoryId.HasValue) payload["category_id"] = _options.CategoryId.Value;
            if (_options.CompanyIds is { Length: > 0 }) payload["company_ids"] = _options.CompanyIds;
            if (_options.LlmProfileIds is { Length: > 0 }) payload["llm_profile_ids"] = _options.LlmProfileIds;
            if (_options.SeedFirstIntent.HasValue) payload["seed_first_intent"] = _options.SeedFirstIntent.Value;
            if (_options.CoverageEnabled.HasValue) payload["coverage_enabled"] = _options.CoverageEnabled.Value;
            if (_options.TargetGate.HasValue) payload["target_gate"] = _options.TargetGate.Value;
            if (_options.Turbo.HasValue) payload["turbo"] = _options.Turbo.Value;

            var (status, body) = await SendAuthenticatedJsonAsync(HttpMethod.Post, "/api/tasks", payload, cancellationToken);
            if (status < 200 || status >= 300)
                throw BuildHttpException("ARTEX POST /api/tasks", status, body, null);

            try
            {
                using var doc = JsonDocument.Parse(body);
                if (!doc.RootElement.TryGetProperty("id", out var idElement))
                    throw new ArtexClientException("ARTEX POST /api/tasks response did not contain a task id.", retryable: false);

                long taskId;
                if (idElement.ValueKind == JsonValueKind.Number && idElement.TryGetInt64(out taskId))
                    return (taskId, status, body);
                if (idElement.ValueKind == JsonValueKind.String && long.TryParse(idElement.GetString(), out taskId))
                    return (taskId, status, body);

                throw new ArtexClientException($"ARTEX POST /api/tasks returned unparseable task id: {idElement.GetRawText()}", retryable: false);
            }
            catch (JsonException ex)
            {
                throw new ArtexClientException("ARTEX POST /api/tasks returned malformed JSON.", retryable: true, innerException: ex);
            }
        }

        private async Task AttachAssetToTaskAsync(long taskId, long assetId, CancellationToken cancellationToken)
        {
            var payload = new
            {
                asset_ids = new[] { assetId },
                source_summary = "Fed by MockacoHoneypot"
            };

            var (status, body) = await SendAuthenticatedJsonAsync(
                HttpMethod.Post, $"/api/tasks/{taskId}/assets", payload, cancellationToken);
            if (status < 200 || status >= 300)
                throw BuildHttpException($"ARTEX POST /api/tasks/{taskId}/assets", status, body, null);
        }

        private async Task<(int StatusCode, string Body)> SendAuthenticatedJsonAsync(
            HttpMethod method, string relativePath, object payload, CancellationToken cancellationToken)
        {
            var token = await GetTokenAsync(forceRefresh: false, cancellationToken);
            var (status, body, retryAfter) = await SendJsonOnceAsync(method, relativePath, payload, token, cancellationToken);

            if (status == 401 && !string.IsNullOrWhiteSpace(_options.Password))
            {
                token = await GetTokenAsync(forceRefresh: true, cancellationToken);
                (status, body, retryAfter) = await SendJsonOnceAsync(method, relativePath, payload, token, cancellationToken);
            }

            if (status is 401 or 403)
                throw new ArtexClientException(
                    $"ARTEX HTTP {status} on {relativePath}: authentication rejected; check Artex:Password or Artex:Token.",
                    retryable: true, pause: true);

            if (status == 429 || status == 408 || status >= 500)
                throw BuildHttpException($"ARTEX {method.Method} {relativePath}", status, body, retryAfter);

            return (status, body);
        }

        private async Task<(int StatusCode, string Body, TimeSpan? RetryAfter)> SendJsonOnceAsync(
            HttpMethod method, string relativePath, object payload, string bearerToken, CancellationToken cancellationToken)
        {
            var json = JsonSerializer.Serialize(payload, new JsonSerializerOptions
            {
                DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull
            });
            using var request = new HttpRequestMessage(method, _baseUrl + relativePath)
            {
                Content = new StringContent(json, Encoding.UTF8, "application/json")
            };
            if (!string.IsNullOrWhiteSpace(bearerToken))
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", bearerToken);

            try
            {
                using var response = await _client.SendAsync(request, cancellationToken);
                var body = await response.Content.ReadAsStringAsync(cancellationToken);
                var retryAfter = ExtractRetryAfter(response);
                return ((int)response.StatusCode, body, retryAfter);
            }
            catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
            {
                throw new ArtexClientException($"ARTEX request to {relativePath} timed out; will retry.", retryable: true);
            }
            catch (Exception ex) when (ex is HttpRequestException or IOException)
            {
                throw new ArtexClientException($"ARTEX network request to {relativePath} failed: {ex.Message}", retryable: true, innerException: ex);
            }
        }

        private async Task<string> GetTokenAsync(bool forceRefresh, CancellationToken cancellationToken)
        {
            if (!forceRefresh && !string.IsNullOrWhiteSpace(_cachedToken))
                return _cachedToken;

            await _authLock.WaitAsync(cancellationToken);
            try
            {
                if (!forceRefresh && !string.IsNullOrWhiteSpace(_cachedToken))
                    return _cachedToken;

                if (string.IsNullOrWhiteSpace(_options.Password))
                {
                    if (!string.IsNullOrWhiteSpace(_options.Token))
                    {
                        _cachedToken = _options.Token.Trim();
                        return _cachedToken;
                    }
                    throw new ArtexClientException("ARTEX password or token is not configured.", retryable: true, pause: true);
                }

                var loginPayload = new
                {
                    username = string.IsNullOrWhiteSpace(_options.Username) ? "ARTEX" : _options.Username.Trim(),
                    password = _options.Password
                };
                var (status, body, retryAfter) = await SendJsonOnceAsync(
                    HttpMethod.Post, "/api/auth/login", loginPayload, null, cancellationToken);

                if (status is 401 or 403)
                    throw new ArtexClientException(
                        $"ARTEX login failed (HTTP {status}): check Artex:Username and Artex:Password.",
                        retryable: true, pause: true);
                if (status == 429 || status == 408 || status >= 500)
                    throw BuildHttpException("ARTEX POST /api/auth/login", status, body, retryAfter);
                if (status < 200 || status >= 300)
                    throw BuildHttpException("ARTEX POST /api/auth/login", status, body, retryAfter);

                try
                {
                    using var doc = JsonDocument.Parse(body);
                    if (!doc.RootElement.TryGetProperty("token", out var tokenElement)
                        || tokenElement.ValueKind != JsonValueKind.String
                        || string.IsNullOrWhiteSpace(tokenElement.GetString()))
                        throw new ArtexClientException("ARTEX login response did not include a token.", retryable: true);

                    _cachedToken = tokenElement.GetString();
                    return _cachedToken;
                }
                catch (JsonException ex)
                {
                    throw new ArtexClientException("ARTEX login returned malformed JSON.", retryable: true, innerException: ex);
                }
            }
            finally
            {
                _authLock.Release();
            }
        }

        private static string BuildHostContext(IReadOnlyList<string> hostnames, IReadOnlyList<ArtexPortService> openPorts)
        {
            var parts = new List<string>();
            if (hostnames is { Count: > 0 })
                parts.Add("Known hostnames: " + string.Join(", ", hostnames.Take(10)) + ".");
            if (openPorts is { Count: > 0 })
            {
                var summary = string.Join(", ", openPorts.Take(20)
                    .Select(p => string.IsNullOrWhiteSpace(p.Service) ? p.Port.ToString() : $"{p.Port}/{p.Service}"));
                parts.Add("Observed open ports: " + summary + ".");
            }
            return parts.Count == 0 ? string.Empty : " " + string.Join(" ", parts);
        }

        private static string ApplyTemplate(string template, string target, string context)
        {
            var value = string.IsNullOrWhiteSpace(template) ? target : template;
            return value
                .Replace("{target}", target, StringComparison.OrdinalIgnoreCase)
                .Replace("{context}", context, StringComparison.OrdinalIgnoreCase)
                .Trim();
        }

        private static string EnsureValidGoal(string goal, string target)
        {
            var normalized = goal?.Trim() ?? string.Empty;
            if (!normalized.Contains(target, StringComparison.OrdinalIgnoreCase))
                normalized = $"Target host {target}. {normalized}".Trim();
            if (normalized.Length < GoalMinLength)
                normalized = $"{normalized} Perform reconnaissance, service enumeration, and verified vulnerability assessment against {target}.".Trim();
            return normalized;
        }

        private static TimeSpan? ExtractRetryAfter(HttpResponseMessage response)
        {
            var retryAfter = response.Headers.RetryAfter?.Delta
                ?? (response.Headers.RetryAfter?.Date - DateTimeOffset.UtcNow);
            if (retryAfter < TimeSpan.Zero) retryAfter = TimeSpan.Zero;
            return retryAfter;
        }

        private static ArtexClientException BuildHttpException(string operation, int status, string body, TimeSpan? retryAfter)
        {
            var snippet = string.IsNullOrWhiteSpace(body) ? string.Empty
                : body.Length <= 300 ? ": " + body.Trim() : ": " + body[..300].Trim() + "...";
            var retryable = status == 429 || status == 408 || status >= 500;
            return new ArtexClientException($"{operation} failed with HTTP {status}{snippet}",
                retryable: retryable, retryAfter: retryAfter);
        }

        private static object TryParseRawJson(string json)
        {
            try { return JsonSerializer.Deserialize<JsonElement>(json); }
            catch { return json; }
        }

        public void Dispose()
        {
            _authLock.Dispose();
            _client.Dispose();
        }
    }
}
