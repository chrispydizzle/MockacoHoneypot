FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS base
RUN apt-get update \
    && apt-get install -y --no-install-recommends nmap ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
EXPOSE 5000

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /repo
COPY global.json ./
COPY src/Mockaco/Mockaco.csproj ./src/Mockaco/
RUN dotnet restore src/Mockaco/Mockaco.csproj
COPY src/Mockaco/ ./src/Mockaco/
RUN dotnet publish src/Mockaco/Mockaco.csproj -c Release -o /app/publish --no-restore

FROM base AS final
ENV ASPNETCORE_ENVIRONMENT=Docker
WORKDIR /app
COPY --from=build /app/publish .
ENTRYPOINT ["dotnet", "Mockaco.dll"]