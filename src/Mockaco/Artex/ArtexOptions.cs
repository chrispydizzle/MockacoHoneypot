namespace Mockaco.Artex
{
    public sealed class ArtexOptions
    {
        public bool Enabled { get; set; } = true;
        public string BaseUrl { get; set; } = "http://192.168.1.3:8787";
        public string Username { get; set; } = "ARTEX";
        public string Password { get; set; }
        public string Token { get; set; }
        public string ConnectionString { get; set; }
        public bool OnlyNewHosts { get; set; } = true;
        public bool WaitForRecon { get; set; } = false;
        public bool SkipNonPublicAddresses { get; set; } = true;
        public string TaskNameTemplate { get; set; } = "Honeypot host {target}";
        public string TaskDescriptionTemplate { get; set; } =
            "Host {target} observed interacting with the Mockaco honeypot.{context}";
        public string TaskGoalTemplate { get; set; } =
            "Perform autonomous reconnaissance and vulnerability assessment against honeypot-observed host {target}. Identify exposed services, misconfigurations, and exploitable weaknesses with verified evidence.";
        public int TimeoutSeconds { get; set; } = 3600;
        public long? CategoryId { get; set; }
        public long[] CompanyIds { get; set; }
        public long[] LlmProfileIds { get; set; }
        public bool? SeedFirstIntent { get; set; }
        public bool? CoverageEnabled { get; set; }
        public bool? TargetGate { get; set; }
        public bool? Turbo { get; set; } = true;
        public double RequestIntervalSeconds { get; set; } = 2;
        public int RequestTimeoutSeconds { get; set; } = 30;
        public double PollIntervalSeconds { get; set; } = 5;
        public double RetryDelaySeconds { get; set; } = 15;
        public double MaxRetryDelaySeconds { get; set; } = 300;
    }
}
