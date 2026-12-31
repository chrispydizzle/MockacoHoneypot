using System;
using System.Collections.Generic;
using System.Net;
using System.Net.Sockets;
using System.Threading;
using System.Threading.Tasks;

namespace Mockaco.Artex
{
    public sealed record ArtexPortService(int Port, string Service);

    public sealed record ArtexHostJob(
        long HostJobId,
        long HostId,
        string Target,
        Guid LeaseToken,
        IReadOnlyList<string> Hostnames,
        IReadOnlyList<ArtexPortService> OpenPorts);

    public sealed record ArtexSyncResult(
        long TaskId,
        long? AssetId,
        int StatusCode,
        string ResponseJson);

    public interface IArtexJobStore
    {
        Task<ArtexHostJob> ClaimAsync(CancellationToken cancellationToken);
        Task CompleteAsync(ArtexHostJob job, ArtexSyncResult result, CancellationToken cancellationToken);
        Task SkipAsync(ArtexHostJob job, string reason, CancellationToken cancellationToken);
        Task FailAsync(ArtexHostJob job, string error, bool retryable, CancellationToken cancellationToken);
    }

    public interface IArtexClient
    {
        Task<ArtexSyncResult> FeedHostAndStartTaskAsync(ArtexHostJob job, CancellationToken cancellationToken);
    }

    public sealed class ArtexClientException : Exception
    {
        public bool Retryable { get; }
        public bool Pause { get; }
        public TimeSpan? RetryAfter { get; }

        public ArtexClientException(string message, bool retryable = true, bool pause = false,
            TimeSpan? retryAfter = null, Exception innerException = null) : base(message, innerException)
        {
            Retryable = retryable;
            Pause = pause;
            RetryAfter = retryAfter;
        }
    }

    public static class ArtexAddressPolicy
    {
        private static readonly (IPNetwork Network, string Reason)[] NonPublicRanges =
        {
            (IPNetwork.Parse("0.0.0.0/8"), "Unspecified / this network"),
            (IPNetwork.Parse("10.0.0.0/8"), "Private-use"),
            (IPNetwork.Parse("100.64.0.0/10"), "Shared address space"),
            (IPNetwork.Parse("127.0.0.0/8"), "Loopback"),
            (IPNetwork.Parse("169.254.0.0/16"), "Link-local"),
            (IPNetwork.Parse("172.16.0.0/12"), "Private-use"),
            (IPNetwork.Parse("192.0.0.0/24"), "Reserved protocol assignment"),
            (IPNetwork.Parse("192.0.2.0/24"), "Documentation"),
            (IPNetwork.Parse("192.88.99.0/24"), "Deprecated relay assignment"),
            (IPNetwork.Parse("192.168.0.0/16"), "Private-use"),
            (IPNetwork.Parse("198.18.0.0/15"), "Benchmark"),
            (IPNetwork.Parse("198.51.100.0/24"), "Documentation"),
            (IPNetwork.Parse("203.0.113.0/24"), "Documentation"),
            (IPNetwork.Parse("224.0.0.0/4"), "Multicast"),
            (IPNetwork.Parse("240.0.0.0/4"), "Reserved / broadcast"),
            (IPNetwork.Parse("::/128"), "Unspecified"),
            (IPNetwork.Parse("::1/128"), "Loopback"),
            (IPNetwork.Parse("fc00::/7"), "Unique-local"),
            (IPNetwork.Parse("fe80::/10"), "Link-local"),
            (IPNetwork.Parse("ff00::/8"), "Multicast")
        };

        private static readonly IPNetwork GlobalUnicastV6 = IPNetwork.Parse("2000::/3");

        public static bool TryNormalizeIp(string raw, out string normalized)
        {
            normalized = null;
            if (!IPAddress.TryParse(raw?.Trim(), out var address)) return false;
            if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
            normalized = address.ToString();
            return true;
        }

        public static string GetNonPublicReason(string raw)
        {
            if (!IPAddress.TryParse(raw?.Trim(), out var address)) return "Malformed IP address";
            if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
            foreach (var (network, reason) in NonPublicRanges)
                if (network.Contains(address)) return reason;
            if (address.AddressFamily == AddressFamily.InterNetworkV6 && !GlobalUnicastV6.Contains(address))
                return "Reserved IPv6 space";
            return null;
        }
    }
}
