# Honeypot collector and Behavior Atlas containers

## Quick start (full stack with Docker Compose)

Run SQL Server (`HttpDb` with schema initialization and seeded `NmapTop10k` job),
the Mockaco honeypot collector (port `15003`), and the Behavior Atlas analytics
dashboard (port `15004`) from the repository root:

```powershell
docker compose up -d --build
```

- Collector: `http://localhost:15003` through the host Caddy service (see
  [Preserve client IPs](#preserve-client-ips-on-docker-desktop)); the container
  itself listens on `127.0.0.1:15013` (`GET /ping` returns 200 after SQL capture)
- Analytics dashboard: `http://localhost:15004`
- SQL Server (loopback only, to avoid conflicting with a host SQL instance on 1433): `127.0.0.1,14330`

Customize ports or credentials with environment variables: `MOCKACO_BACKEND_PORT`,
`ANALYTICS_PORT`, `SQL_PORT`, `MSSQL_SA_PASSWORD`, or `ConnectionStrings__HttpDb`.
The collector container sets `ASPNETCORE_ENVIRONMENT=Docker` (which overrides
`Recon:Executable` to `nmap` and binds `http://0.0.0.0:5000`) and grants
`NET_RAW`/`NET_ADMIN` so Nmap OS detection (`-O`) works in Docker.

## Run against an existing/host SQL Server

Deploy the `HttpLog` schema and migrations to your SQL Server, set
`ConnectionStrings__HttpDb` to a SQL-authenticated connection string reachable
from the container (use `host.docker.internal` on Docker Desktop for a host SQL
instance), and start only the collector and analytics services:

```powershell
$env:ConnectionStrings__HttpDb = "Server=host.docker.internal,1433;Database=HttpDb;User Id=...;Password=...;TrustServerCertificate=True;Encrypt=False;"
docker compose -f docker-compose.host-db.yml up -d --build
```

## Standalone collector image

Build the collector image from the repository root:

```powershell
docker build -f .\src\Mockaco\Docker\Dockerfile -t behavior-atlas-collector .
```

The image contains the ASP.NET Core 10 runtime, the bundled response profiles,
collector settings, CA certificates, and Nmap. It does not include SQL Server or
the separate Behavior Atlas dashboard, and it is not the upstream
`natenho/mockaco` image.

Run the standalone collector container:

```powershell
docker run --rm --name behavior-atlas-collector -p 15003:5000 --cap-add=NET_RAW --cap-add=NET_ADMIN -e ConnectionStrings__HttpDb behavior-atlas-collector
```

The default Windows integrated-authentication connection is not suitable for
this Linux container without additional authentication setup. `localhost` inside
the container refers to the container, not the host's SQL Server; on Docker
Desktop, use `host.docker.internal` to reach a host service.

## Preserve client IPs on Docker Desktop

When Docker Desktop forwards a published port, the collector sees the Docker
bridge gateway (a `172.x.x.x` address) instead of the client. Both Compose files
therefore bind the collector to loopback port `15013` only, and
[Caddy](https://caddyserver.com/) runs **on the host** as a Windows service. It
listens publicly on `15003`, sees the original connection, and sets
`X-Forwarded-For` from it (client-supplied values are discarded). Compose pins
the network to `172.24.0.0/16`, so the collector can trust exactly the
`172.24.0.1` gateway through `Honeypot__TrustedProxies__0`.

Install the service once from an elevated PowerShell at the repository root:

```powershell
.\tools\Install-CaddyService.ps1
```

The script downloads the latest official Caddy release and verifies its SHA-512
checksum. It installs Caddy and this Caddyfile to `C:\Tools\caddy`, registers an
automatic-start `caddy` service that restarts on failure, and allows inbound TCP
`15003` for `caddy.exe` in Windows Firewall. Re-run it to update Caddy or the
Caddyfile. Use `-Version`, `-Port`, `-Backend`, or `-InstallDir` to change the
defaults. Stop any manually started `caddy run` first; the service needs the
Caddy admin port (`127.0.0.1:2019`).

With Docker Desktop set to start at sign-in and the containers using
`restart: unless-stopped`, nothing needs to be launched after a reboot. Until the
collector is up, Caddy returns 502 errors, then recovers on its own.

For a standalone `docker run`, use `-p 127.0.0.1:15013:5000` and
`-e Honeypot__TrustedProxies__0=<gateway-ip>` with that network's gateway:

```powershell
docker inspect <collector-container> --format '{{range $name, $network := .NetworkSettings.Networks}}{{println $name $network.Gateway}}{{end}}'
```

Do not also publish the collector publicly: direct requests forwarded by Docker
would share the trusted gateway address. A request from the host itself is
recorded with the host's own address. Existing database records are not
changed. Without a configured trusted proxy, the collector records the TCP peer.

## Customize profiles and settings

Mount a directory of profile JSON files at `/app/Profiles`. For example, from the
repository root:

```powershell
docker run --rm --name behavior-atlas-collector -p 15003:5000 --cap-add=NET_RAW --cap-add=NET_ADMIN -e ConnectionStrings__HttpDb --mount "type=bind,source=$((Resolve-Path .\src\Mockaco\Profiles).Path),target=/app/Profiles,readonly" behavior-atlas-collector
```

Profiles load in filename order at startup; restart after changing them. They
support route/method aliases, status codes, headers, JSON or literal text/binary
bodies, and the five explicit NaughtyStrings generators. The numbered profiles
provide synthetic config files and common web-service decoys. Arbitrary C#
scripts, callbacks, and legacy
`Mocks` templates are not supported.

Settings can be mounted at `/app/Settings` or overridden with environment
variables such as `Recon__Workers` and `Honeypot__UnmatchedStatusCode`.

See the [repository README](../../../README.md) for the profile format, SQL
deployment, recon behavior, and integration checks.
