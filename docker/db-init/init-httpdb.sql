IF DB_ID(N'HttpDb') IS NULL
BEGIN
    CREATE DATABASE [HttpDb];
END
GO

USE [HttpDb];
GO

IF OBJECT_ID(N'dbo.Host', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[Host]
    (
        [HostId]    BIGINT       NOT NULL IDENTITY(1,1),
        [IpAddress] NVARCHAR(30) UNIQUE NOT NULL,
        [CreatedAt] DATETIME     NOT NULL DEFAULT GETDATE(),
        PRIMARY KEY ([HostId])
    );
END
GO

IF OBJECT_ID(N'dbo.Request', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[Request]
    (
        [RequestId]    BIGINT         NOT NULL PRIMARY KEY IDENTITY(1,1),
        [Target]       NVARCHAR(MAX)  NOT NULL,
        [Method]       NVARCHAR(50)   NOT NULL,
        [Body]         VARBINARY(MAX) NULL,
        [ContentType]  NVARCHAR(MAX)  NULL,
        [QueryString]  NVARCHAR(4000) NULL,
        [CreatedDate]  DATETIME       NOT NULL DEFAULT GETDATE(),
        [TargetHost]   NVARCHAR(500)  NULL,
        [SourceHostId] BIGINT         NULL,
        CONSTRAINT [FK_Request_Host] FOREIGN KEY ([SourceHostId]) REFERENCES [dbo].[Host]([HostId])
    );
END
GO

IF OBJECT_ID(N'dbo.Header', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[Header]
    (
        [RequestId]       BIGINT   NOT NULL,
        [RequestPosition] SMALLINT NOT NULL,
        [Name]            TEXT     NOT NULL,
        [Value]           TEXT     NOT NULL,
        PRIMARY KEY ([RequestId], [RequestPosition]),
        FOREIGN KEY ([RequestId]) REFERENCES [dbo].[Request]([RequestId])
    );
END
GO

IF OBJECT_ID(N'dbo.Job', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[Job]
    (
        [JobId]    BIGINT       NOT NULL PRIMARY KEY IDENTITY(1,1),
        [Name]     NVARCHAR(30) UNIQUE NOT NULL,
        [Provider] NVARCHAR(16) NOT NULL CONSTRAINT [DF_Job_Provider] DEFAULT N'Nmap'
    );
END
GO

IF OBJECT_ID(N'dbo.HostJob', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[HostJob]
    (
        [HostJobId]  BIGINT           NOT NULL PRIMARY KEY IDENTITY(1,1),
        [JobId]      BIGINT           NOT NULL,
        [HostId]     BIGINT           NOT NULL,
        [State]      SMALLINT         NOT NULL,
        [CreatedAt]  DATETIME         NOT NULL DEFAULT GETDATE(),
        [UpdatedAt]  DATETIME         NOT NULL DEFAULT GETDATE(),
        [LeaseToken] UNIQUEIDENTIFIER NULL,
        [LeaseUntil] DATETIME2        NULL,
        [LastError]  NVARCHAR(MAX)    NULL,
        CONSTRAINT [FK_HostJob_Job] FOREIGN KEY ([JobId]) REFERENCES [dbo].[Job]([JobId]),
        CONSTRAINT [FK_HostJob_Host] FOREIGN KEY ([HostId]) REFERENCES [dbo].[Host]([HostId])
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.HostJob') AND name = N'IX_HostJob_Host_Job')
BEGIN
    CREATE INDEX [IX_HostJob_Host_Job] ON [dbo].[HostJob] ([HostId], [JobId]);
END
GO

IF OBJECT_ID(N'dbo.Discovery', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[Discovery]
    (
        [DiscoveryId]     BIGINT       NOT NULL PRIMARY KEY IDENTITY(1,1),
        [HostJobId]       BIGINT       NOT NULL,
        [HostId]          BIGINT       NOT NULL,
        [DiscoveryType]   NVARCHAR(16) NOT NULL,
        [DiscoveryDetail] TEXT         NOT NULL,
        [PortNumber]      INT          NULL,
        [ObservedAtUtc]   DATETIME2    NULL,
        CONSTRAINT [FK_Discovery_ToHostJob] FOREIGN KEY ([HostJobId]) REFERENCES [dbo].[HostJob]([HostJobId]),
        CONSTRAINT [FK_Discovery_ToHost] FOREIGN KEY ([HostId]) REFERENCES [dbo].[Host]([HostId])
    );
END
GO

IF OBJECT_ID(N'dbo.Hostname', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[Hostname]
    (
        [HostnameId] BIGINT        NOT NULL PRIMARY KEY IDENTITY(1,1),
        [HostId]     BIGINT        NOT NULL,
        [Hostname]   NVARCHAR(500) NOT NULL,
        CONSTRAINT [FK_Hostname_ToHost] FOREIGN KEY ([HostId]) REFERENCES [dbo].[Host]([HostId])
    );
END
GO

IF OBJECT_ID(N'dbo.ReconEvidence', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[ReconEvidence]
    (
        [HostJobId]      BIGINT        NOT NULL PRIMARY KEY,
        [StatusCode]     INT           NULL,
        [RetrievedAtUtc] DATETIME2     NOT NULL,
        [ResponseJson]   NVARCHAR(MAX) NOT NULL,
        CONSTRAINT [FK_ReconEvidence_HostJob] FOREIGN KEY ([HostJobId]) REFERENCES [dbo].[HostJob]([HostJobId])
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM [dbo].[Job] WHERE [Provider] = N'Nmap')
BEGIN
    INSERT INTO [dbo].[Job] ([Name], [Provider]) VALUES (N'NmapTop10k', N'Nmap');
END
GO
