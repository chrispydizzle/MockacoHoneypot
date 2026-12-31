import { useCallback, useEffect, useState } from "react";
import { api } from "./api/client";
import type {
  AnalysisSnapshot,
  DateWindow,
  ExplorerGeo,
  ExplorerSurface,
  ExplorerTimeline,
  SimilarSource
} from "./types/api";
import { useCommittedAsync } from "./hooks/useAsyncResource";
import { TopNav, type WorkspaceTab } from "./components/TopNav";
import { ObservatoryView } from "./components/ObservatoryView";
import { IntelligenceView } from "./components/IntelligenceView";
import { PayloadLabView } from "./components/PayloadLabView";
import { ExposureAtlasView } from "./components/ExposureAtlasView";
import { HostDossierDrawer } from "./components/HostDossierDrawer";
import { CleanupModal } from "./components/CleanupModal";

interface SnapshotRequest {
  window: DateWindow;
  refresh: boolean;
}

export function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("observatory");
  const [draftWindow, setDraftWindow] = useState<DateWindow>({ from: "", before: "" });
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [intelSearchIntent, setIntelSearchIntent] = useState("");
  const [maintenanceBanner, setMaintenanceBanner] = useState<string | null>(null);
  const [cleanupOpen, setCleanupOpen] = useState(false);

  // Dossier selection + behavioral neighbor overlay state
  const [dossierHostId, setDossierHostId] = useState<number | null>(null);
  const [dossierHistory, setDossierHistory] = useState<number[]>([]);
  const [activeNeighbors, setActiveNeighbors] = useState<SimilarSource[]>([]);

  // Independent async state domains — never cancel or overwrite one another
  const snapshot = useCommittedAsync<AnalysisSnapshot, SnapshotRequest>((req, signal) =>
    api.getSnapshot(req.window, req.refresh, signal)
  );
  const timeline = useCommittedAsync<ExplorerTimeline, boolean>((refresh, signal) =>
    api.getTimeline(refresh, signal)
  );
  const geo = useCommittedAsync<ExplorerGeo, boolean>((refresh, signal) => api.getGeo(refresh, signal));
  const surface = useCommittedAsync<ExplorerSurface, boolean>((refresh, signal) =>
    api.getSurface(refresh, signal)
  );

  // Initial load for Observatory (snapshot + timeline + geo)
  useEffect(() => {
    void snapshot.run({ window: { from: "", before: "" }, refresh: false });
    void timeline.run(false);
    void geo.run(false);
  }, [snapshot.run, timeline.run, geo.run]);

  // Lazy-load Exposure Surface when entering Exposure Atlas tab
  useEffect(() => {
    if (activeTab === "exposure" && !surface.state.data && !surface.state.loading) {
      void surface.run(false);
    }
  }, [activeTab, surface.state.data, surface.state.loading, surface.run]);

  const committedWindow = snapshot.state.provenance?.window ?? { from: "", before: "" };

  const handleApplyWindow = useCallback(
    (next: DateWindow) => {
      void snapshot.run({ window: next, refresh: false });
    },
    [snapshot.run]
  );

  const handleRefreshAll = useCallback(() => {
    void snapshot.run({ window: committedWindow, refresh: true });
    void timeline.run(true);
    void geo.run(true);
    if (surface.state.data || activeTab === "exposure") {
      void surface.run(true);
    }
    setRefreshSignal((n) => n + 1);
  }, [activeTab, committedWindow, geo.run, snapshot.run, surface.run, surface.state.data, timeline.run]);

  const handleOpenHost = useCallback(
    (hostId: number, pushHistory = false) => {
      setDossierHostId((prev) => {
        if (pushHistory && prev !== null && prev !== hostId) {
          setDossierHistory((stack) => [...stack, prev]);
        } else if (!pushHistory) {
          setDossierHistory([]);
        }
        return hostId;
      });
    },
    []
  );

  const handleDossierBack = useCallback(() => {
    setDossierHistory((stack) => {
      if (!stack.length) return stack;
      const previous = stack[stack.length - 1];
      setDossierHostId(previous);
      return stack.slice(0, -1);
    });
  }, []);

  const handleNeighborsLoaded = useCallback((hostId: number, neighbors: SimilarSource[]) => {
    setDossierHostId((current) => {
      if (current === hostId) setActiveNeighbors(neighbors);
      return current;
    });
  }, []);

  const handleCloseDossier = useCallback(() => {
    setDossierHostId(null);
    setDossierHistory([]);
    setActiveNeighbors([]);
  }, []);

  const handleSearchIntelligence = useCallback((query: string) => {
    setIntelSearchIntent(query);
    setActiveTab("intelligence");
  }, []);

  const totalRequests =
    timeline.state.data?.months.reduce((sum, m) => sum + m.requests, 0) ??
    snapshot.state.data?.requestCount ??
    null;
  const totalHosts = snapshot.state.data ? snapshot.state.data.sources.length : null;
  const anyLoading = snapshot.state.loading || timeline.state.loading || geo.state.loading;

  return (
    <div className="app-shell">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        totalHosts={totalHosts}
        totalRequests={totalRequests}
        geolocatedHosts={geo.state.data?.totalGeolocatedHosts ?? null}
        refreshing={anyLoading}
        onRefresh={handleRefreshAll}
        onOpenCleanup={() => setCleanupOpen(true)}
      />

      <main className="app-main">
        {maintenanceBanner && (
          <div className="status-banner" role="status" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>{maintenanceBanner}</span>
            <button type="button" className="btn btn-ghost" onClick={() => setMaintenanceBanner(null)}>
              Dismiss
            </button>
          </div>
        )}

        {activeTab === "observatory" && (
          <ObservatoryView
            snapshot={snapshot.state.data}
            snapshotLoading={snapshot.state.loading}
            snapshotError={snapshot.state.error}
            committedWindow={committedWindow}
            draftWindow={draftWindow}
            onDraftWindowChange={setDraftWindow}
            onApplyWindow={handleApplyWindow}
            timeline={timeline.state.data}
            timelineLoading={timeline.state.loading}
            geo={geo.state.data}
            geoLoading={geo.state.loading}
            selectedHostId={dossierHostId}
            neighbors={activeNeighbors}
            onInspectHost={(id) => handleOpenHost(id, false)}
            onSearchIntelligence={handleSearchIntelligence}
          />
        )}

        {activeTab === "intelligence" && (
          <IntelligenceView
            externalSearch={intelSearchIntent}
            onExternalSearchConsumed={() => setIntelSearchIntent("")}
            timeline={timeline.state.data}
            refreshSignal={refreshSignal}
            selectedHostId={dossierHostId}
            onInspectHost={(id) => handleOpenHost(id, false)}
          />
        )}

        {activeTab === "payloads" && (
          <PayloadLabView
            timeline={timeline.state.data}
            refreshSignal={refreshSignal}
            onInspectHost={(id) => handleOpenHost(id, false)}
          />
        )}

        {activeTab === "exposure" && (
          <ExposureAtlasView
            surface={surface.state.data}
            loading={surface.state.loading}
            error={surface.state.error}
            onInspectHost={(id) => handleOpenHost(id, false)}
            onSearchIntelligence={handleSearchIntelligence}
          />
        )}
      </main>

      {dossierHostId !== null && (
        <HostDossierDrawer
          hostId={dossierHostId}
          window={committedWindow}
          history={dossierHistory}
          onNavigateHost={handleOpenHost}
          onBack={handleDossierBack}
          onNeighborsLoaded={handleNeighborsLoaded}
          onClose={handleCloseDossier}
        />
      )}

      {cleanupOpen && (
        <CleanupModal
          onClose={() => setCleanupOpen(false)}
          onPurged={(summary) => {
            setMaintenanceBanner(summary);
            handleRefreshAll();
          }}
        />
      )}
    </div>
  );
}
