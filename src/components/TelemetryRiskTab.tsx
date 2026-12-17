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
        classes: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300',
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
      {/* Crisp 1-Click Shipment Switcher */}
      <div
        role="tablist"
        aria-label="Select shipment telemetry stream"
        className="flex flex-wrap gap-1 rounded border border-slate-800/90 bg-[#090E1A] p-1"
      >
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
                  ? 'bg-slate-800 text-slate-50 border border-slate-700'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                  hasAlert
                    ? 'bg-red-400'
                    : hasWarn
                      ? 'bg-amber-400'
                      : 'bg-emerald-400'
                }`}
              />
              <span>{s.id}</span>
            </button>
          );
        })}
      </div>

      {/* Unified Shipment Identity & 3x2 Hairline Manifest Grid */}
      <div className="rounded border border-slate-800/90 bg-[#0B111E] divide-y divide-slate-800/80">
        {/* Identity Header */}
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
              <span className="font-semibold text-slate-50">{selectedShipment.id}</span>
              <span className="text-slate-600">·</span>
              <span>{selectedShipment.truckUnit}</span>
              <span className="text-slate-600">·</span>
              <span className="text-slate-400 truncate font-sans">
                {selectedShipment.driver}
              </span>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-mono font-semibold whitespace-nowrap shrink-0 ${anomalyMeta.classes}`}
          >
            <AnomalyIcon className="h-3 w-3" />
            <span>{anomalyMeta.label}</span>
          </span>
        </div>

        {/* 3x2 Telemetry & Cargo Cells */}
        <div className="grid grid-cols-2 divide-x divide-y divide-slate-800/80">
          <div className="p-3">
            <div className="text-[11px] text-slate-400">Destination Branch</div>
            <div className="mt-0.5 text-xs font-semibold text-slate-100 truncate">
              {selectedShipment.destinationName}{' '}
              <span className="font-mono text-amber-400">
                ({selectedShipment.destinationBranchId})
              </span>
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              From {selectedShipment.originName} ({selectedShipment.originBranchId})
            </div>
          </div>

          <div className="p-3">
            <div className="text-[11px] text-slate-400">Cargo Load</div>
            <div className="mt-0.5 font-mono text-xs font-semibold text-emerald-400 tabular-nums">
              {selectedShipment.reamsCount.toLocaleString()} reams
            </div>
            <div className="text-[11px] text-slate-300 truncate" title={selectedShipment.cargo}>
              {selectedShipment.cargo}
            </div>
          </div>

          <div className="p-3">
            <div className="text-[11px] text-slate-400">Velocity / Z-Score</div>
            <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
              <span className="text-sm font-semibold text-slate-50">
                {selectedShipment.speed.toFixed(1)}{' '}
                <span className="text-[11px] font-normal text-slate-400">mph</span>
              </span>
              <span
                className={`text-[11px] ${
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
              <span className="text-sm font-semibold text-slate-50">
                {selectedShipment.cargo_temp.toFixed(1)}°F
              </span>
              <span className="text-[11px] text-slate-300">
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
              <span className="text-xs font-semibold text-slate-100">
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
            <div className="mt-0.5 font-mono tabular-nums">
              <div className="text-xs text-slate-200 truncate">
                {selectedShipment.lat.toFixed(3)}, {selectedShipment.lng.toFixed(3)}
              </div>
              <div className="text-[11px] text-slate-500">
                {selectedShipment.riskBreakdown.routeDeviationMiles.toFixed(2)} mi off-corridor
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Speed & Delay Risk Time-Series */}
      <div className="rounded border border-slate-800/90 bg-[#0B111E] p-3.5">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span className="text-xs font-medium text-slate-200">
            Telemetry Stream
          </span>
          <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 bg-emerald-400" />
              Speed
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 bg-amber-400" />
              Risk %
            </span>
          </div>
        </div>

        <div className="h-[168px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={selectedShipment.history}
              margin={{ top: 4, right: 4, left: -26, bottom: 0 }}
            >
              <defs>
                <linearGradient id="riskFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="#F59E0B" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#1E293B" strokeDasharray="2 4" vertical={false} />
              <XAxis
                dataKey="time"
                tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={{ stroke: '#1E293B' }}
                tickLine={false}
                minTickGap={24}
              />
              <YAxis
                domain={[0, 100]}
                tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#090E1A',
                  borderColor: '#1E293B',
                  borderRadius: '4px',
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
                strokeWidth={1.75}
                fill="url(#riskFill)"
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="speed"
                name="Speed mph"
                stroke="#10B981"
                strokeWidth={1.75}
                dot={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Delay Risk Decomposition */}
      <div className="rounded border border-slate-800/90 bg-[#0B111E] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-200">
            ML Delay Risk Score
          </span>
          <span className="font-mono text-sm font-semibold text-slate-50 tabular-nums">
            {selectedShipment.delayRiskScore}%
          </span>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-xs bg-slate-800">
          <div
            className={`h-full transition-all duration-300 ${riskBarColor}`}
            style={{ width: `${selectedShipment.delayRiskScore}%` }}
          />
        </div>

        <div className="divide-y divide-slate-800/60 text-[11px] font-mono tabular-nums pt-0.5">
          <div className="flex items-center justify-between py-1.5 text-slate-400">
            <span>Speed Z-Score Penalty</span>
            <span className="text-slate-200">
              +{selectedShipment.riskBreakdown.speedAnomalyScore} pts
            </span>
          </div>
          <div className="flex items-center justify-between py-1.5 text-slate-400">
            <span>Haversine Corridor Deviation</span>
            <span className="text-slate-200">
              +{selectedShipment.riskBreakdown.routeDeviationScore} pts
            </span>
          </div>
          <div className="flex items-center justify-between pt-1.5 text-slate-400">
            <span>Packet Integrity Penalty</span>
            <span className="text-slate-200">
              +{selectedShipment.riskBreakdown.networkIntegrityPenalty} pts
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
