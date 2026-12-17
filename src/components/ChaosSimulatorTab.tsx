import {
  AlertOctagon,
  Bot,
  Radio,
  RefreshCw,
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
      {/* Target Shipment Selector */}
      <div>
        <label
          htmlFor="chaos-target-select"
          className="block text-xs font-medium text-slate-400 mb-1.5"
        >
          Target Shipment for Fault Injection
        </label>
        <select
          id="chaos-target-select"
          value={selectedShipment.id}
          onChange={(e) => onSelectShipment(e.target.value)}
          className="w-full rounded border border-slate-700 bg-[#0B1220] px-3 py-2 text-xs font-mono text-slate-100 focus:border-amber-400 focus:outline-none"
        >
          {shipments.map((s) => (
            <option key={s.id} value={s.id}>
              {s.id} · {s.originBranchId}→{s.destinationBranchId} · {s.anomaly} ({s.delayRiskScore}%)
            </option>
          ))}
        </select>
      </div>

      {/* Auto-Heal Loop Policy Switch */}
      <div className="flex items-center justify-between gap-3 rounded border border-slate-800 bg-[#0B1220] px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="text-xs font-medium text-slate-200">
            Autonomous Self-Healing Loop
          </div>
          <div className="text-[11px] text-slate-400">
            Auto-triggers 03. Reroute 1.8s after Dead Zone or Breakdown
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={autoHealEnabled}
          onClick={onToggleAutoHeal}
          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
            autoHealEnabled
              ? 'border-emerald-500/60 bg-emerald-500/20'
              : 'border-slate-700 bg-slate-800'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full transition-transform ${
              autoHealEnabled
                ? 'translate-x-4 bg-emerald-400'
                : 'translate-x-0.5 bg-slate-400'
            }`}
          />
        </button>
      </div>

      {/* 1. NETWORKS: Highway Dead Zone */}
      <div className="rounded border border-slate-800 bg-[#0B1220] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-100">
            01. Highway Dead Zone
          </span>
          <span className="font-mono text-[11px] text-sky-400">Networks</span>
        </div>
        <p className="text-xs text-slate-400 leading-relaxed">
          Drops MQTT pings from {selectedShipment.id}, stalls cloud{' '}
          <span className="font-mono text-slate-300">expected_seq</span>, triggers{' '}
          <span className="font-mono text-amber-400">PACKET_LOSS</span>, buffers missed frames
          offline, and burst-reconciles on reconnect.
        </p>

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => onSimulateDeadZone(selectedShipment.id)}
            disabled={inDeadZone}
            className="inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/25 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            <Radio className="h-3.5 w-3.5" />
            <span>{inDeadZone ? `Dead Zone (${selectedShipment.deadZoneTicksRemaining} ticks)` : 'Simulate Highway Dead Zone'}</span>
          </button>

          {inDeadZone && (
            <button
              type="button"
              onClick={() => onForceReconnect(selectedShipment.id)}
              className="inline-flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 transition-colors whitespace-nowrap"
            >
              <Wifi className="h-3.5 w-3.5" />
              <span>Reconnect & Reconcile</span>
            </button>
          )}
        </div>

        {/* Live Packet Buffer Readout */}
        <div className="flex items-center justify-between border-t border-slate-800/80 pt-2 text-[11px] font-mono tabular-nums text-slate-400">
          <span>
            Edge Seq: <span className="text-slate-200">#{selectedShipment.packet_seq}</span>
          </span>
          <span>
            Cloud Seq: <span className="text-slate-200">#{selectedShipment.expected_seq}</span>
          </span>
          <span>
            Buffered:{' '}
            <span
              className={
                selectedShipment.bufferedPackets.length > 0
                  ? 'text-amber-400 font-semibold'
                  : 'text-emerald-400'
              }
            >
              {selectedShipment.bufferedPackets.length}
            </span>
          </span>
        </div>
      </div>

      {/* 2. DATA SCIENCE: Breakdown / Traffic Spike */}
      <div className="rounded border border-slate-800 bg-[#0B1220] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-100">
            02. Breakdown / Traffic Spike
          </span>
          <span className="font-mono text-[11px] text-red-400">Data Science</span>
        </div>
        <p className="text-xs text-slate-400 leading-relaxed">
          Drops {selectedShipment.id} speed to <span className="font-mono text-slate-200">0 mph</span>,
          drives rolling speed Z-score negative, spikes Delay Risk above{' '}
          <span className="font-mono text-red-400">90%</span>, and flags{' '}
          <span className="font-mono text-red-300">BREAKDOWN</span>.
        </p>
        <button
          type="button"
          onClick={() => onSimulateBreakdown(selectedShipment.id)}
          className="inline-flex items-center gap-1.5 rounded border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/25 transition-colors whitespace-nowrap"
        >
          <AlertOctagon className="h-3.5 w-3.5" />
          <span>Simulate Breakdown / Traffic Spike</span>
        </button>
      </div>

      {/* 3. AGENTIC AI: Autonomous Reroute */}
      <div className="rounded border border-slate-800 bg-[#0B1220] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-100">
            03. Autonomous Reroute & Dispatch
          </span>
          <span className="font-mono text-[11px] text-emerald-400">Agentic AI</span>
        </div>
        <p className="text-xs text-slate-400 leading-relaxed">
          Wakes Dispatcher Agent, audits nearby branch paper stock, calls{' '}
          <span className="font-mono text-slate-300">reroute_shipment()</span> &{' '}
          <span className="font-mono text-slate-300">dispatch_backup_truck()</span>, draws
          dashed amber bypass route, and issues a corporate memo.
        </p>
        <button
          type="button"
          onClick={() => onTriggerAutonomousReroute(selectedShipment.id)}
          className="inline-flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 transition-colors whitespace-nowrap"
        >
          <Bot className="h-3.5 w-3.5" />
          <span>Trigger Autonomous Reroute</span>
        </button>
      </div>

      {/* Reset Simulation */}
      <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-3">
        <span className="text-[11px] text-slate-400">
          Restore baseline fleet & inventory
        </span>
        <button
          type="button"
          onClick={onResetSimulation}
          className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:border-slate-600 transition-colors whitespace-nowrap"
        >
          <RotateCcw className="h-3.5 w-3.5 text-slate-400" />
          <span>Reset Simulation</span>
        </button>
      </div>

      {/* Modular Hook Readiness Note */}
      <div className="rounded border border-slate-800/80 bg-slate-900/40 px-3 py-2 flex items-center justify-between text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <RefreshCw className="h-3 w-3 text-slate-500" />
          Local Engine Active (1.4s tick)
        </span>
        <span className="font-mono text-slate-400">
          {getIntegrationConfig().supabaseConfigured
            ? 'Supabase Connected · Gemini Ready'
            : 'Supabase · Gemini Ready'}
        </span>
      </div>
    </div>
  );
};
