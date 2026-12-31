<#
.SYNOPSIS
Installs Caddy as an auto-start Windows service that publishes the Mockaco collector with real client IPs.

.DESCRIPTION
Docker Desktop on Windows replaces client addresses with the Docker bridge gateway. Caddy runs on the host,
sees the original connection, and forwards it to the loopback-only collector with X-Forwarded-For.

The script downloads the official Caddy Windows release (verified against the release SHA-512 checksums),
copies src\Mockaco\Docker\Caddyfile, registers an automatic-start service that restarts on failure, and
allows inbound TCP on the ingress port. Run it from an elevated PowerShell. Re-running it updates the
binary and Caddyfile and restarts the service.

.EXAMPLE
.\tools\Install-CaddyService.ps1
.EXAMPLE
.\tools\Install-CaddyService.ps1 -Version 2.11.9 -Port 15003 -Backend 127.0.0.1:15013
#>
[CmdletBinding()]
param(
    [string]$InstallDir = 'C:\Tools\caddy',
    [ValidateRange(1, 65535)]
    [int]$Port = 15003,
    [string]$Backend = '127.0.0.1:15013',
    [string]$Version,
    [string]$ServiceName = 'caddy',
    [string]$LogPath
)

$ErrorActionPreference = 'Stop'
if ($LogPath) { Start-Transcript -Path $LogPath -Force | Out-Null }
$scratch = Join-Path ([IO.Path]::GetTempPath()) ("caddy-install-" + [guid]::NewGuid())
try {
    $principal = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'Run this script from an elevated PowerShell.'
    }

    $sourceConfig = Join-Path $PSScriptRoot '..\src\Mockaco\Docker\Caddyfile'
    if (-not (Test-Path -LiteralPath $sourceConfig)) { throw "Caddyfile not found at $sourceConfig" }

    $releaseUrl = if ($Version) { "https://api.github.com/repos/caddyserver/caddy/releases/tags/v$Version" }
        else { 'https://api.github.com/repos/caddyserver/caddy/releases/latest' }
    $release = Invoke-RestMethod -Uri $releaseUrl -Headers @{ 'User-Agent' = 'Install-CaddyService' }
    $resolvedVersion = $release.tag_name.TrimStart('v')
    $zipName = "caddy_${resolvedVersion}_windows_amd64.zip"
    $sumName = "caddy_${resolvedVersion}_checksums.txt"
    $zipAsset = $release.assets | Where-Object name -eq $zipName
    $sumAsset = $release.assets | Where-Object name -eq $sumName
    if (-not $zipAsset -or -not $sumAsset) { throw "Release v$resolvedVersion has no $zipName or $sumName asset." }

    New-Item -ItemType Directory -Path $scratch | Out-Null
    $zipPath = Join-Path $scratch $zipName
    $sumPath = Join-Path $scratch $sumName
    Invoke-WebRequest -UseBasicParsing -Uri $zipAsset.browser_download_url -OutFile $zipPath
    Invoke-WebRequest -UseBasicParsing -Uri $sumAsset.browser_download_url -OutFile $sumPath

    $expected = Get-Content -LiteralPath $sumPath |
        Where-Object { $_ -match "^([0-9a-fA-F]{128})\s+$([regex]::Escape($zipName))$" } |
        ForEach-Object { $Matches[1] } | Select-Object -First 1
    if (-not $expected) { throw "No SHA-512 entry for $zipName in $sumName." }
    $actual = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA512).Hash
    if ($actual -ne $expected.ToUpperInvariant()) { throw "SHA-512 mismatch for ${zipName}: expected $expected, got $actual" }
    Write-Host "Verified $zipName (SHA-512)."

    Expand-Archive -LiteralPath $zipPath -DestinationPath (Join-Path $scratch 'extract')
    $newExe = Join-Path $scratch 'extract\caddy.exe'
    if (-not (Test-Path -LiteralPath $newExe)) { throw "caddy.exe not found in $zipName." }

    $exe = Join-Path $InstallDir 'caddy.exe'
    $config = Join-Path $InstallDir 'Caddyfile'
    $ingress = "http://:$Port"
    $environment = @("MOCKACO_INGRESS=$ingress", "MOCKACO_BACKEND=$Backend")

    $env:MOCKACO_INGRESS = $ingress
    $env:MOCKACO_BACKEND = $Backend
    & $newExe validate --config $sourceConfig --adapter caddyfile
    if ($LASTEXITCODE -ne 0) { throw "Caddyfile validation failed with exit code $LASTEXITCODE." }

    $service = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
    if ($service -and $service.Status -ne 'Stopped') {
        Stop-Service -Name $ServiceName -Force
        $service.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(30))
    }

    New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
    Copy-Item -LiteralPath $newExe -Destination $exe -Force
    Copy-Item -LiteralPath $sourceConfig -Destination $config -Force

    $binaryPath = "`"$exe`" run --config `"$config`" --adapter caddyfile"
    $serviceKey = "HKLM:\SYSTEM\CurrentControlSet\Services\$ServiceName"
    if (-not $service) {
        New-Service -Name $ServiceName -BinaryPathName $binaryPath -DisplayName 'Caddy (Mockaco ingress)' `
            -Description 'Publishes the Mockaco collector and forwards real client IPs.' -StartupType Automatic | Out-Null
    } else {
        Set-ItemProperty -Path $serviceKey -Name ImagePath -Value $binaryPath
        Set-Service -Name $ServiceName -StartupType Automatic
    }
    New-ItemProperty -Path $serviceKey -Name Environment -PropertyType MultiString -Value $environment -Force | Out-Null
    & sc.exe failure $ServiceName reset= 86400 actions= restart/5000/restart/5000/restart/30000 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "sc.exe failure returned $LASTEXITCODE." }

    $ruleName = "Caddy Mockaco ingress ($ServiceName)"
    Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -Protocol TCP `
        -LocalPort $Port -Program $exe -Profile Any | Out-Null

    Start-Service -Name $ServiceName
    (Get-Service -Name $ServiceName).WaitForStatus('Running', [TimeSpan]::FromSeconds(30))

    $client = [Net.Sockets.TcpClient]::new()
    try {
        $connected = $client.ConnectAsync('127.0.0.1', $Port).Wait(10000)
        if (-not $connected -or -not $client.Connected) { throw "Caddy service is running but port $Port is not accepting connections." }
    } finally { $client.Dispose() }

    Write-Host "Caddy v$resolvedVersion service '$ServiceName' is running on port $Port and forwarding to $Backend."
}
finally {
    if (Test-Path -LiteralPath $scratch) { Remove-Item -LiteralPath $scratch -Recurse -Force }
    if ($LogPath) { Stop-Transcript | Out-Null }
}
