using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.Configuration;
using System;
using System.Net;

namespace Mockaco.Middlewares
{
    public static class ClientIpForwarding
    {
        public static void UseClientIpForwarding(this IApplicationBuilder app, IConfiguration configuration)
        {
            var proxies = configuration.GetSection("Honeypot:TrustedProxies").Get<string[]>();
            if (proxies is not { Length: > 0 })
                return;

            var options = new ForwardedHeadersOptions
            {
                ForwardedHeaders = ForwardedHeaders.XForwardedFor,
                ForwardLimit = 1
            };
            options.KnownIPNetworks.Clear();
            options.KnownProxies.Clear();
            foreach (var proxy in proxies)
            {
                if (!IPAddress.TryParse(proxy, out var address))
                    throw new InvalidOperationException($"Honeypot:TrustedProxies entry '{proxy}' must be an IP address.");
                options.KnownProxies.Add(address);
            }

            app.UseForwardedHeaders(options);
        }
    }
}
