using Microsoft.AspNetCore.Http;
using Serilog.Core;
using Serilog.Events;

namespace Mockaco.Middlewares
{
    public sealed class SourceIpEnricher : ILogEventEnricher
    {
        private readonly IHttpContextAccessor _httpContextAccessor;

        public SourceIpEnricher(IHttpContextAccessor httpContextAccessor)
        {
            _httpContextAccessor = httpContextAccessor;
        }

        public void Enrich(LogEvent logEvent, ILogEventPropertyFactory propertyFactory)
        {
            var ip = _httpContextAccessor.HttpContext?.Connection.RemoteIpAddress;
            if (ip == null) return;
            if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
            logEvent.AddPropertyIfAbsent(propertyFactory.CreateProperty("SourceIp", ip.ToString()));
        }
    }
}
