import { AlertCircle, Cloud, Pause, Play, Plus, ShieldCheck } from 'lucide-react';
import React from 'react';
import { CloudSyncInfo, verifySupabaseConnection } from '../lib/integrations';
import { Shipment } from '../lib/types';

interface TopKpiHeaderProps {
  shipments: Shipment[];
  packetIntegrity: number;
  avgRiskScore: number;
  aiActionsCount: number;
  isStreaming: boolean;
  onToggleStreaming: () => void;
  selfHealingActive: boolean;
  cloudSync: CloudSyncInfo;
  onOpenCreateShipment: () => void;
  onRetryCloudSync?: () => void;
}

export const TopKpiHeader: React.FC<TopKpiHeaderProps> = ({
  shipments,
  packetIntegrity,
  avgRiskScore,
  aiActionsCount,
  isStreaming,
  onToggleStreaming,
  selfHealingActive,
  cloudSync,
  onOpenCreateShipment,
  onRetryCloudSync,
}) => {
  const alertCount = shipments.filter(
    (s) => s.anomaly !== 'NORMAL' || s.delayRiskScore >= 70
  ).length;
  const reroutedCount = shipments.filter((s) => s.reroutedByAgent).length;

  const integrityColor =
    packetIntegrity >= 97
      ? 'text-emerald-400'
      : packetIntegrity >= 90
        ? 'text-amber-400'
        : 'text-red-400';

  const riskColor =
    avgRiskScore < 35
      ? 'text-emerald-400'
      : avgRiskScore < 70
        ? 'text-amber-400'
        : 'text-red-400';

  const riskLabel =
    avgRiskScore < 35 ? 'Nominal' : avgRiskScore < 70 ? 'Elevated' : 'Critical';

  return (
    <header className="shrink-0 border-b border-slate-800/90 bg-[#090E1A]">
      {/* Single-row Command Top Bar */}
      <div className="flex items-center justify-between gap-6 px-5 py-2.5 border-b border-slate-800/80">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <ShieldCheck className="h-4 w-4 text-amber-400" />
            <span className="font-display text-sm font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0">
              PAPER-SENTRY
            </span>
          </div>
          <span className="hidden sm:inline h-3.5 w-px bg-slate-800" aria-hidden="true" />
          <span className="hidden sm:inline text-xs text-slate-400 truncate">
            Dunder Mifflin Northeast Logistics
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {/* Supabase Cloud Sync Status Button */}
          <button
            type="button"
            onClick={() => {
              if (onRetryCloudSync) {
                onRetryCloudSync();
              } else {
                void verifySupabaseConnection();
              }
            }}
            title={cloudSync.lastError ?? 'Supabase Telemetry Sync (click to re-check)'}
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-mono font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              cloudSync.status === 'synced'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15'
                : cloudSync.status === 'error'
                  ? 'border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                  : cloudSync.status === 'syncing'
                    ? 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                    : 'border-slate-800 bg-slate-900 text-slate-400'
            }`}
          >
            {cloudSync.status === 'error' ? (
              <AlertCircle className="h-3 w-3 shrink-0" />
            ) : (
              <Cloud className="h-3 w-3 shrink-0" />
            )}
            <span>
              {cloudSync.status === 'synced'
                ? 'Cloud: Synced'
                : cloudSync.status === 'error'
                  ? 'Cloud: Error (Retry)'
                  : cloudSync.status === 'syncing'
                    ? 'Cloud: Syncing'
                    : 'Cloud: Local'}
            </span>
          </button>

          {/* System Mode Indicator */}
          <div
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-mono font-medium whitespace-nowrap shrink-0 ${
              !isStreaming
                ? 'border-slate-800 bg-slate-900 text-slate-400'
                : selfHealingActive
                  ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                !isStreaming
                  ? 'bg-slate-500'
                  : selfHealingActive
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-emerald-400 animate-pulse'
              }`}
            />
            <span>
              {!isStreaming
                ? 'PAUSED'
                : selfHealingActive
                  ? 'SELF-HEALING'
                  : 'LIVE TELEMETRY'}
            </span>
          </div>

          <button
            type="button"
            onClick={onToggleStreaming}
            className="inline-flex items-center gap-1.5 rounded border border-slate-700/90 bg-slate-900 px-3 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:border-slate-600 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            {isStreaming ? (
              <>
                <Pause className="h-3 w-3 text-slate-400" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-3 w-3 text-emerald-400" />
                <span>Resume</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenCreateShipment}
            className="inline-flex items-center gap-1.5 rounded border border-amber-500/50 bg-amber-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Shipment</span>
          </button>
        </div>
      </div>

      {/* 5-Column KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-slate-800/80 bg-[#0D1422]">
        <div className="px-5 py-2.5">
          <div className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
            Active Shipments
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-2">
            <span className="font-mono text-lg font-semibold text-slate-50 tabular-nums">
              {shipments.length}
            </span>
            <span className="text-[11px] font-mono tabular-nums truncate">
              {alertCount > 0 ? (
                <span className="text-red-400">{alertCount} alert</span>
              ) : reroutedCount > 0 ? (
                <span className="text-amber-400">{reroutedCount} rerouted</span>
              ) : (
                <span className="text-emerald-400">Nominal</span>
              )}
            </span>
          </div>
        </div>

        <div className="px-5 py-2.5">
          <div className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
            Packet Integrity
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-2">
            <span className={`font-mono text-lg font-semibold tabular-nums ${integrityColor}`}>
              {packetIntegrity.toFixed(1)}%
            </span>
            <span className="text-[11px] text-slate-400 whitespace-nowrap">
              {packetIntegrity >= 97 ? 'Synced' : 'Buffering'}
            </span>
          </div>
        </div>

        <div className="px-5 py-2.5">
          <div className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
            Avg Delay Risk
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-2">
            <span className={`font-mono text-lg font-semibold tabular-nums ${riskColor}`}>
              {avgRiskScore}%
            </span>
            <span className="text-[11px] text-slate-400 whitespace-nowrap">
              {riskLabel}
            </span>
          </div>
        </div>

        <div className="px-5 py-2.5">
          <div className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
            Autonomous AI Actions
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-2">
            <span className="font-mono text-lg font-semibold text-amber-400 tabular-nums">
              {aiActionsCount}
            </span>
            <span className="text-[11px] text-slate-400 whitespace-nowrap">
              {aiActionsCount === 0 ? 'Standby' : 'Executed'}
            </span>
          </div>
        </div>

        <div className="col-span-2 md:col-span-1 px-5 py-2.5">
          <div className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
            Pipeline Loop
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-2">
            <span className="font-mono text-xs font-medium text-slate-200 truncate">
              Net · Cloud · ML · AI
            </span>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
              1.4s
            </span>
          </div>
        </div>
      </div>
    </header>
  );
};
