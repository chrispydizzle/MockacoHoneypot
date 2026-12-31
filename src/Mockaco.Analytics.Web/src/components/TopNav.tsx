import { Globe2, ShieldAlert, Binary, Database, RefreshCw, Trash2 } from "lucide-react";
import { formatNumber } from "../lib/analytics";

export type WorkspaceTab = "observatory" | "intelligence" | "payloads" | "exposure";

interface TopNavProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  totalHosts: number | null;
  totalRequests: number | null;
  geolocatedHosts: number | null;
  refreshing: boolean;
  onRefresh: () => void;
  onOpenCleanup: () => void;
}

const TABS: Array<{ id: WorkspaceTab; label: string; icon: typeof Globe2 }> = [
  { id: "observatory", label: "Observatory", icon: Globe2 },
  { id: "intelligence", label: "Intelligence", icon: Database },
  { id: "payloads", label: "Payload Lab", icon: Binary },
  { id: "exposure", label: "Exposure Atlas", icon: ShieldAlert }
];

export function TopNav({
  activeTab,
  onSelectTab,
  totalHosts,
  totalRequests,
  geolocatedHosts,
  refreshing,
  onRefresh,
  onOpenCleanup
}: TopNavProps) {
  return (
    <header className="top-nav">
      <div className="brand-cluster">
        <div className="brand-emblem" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="9" stroke="#38d9f5" strokeWidth="1.4" strokeDasharray="3 2.5" />
            <circle cx="12" cy="12" r="3.4" fill="#f0b429" />
            <path d="M12 1.5V5M12 19V22.5M1.5 12H5M19 12H22.5" stroke="#98a3b8" strokeWidth="1.2" />
            <circle cx="18.5" cy="6.2" r="1.8" fill="#ff5c77" />
          </svg>
        </div>
        <div>
          <div className="brand-title">
            Mockaco Observatory<span className="brand-dot">.</span>
          </div>
          <div className="brand-sub">
            {totalRequests !== null && totalHosts !== null
              ? `${formatNumber(totalRequests)} probes · ${formatNumber(totalHosts)} hosts${
                  geolocatedHosts ? ` · ${formatNumber(geolocatedHosts)} geolocated` : ""
                }`
              : "Connecting to SQL Server HttpDb..."}
          </div>
        </div>
      </div>

      <nav className="nav-tabs" role="tablist" aria-label="Explorer views">
        {TABS.map(({ id, label, icon: Icon }) => {
          const selected = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={selected}
              className="nav-tab"
              onClick={() => onSelectTab(id)}
            >
              <Icon size={15} strokeWidth={1.7} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      <div className="nav-actions">
        <button
          type="button"
          className="btn"
          onClick={onOpenCleanup}
          title="Review and purge non-public source hosts"
        >
          <Trash2 size={14} />
          <span>Clean up hosts</span>
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={onRefresh}
          disabled={refreshing}
          title="Re-read SQL Server snapshots now"
        >
          <RefreshCw size={14} className={refreshing ? "spinner-icon" : undefined} />
          <span>{refreshing ? "Refreshing..." : "Refresh SQL"}</span>
        </button>
      </div>
    </header>
  );
}
