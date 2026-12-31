using System.Text;
using Xunit;

namespace Mockaco.Analytics.Tests;

public sealed class ObservatoryStoreTest
{
    [Fact]
    public void PayloadDecoder_handles_empty_bytes()
    {
        var decoded = PayloadDecoder.Decode(Array.Empty<byte>());
        Assert.Equal("empty", decoded.EncodingGuess);
        Assert.Null(decoded.DecodedText);
        Assert.Equal("", decoded.Preview);
    }

    [Fact]
    public void PayloadDecoder_detects_utf8_text_and_collapses_preview_whitespace()
    {
        var payload = "<methodCall>\n  <methodName>system.listMethods</methodName>\n</methodCall>";
        var decoded = PayloadDecoder.Decode(Encoding.UTF8.GetBytes(payload));
        Assert.Equal("utf-8", decoded.EncodingGuess);
        Assert.Equal(payload, decoded.DecodedText);
        Assert.Equal("<methodCall> <methodName>system.listMethods</methodName> </methodCall>", decoded.Preview);
    }

    [Fact]
    public void PayloadDecoder_detects_migrated_utf16le_bodies()
    {
        var payload = "username=admin&password=secret";
        var decoded = PayloadDecoder.Decode(Encoding.Unicode.GetBytes(payload));
        Assert.Equal("utf-16le", decoded.EncodingGuess);
        Assert.Equal(payload, decoded.DecodedText);
        Assert.Equal(payload, decoded.Preview);
    }

    [Fact]
    public void PayloadDecoder_extracts_printable_ascii_from_binary_jenkins_frame()
    {
        var frame = new byte[] { 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x04 }
            .Concat(Encoding.ASCII.GetBytes("connect-node"))
            .Concat(new byte[] { 0x00, 0x00, 0x00, 0x02, 0xFF, 0xFE })
            .ToArray();
        var decoded = PayloadDecoder.Decode(frame);
        Assert.Equal("binary", decoded.EncodingGuess);
        Assert.Null(decoded.DecodedText);
        Assert.Contains("connect-node", decoded.Preview);
    }
}
