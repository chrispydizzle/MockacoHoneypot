using Microsoft.AspNetCore.Http;
using Mockaco.Middlewares;
using Serilog.Events;
using Serilog.Parsing;
using System;
using System.Collections.Generic;
using System.Net;
using Xunit;

namespace Mockaco.Tests.Middlewares
{
    public class SourceIpEnricherTest
    {
        [Fact]
        public void AddsSourceIpForIpv4AndUnwrapsIpv4MappedIpv6()
        {
            var accessor = new HttpContextAccessor
            {
                HttpContext = new DefaultHttpContext
                {
                    Connection = { RemoteIpAddress = IPAddress.Parse("::ffff:203.0.113.42") }
                }
            };
            var enricher = new SourceIpEnricher(accessor);
            var logEvent = CreateLogEvent();

            enricher.Enrich(logEvent, new PropertyFactory());

            Assert.True(logEvent.Properties.TryGetValue("SourceIp", out var prop));
            Assert.Equal("203.0.113.42", ((ScalarValue)prop).Value);
        }

        [Fact]
        public void OmitsSourceIpOutsideHttpRequest()
        {
            var enricher = new SourceIpEnricher(new HttpContextAccessor());
            var logEvent = CreateLogEvent();

            enricher.Enrich(logEvent, new PropertyFactory());

            Assert.False(logEvent.Properties.ContainsKey("SourceIp"));
        }

        private static LogEvent CreateLogEvent() =>
            new(DateTimeOffset.UtcNow, LogEventLevel.Information, null,
                new MessageTemplate(Array.Empty<MessageTemplateToken>()),
                Array.Empty<LogEventProperty>());

        private sealed class PropertyFactory : Serilog.Core.ILogEventPropertyFactory
        {
            public LogEventProperty CreateProperty(string name, object value, bool destructureObjects = false) =>
                new(name, new ScalarValue(value));
        }
    }
}
