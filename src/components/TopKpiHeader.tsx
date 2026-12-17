import { Activity, AlertCircle, Cloud, Pause, Play, Radio, ShieldCheck } from 'lucide-react';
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
    <header className="shrink-0 border-b border-slate-800 bg-[#0B1220]">
      {/* Single-row Command Top Bar */}
      <div className="flex items-center justify-between gap-6 px-5 py-3 border-b border-slate-800/80">
        <div className="flex items-center gap-4 min-w-0">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-amber-500/30 bg-amber-500/10 text-amber-400">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <span className="font-display text-base font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0">
              PAPER-SENTRY
            </span>
          </div>
          <span className="hidden sm:inline text-slate-600 select-none">/</span>
          <span className="hidden sm:inline text-xs font-medium text-slate-400 truncate">
            Dunder Mifflin Supply Chain Command Center
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {/* Supabase Cloud Sync Status Badge (click to re-verify connection) */}
          <button
            type="button"
            onClick={() => void verifySupabaseConnection()}
            title={cloudSync.lastError ?? 'Supabase Telemetry Sync (click to re-check)'}
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-mono font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              cloudSync.status === 'synced'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                : cloudSync.status === 'error'
                  ? 'border-red-500/50 bg-red-500/15 text-red-300 hover:bg-red-500/25'
                  : cloudSync.status === 'syncing'
                    ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                    : 'border-slate-700 bg-slate-800/60 text-slate-400'
            }`}
          >
            {cloudSync.status === 'error' ? (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Cloud className="h-3.5 w-3.5 shrink-0" />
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

          <div
            className={`inline-flex items-center gap-2 rounded border px-2.5 py-1 text-xs font-mono font-medium whitespace-nowrap shrink-0 ${
              !isStreaming
                ? 'border-slate-700 bg-slate-800/60 text-slate-400'
                : selfHealingActive
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
            }`}
          >
            <Radio
              className={`h-3.5 w-3.5 ${
                isStreaming ? 'animate-pulse' : ''
              }`}
            />
            <span>
              {!isStreaming
                ? 'STREAM PAUSED'
                : selfHealingActive
                  ? 'SELF-HEALING ACTIVE'
                  : 'LIVE TELEMETRY'}
            </span>
          </div>

          <button
            type="button"
            onClick={onToggleStreaming}
            className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:border-slate-600 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            {isStreaming ? (
              <>
                <Pause className="h-3.5 w-3.5 text-slate-400" />
                <span>Pause Feed</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 text-emerald-400" />
                <span>Resume Feed</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 5-Column KPI Telemetry Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-slate-800 bg-[#0F172A]">
        <div className="px-5 py-3">
          <div className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
            Active Shipments
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="font-mono text-xl font-semibold text-slate-50 tabular-nums">
              {shipments.length}
            </span>
            <span className="text-xs text-slate-400 font-mono tabular-nums truncate">
              {alertCount > 0 ? (
                <span className="text-red-400">{alertCount} alert</span>
              ) : reroutedCount > 0 ? (
                <span className="text-amber-400">{reroutedCount} rerouted</span>
              ) : (
                <span className="text-emerald-400">All nominal</span>
              )}
            </span>
          </div>
        </div>

        <div className="px-5 py-3">
          <div className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
            Network Packet Integrity
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className={`font-mono text-xl font-semibold tabular-nums ${integrityColor}`}>
              {packetIntegrity.toFixed(1)}%
            </span>
            <span className="text-xs text-slate-400 whitespace-nowrap">
              {packetIntegrity >= 97 ? 'MQTT Synced' : 'Buffer Active'}
            </span>
          </div>
        </div>

        <div className="px-5 py-3">
          <div className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
            Avg Delay Risk Score
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className={`font-mono text-xl font-semibold tabular-nums ${riskColor}`}>
              {avgRiskScore}%
            </span>
            <span className="text-xs text-slate-400 whitespace-nowrap">
              {riskLabel}
            </span>
          </div>
        </div>

        <div className="px-5 py-3">
          <div className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
            Autonomous AI Actions
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="font-mono text-xl font-semibold text-amber-400 tabular-nums">
              {aiActionsCount}
            </span>
            <span className="text-xs text-slate-400 whitespace-nowrap">
              {aiActionsCount === 0 ? 'Standby' : 'Executed'}
            </span>
          </div>
        </div>

        <div className="col-span-2 md:col-span-1 px-5 py-3 flex flex-col justify-center">
          <div className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
            Command Loop
          </div>
          <div className="mt-1 flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-400 shrink-0" />
            <span className="font-mono text-xs font-medium text-slate-200 truncate">
              Cloud · Net · ML · Agent
            </span>
          </div>
        </div>
      </div>
    </header>
  );
};
