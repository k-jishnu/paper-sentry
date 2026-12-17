import { AlertTriangle, CheckCircle2, Navigation, Radio, Wrench } from 'lucide-react';
import React from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AnomalyType, Shipment } from '../lib/types';

interface TelemetryRiskTabProps {
  shipments: Shipment[];
  selectedShipment: Shipment;
  onSelectShipment: (id: string) => void;
}

function getAnomalyMeta(anomaly: AnomalyType) {
  switch (anomaly) {
    case 'BREAKDOWN':
      return {
        label: 'BREAKDOWN',
        classes: 'border-red-500/40 bg-red-500/10 text-red-300',
        Icon: Wrench,
      };
    case 'PACKET_LOSS':
      return {
        label: 'PACKET_LOSS',
        classes: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
        Icon: Radio,
      };
    case 'ROUTE_DEVIATION':
      return {
        label: 'ROUTE_DEVIATION',
        classes: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
        Icon: Navigation,
      };
    case 'GPS_SPOOF':
      return {
        label: 'GPS_SPOOF',
        classes: 'border-red-500/40 bg-red-500/10 text-red-300',
        Icon: AlertTriangle,
      };
    default:
      return {
        label: 'NORMAL',
        classes: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
        Icon: CheckCircle2,
      };
  }
}

