import {
  AlertOctagon,
  Bot,
  Radio,
  RotateCcw,
  Wifi,
} from 'lucide-react';
import React from 'react';
import { getIntegrationConfig } from '../lib/integrations';
import { Shipment } from '../lib/types';

interface ChaosSimulatorTabProps {
  shipments: Shipment[];
  selectedShipment: Shipment;
  onSelectShipment: (id: string) => void;
  autoHealEnabled: boolean;
  onToggleAutoHeal: () => void;
  onSimulateDeadZone: (shipmentId: string) => void;
  onForceReconnect: (shipmentId: string) => void;
  onSimulateBreakdown: (shipmentId: string) => void;
  onTriggerAutonomousReroute: (shipmentId: string) => void;
  onResetSimulation: () => void;
}

export const ChaosSimulatorTab: React.FC<ChaosSimulatorTabProps> = ({
  shipments,
  selectedShipment,
  onSelectShipment,
  autoHealEnabled,
  onToggleAutoHeal,
  onSimulateDeadZone,
  onForceReconnect,
  onSimulateBreakdown,
  onTriggerAutonomousReroute,
  onResetSimulation,
}) => {
  const inDeadZone = selectedShipment.deadZoneTicksRemaining > 0;

  return (
    <div className="space-y-4">
      {/* Crisp 1-Click Target Switcher */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Target Shipment
          </span>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {selectedShipment.originBranchId} → {selectedShipment.destinationBranchId} ·{' '}
            {selectedShipment.delayRiskScore}%
          </span>
        </div>
        <div className="flex flex-wrap gap-1 rounded border border-slate-200 dark:border-slate-800/90 bg-slate-100 dark:bg-[#090E1A] p-1">
          {shipments.map((s) => {
            const active = s.id === selectedShipment.id;
            const hasAlert = s.breakdownActive || s.delayRiskScore >= 70;
            const hasWarn = !hasAlert && (s.reroutedByAgent || s.network_status === 'PACKET_LOSS');
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectShipment(s.id)}
                className={`flex-1 min-w-[74px] rounded py-1.5 px-2 text-[11px] font-mono font-medium transition-colors whitespace-nowrap flex items-center justify-center gap-1.5 ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 border border-slate-300 dark:border-slate-700 shadow-2xs dark:shadow-none'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                    hasAlert
                      ? 'bg-red-500 dark:bg-red-400'
                      : hasWarn
                        ? 'bg-amber-500 dark:bg-amber-400'
                        : 'bg-emerald-500 dark:bg-emerald-400'
                  }`}
                />
                <span>{s.id}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Unified Chaos Scenarios List */}
      <div className="rounded border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] divide-y divide-slate-200 dark:divide-slate-800/80">
        {/* Auto-Heal Policy Switch */}
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
              Autonomous Self-Healing
            </div>
            <div className="text-[11px] text-slate-500">
              Auto-reroutes 1.8s after Dead Zone or Breakdown
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoHealEnabled}
            onClick={onToggleAutoHeal}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
              autoHealEnabled
                ? 'border-emerald-500/50 bg-emerald-500/20'
                : 'border-slate-300 dark:border-slate-700 bg-slate-200 dark:bg-slate-800'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full transition-transform ${
                autoHealEnabled
                  ? 'translate-x-4 bg-emerald-500 dark:bg-emerald-400'
                  : 'translate-x-0.5 bg-slate-500 dark:bg-slate-400'
              }`}
            />
          </button>
        </div>

        {/* 1. NETWORKS: Highway Dead Zone */}
        <div className="p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              01. Highway Dead Zone
            </span>
            <span className="font-mono text-[11px] text-sky-600 dark:text-sky-400">Networks</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Drops MQTT pings from {selectedShipment.id}, stalls cloud{' '}
            <span className="font-mono text-slate-800 dark:text-slate-300">expected_seq</span>, buffers
            missed frames, and burst-reconciles on reconnect.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onSimulateDeadZone(selectedShipment.id)}
              disabled={inDeadZone}
              className="inline-flex items-center gap-1.5 rounded border border-amber-500/45 bg-amber-500/12 px-3 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <Radio className="h-3.5 w-3.5" />
              <span>
                {inDeadZone
                  ? `Dead Zone (${selectedShipment.deadZoneTicksRemaining} ticks)`
                  : 'Simulate Highway Dead Zone'}
              </span>
            </button>

            {inDeadZone && (
              <button
                type="button"
                onClick={() => onForceReconnect(selectedShipment.id)}
                className="inline-flex items-center gap-1.5 rounded border border-emerald-500/45 bg-emerald-500/12 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
              >
                <Wifi className="h-3.5 w-3.5" />
                <span>Reconnect & Reconcile</span>
              </button>
            )}
          </div>

          <div className="flex items-center justify-between pt-1 text-[11px] font-mono tabular-nums text-slate-500">
            <span>
              Edge{' '}
              <span className="text-slate-800 dark:text-slate-300">
                #{selectedShipment.packet_seq}
              </span>
            </span>
            <span>
              Cloud{' '}
              <span className="text-slate-800 dark:text-slate-300">
                #{selectedShipment.expected_seq}
              </span>
            </span>
            <span>
              Buffered{' '}
              <span
                className={
                  selectedShipment.bufferedPackets.length > 0
                    ? 'text-amber-600 dark:text-amber-400 font-semibold'
                    : 'text-emerald-600 dark:text-emerald-400'
                }
              >
                {selectedShipment.bufferedPackets.length}
              </span>
            </span>
          </div>
        </div>

        {/* 2. DATA SCIENCE: Breakdown / Traffic Spike */}
        <div className="p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              02. Breakdown / NH Congestion
            </span>
            <span className="font-mono text-[11px] text-red-600 dark:text-red-400">
              Data Science
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Drops speed to <span className="font-mono text-slate-800 dark:text-slate-200">0 km/h</span>,
            triggers a negative Z-score anomaly, and spikes Delay Risk above{' '}
            <span className="font-mono text-red-600 dark:text-red-400">90%</span>.
          </p>
          <button
            type="button"
            onClick={() => onSimulateBreakdown(selectedShipment.id)}
            className="inline-flex items-center gap-1.5 rounded border border-red-500/40 bg-red-500/12 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-500/20 transition-colors whitespace-nowrap"
          >
            <AlertOctagon className="h-3.5 w-3.5" />
            <span>Simulate Breakdown / Congestion</span>
          </button>
        </div>

        {/* 3. AGENTIC AI: Autonomous Reroute */}
        <div className="p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              03. Autonomous Reroute & Dispatch
            </span>
            <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
              Agentic AI
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Checks nearby Indian hub stock, runs{' '}
            <span className="font-mono text-slate-800 dark:text-slate-300">reroute_shipment()</span>{' '}
            &{' '}
            <span className="font-mono text-slate-800 dark:text-slate-300">
              dispatch_backup_truck()
            </span>
            , and draws an alternate NH corridor.
          </p>
          <button
            type="button"
            onClick={() => onTriggerAutonomousReroute(selectedShipment.id)}
            className="inline-flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/12 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
          >
            <Bot className="h-3.5 w-3.5" />
            <span>Trigger Autonomous Reroute</span>
          </button>
        </div>
      </div>

      {/* Reset & Integration Footer */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <span className="font-mono text-[11px] text-slate-500">
          {getIntegrationConfig().supabaseConfigured
            ? 'Supabase Sync · 1.4s tick'
            : 'Local Engine · 1.4s tick'}
        </span>
        <button
          type="button"
          onClick={onResetSimulation}
          className="inline-flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
        >
          <RotateCcw className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
          <span>Reset Simulation</span>
        </button>
      </div>
    </div>
  );
};
