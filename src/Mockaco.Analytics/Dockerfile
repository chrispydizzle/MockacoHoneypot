FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS base
WORKDIR /app
EXPOSE 15004

# Swarm explorer (React/TypeScript). Vite writes the bundle to Mockaco.Analytics/wwwroot/explorer.
FROM node:22-bookworm-slim AS explorer
WORKDIR /repo/src/Mockaco.Explorer
COPY src/Mockaco.Explorer/package.json src/Mockaco.Explorer/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY src/Mockaco.Explorer/ ./
RUN npm run build

# Traffic explorer (React/TypeScript). Vite writes the bundle to Mockaco.Analytics/wwwroot/traffic.
FROM node:22-bookworm-slim AS traffic
WORKDIR /repo/src/Mockaco.TrafficExplorer
COPY src/Mockaco.TrafficExplorer/package.json src/Mockaco.TrafficExplorer/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY src/Mockaco.TrafficExplorer/ ./
RUN npm run build

# Observatory explorer (React/TypeScript). Vite writes the bundle to Mockaco.Analytics/wwwroot/observatory.
FROM node:22-bookworm-slim AS observatory
WORKDIR /repo/src/Mockaco.Analytics.Web
COPY src/Mockaco.Analytics.Web/package.json src/Mockaco.Analytics.Web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY src/Mockaco.Analytics.Web/ ./
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /repo
COPY global.json ./
COPY src/Mockaco.Analytics/Mockaco.Analytics.csproj ./src/Mockaco.Analytics/
RUN dotnet restore src/Mockaco.Analytics/Mockaco.Analytics.csproj
COPY src/Mockaco.Analytics/ ./src/Mockaco.Analytics/
COPY --from=explorer /repo/src/Mockaco.Analytics/wwwroot/explorer ./src/Mockaco.Analytics/wwwroot/explorer
COPY --from=traffic /repo/src/Mockaco.Analytics/wwwroot/traffic ./src/Mockaco.Analytics/wwwroot/traffic
COPY --from=observatory /repo/src/Mockaco.Analytics/wwwroot/observatory ./src/Mockaco.Analytics/wwwroot/observatory
RUN dotnet publish src/Mockaco.Analytics/Mockaco.Analytics.csproj -c Release -o /app/publish --no-restore

FROM base AS final
ENV ASPNETCORE_URLS=http://+:15004
WORKDIR /app
COPY --from=build /app/publish .
ENTRYPOINT ["dotnet", "Mockaco.Analytics.dll"]