export const TelemetryRiskTab: React.FC<TelemetryRiskTabProps> = ({
  shipments,
  selectedShipment,
  onSelectShipment,
}) => {
  const anomalyMeta = getAnomalyMeta(selectedShipment.anomaly);
  const AnomalyIcon = anomalyMeta.Icon;

  const riskBarColor =
    selectedShipment.delayRiskScore >= 70
      ? 'bg-red-500'
      : selectedShipment.delayRiskScore >= 35
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  return (
    <div className="space-y-4">
      {/* Truck Selector Row */}
      <div>
        <label
          htmlFor="telemetry-shipment-select"
          className="block text-xs font-medium text-slate-400 mb-1.5"
        >
          Active Telemetry Stream
        </label>
        <select
          id="telemetry-shipment-select"
          value={selectedShipment.id}
          onChange={(e) => onSelectShipment(e.target.value)}
          className="w-full rounded border border-slate-700 bg-[#0B1220] px-3 py-2 text-xs font-mono text-slate-100 focus:border-amber-400 focus:outline-none"
        >
          {shipments.map((s) => (
            <option key={s.id} value={s.id}>
              {s.id} · {s.cargo} ({s.originBranchId} → {s.destinationBranchId})
            </option>
          ))}
        </select>
      </div>

      {/* Shipment Identity & Anomaly Badge */}
      <div className="rounded border border-slate-800 bg-[#0B1220] p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-400 font-mono">
              <span className="text-slate-100 font-semibold">{selectedShipment.id}</span>
              <span aria-hidden="true">·</span>
              <span>{selectedShipment.truckUnit}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{selectedShipment.driver}</span>
            </div>
            <h3 className="mt-1 text-sm font-semibold text-slate-100 truncate">
              {selectedShipment.cargo}
            </h3>
            <div className="mt-1 text-xs text-slate-400">
              {selectedShipment.originName} → {selectedShipment.destinationName}
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-mono font-semibold whitespace-nowrap shrink-0 ${anomalyMeta.classes}`}
          >
            <AnomalyIcon className="h-3.5 w-3.5" />
            <span>{anomalyMeta.label}</span>
          </span>
        </div>
      </div>

      {/* Live Telemetry & Cargo Manifest Grid (Tabular Numerals) */}
      <div className="grid grid-cols-2 divide-x divide-y divide-slate-800 rounded border border-slate-800 bg-[#0B1220]">
        <div className="p-3">
          <div className="text-[11px] text-slate-400">Destination Branch</div>
          <div className="mt-1">
            <div className="text-xs font-semibold text-slate-100 truncate">
              {selectedShipment.destinationName}{' '}
              <span className="font-mono text-amber-400">
                ({selectedShipment.destinationBranchId})
              </span>
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              From {selectedShipment.originName} ({selectedShipment.originBranchId})
            </div>
          </div>
        </div>

        <div className="p-3">
          <div className="text-[11px] text-slate-400">Cargo Load</div>
          <div className="mt-1">
            <div className="font-mono text-xs font-semibold text-emerald-400 tabular-nums">
              {selectedShipment.reamsCount.toLocaleString()} reams
            </div>
            <div className="text-[11px] text-slate-300 truncate" title={selectedShipment.cargo}>
              {selectedShipment.cargo}
            </div>
          </div>
        </div>

        <div className="p-3">
          <div className="text-[11px] text-slate-400">Velocity / Z-Score</div>
          <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
            <span className="text-base font-semibold text-slate-50">
              {selectedShipment.speed.toFixed(1)} <span className="text-xs text-slate-400">mph</span>
            </span>
            <span
              className={`text-xs ${
                selectedShipment.riskBreakdown.speedZScore < -1.5
                  ? 'text-red-400'
                  : 'text-slate-400'
              }`}
            >
              Z={selectedShipment.riskBreakdown.speedZScore.toFixed(2)}
            </span>
          </div>
        </div>

        <div className="p-3">
          <div className="text-[11px] text-slate-400">Cargo Temp / ETA</div>
          <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
            <span className="text-base font-semibold text-slate-50">
              {selectedShipment.cargo_temp.toFixed(1)}°F
            </span>
            <span className="text-xs text-slate-300">
              {selectedShipment.riskBreakdown.predictedEtaMinutes}m
              {selectedShipment.riskBreakdown.etaDeltaMinutes > 0 && (
                <span className="text-amber-400">
                  {' '}
                  (+{selectedShipment.riskBreakdown.etaDeltaMinutes}m)
                </span>
              )}
            </span>
          </div>
        </div>

        <div className="p-3">
          <div className="text-[11px] text-slate-400">Packet Sequence</div>
          <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
            <span className="text-sm font-semibold text-slate-100">
              #{selectedShipment.packet_seq}
            </span>
            <span
              className={`text-[11px] ${
                selectedShipment.network_status === 'PACKET_LOSS'
                  ? 'text-amber-400'
                  : selectedShipment.network_status === 'RECONCILED'
                    ? 'text-sky-400'
                    : 'text-emerald-400'
              }`}
            >
              {selectedShipment.network_status}
            </span>
          </div>
        </div>

        <div className="p-3">
          <div className="text-[11px] text-slate-400">GPS / Deviation</div>
          <div className="mt-1 font-mono tabular-nums">
            <div className="text-xs text-slate-200 truncate">
              {selectedShipment.lat.toFixed(3)}, {selectedShipment.lng.toFixed(3)}
            </div>
            <div className="text-[11px] text-slate-400">
              {selectedShipment.riskBreakdown.routeDeviationMiles.toFixed(2)} mi off-corridor
            </div>
          </div>
        </div>
      </div>

      {/* Live Recharts Sparkline: Speed & Delay Risk */}
      <div className="rounded border border-slate-800 bg-[#0B1220] p-3.5">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-medium text-slate-300">
            Speed (mph) vs. Delay Risk (%)
          </span>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            Last {selectedShipment.history.length} frames
          </span>
        </div>

        <div className="h-[175px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={selectedShipment.history}
              margin={{ top: 6, right: 6, left: -24, bottom: 0 }}
            >
              <defs>
                <linearGradient id="riskFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#F59E0B" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="time"
                tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={{ stroke: '#1E293B' }}
                tickLine={false}
                minTickGap={22}
              />
              <YAxis
                domain={[0, 100]}
                tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0F172A',
                  borderColor: '#334155',
                  borderRadius: '6px',
                  fontSize: '11px',
                  fontFamily: 'JetBrains Mono',
                }}
                labelStyle={{ color: '#94A3B8' }}
              />
              <Area
                type="monotone"
                dataKey="riskScore"
                name="Delay Risk %"
                stroke="#F59E0B"
                strokeWidth={2}
                fill="url(#riskFill)"
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="speed"
                name="Speed mph"
                stroke="#10B981"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Data Science ML Risk Breakdown */}
      <div className="rounded border border-slate-800 bg-[#0B1220] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-300">
            ML Delay Risk Decomposition
          </span>
          <span className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
            {selectedShipment.delayRiskScore}%
          </span>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-sm bg-slate-800">
          <div
            className={`h-full transition-all duration-300 ${riskBarColor}`}
            style={{ width: `${selectedShipment.delayRiskScore}%` }}
          />
        </div>

        <div className="space-y-1.5 pt-1 text-xs font-mono tabular-nums">
          <div className="flex items-center justify-between text-slate-400">
            <span>Speed Z-Score Penalty</span>
            <span className="text-slate-200">
              +{selectedShipment.riskBreakdown.speedAnomalyScore} pts
            </span>
          </div>
          <div className="flex items-center justify-between text-slate-400">
            <span>Haversine Corridor Deviation</span>
            <span className="text-slate-200">
              +{selectedShipment.riskBreakdown.routeDeviationScore} pts
            </span>
          </div>
          <div className="flex items-center justify-between text-slate-400">
            <span>Packet Loss / Buffer Penalty</span>
            <span className="text-slate-200">
              +{selectedShipment.riskBreakdown.networkIntegrityPenalty} pts
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
