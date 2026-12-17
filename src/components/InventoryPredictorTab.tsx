import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Database,
  PackageCheck,
  RefreshCw,
  Truck,
} from 'lucide-react';
import React from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BranchPredictionMetrics, RestockRecommendation } from '../lib/types';

interface InventoryPredictorTabProps {
  predictions: BranchPredictionMetrics[];
  selectedBranchId: string;
  onSelectBranch: (branchId: string) => void;
  inventorySyncSource: 'supabase' | 'local';
  inventorySyncNote?: string;
  restockLogs: RestockRecommendation[];
  onAutoRestockDispatch: (branchId: string) => void;
  onRefreshInventory: () => void;
  onInspectShipment: (shipmentId: string) => void;
  onOpenAgentTrace: () => void;
}

export const InventoryPredictorTab: React.FC<InventoryPredictorTabProps> = ({
  predictions,
  selectedBranchId,
  onSelectBranch,
  inventorySyncSource,
  inventorySyncNote,
  restockLogs,
  onAutoRestockDispatch,
  onRefreshInventory,
  onInspectShipment,
  onOpenAgentTrace,
}) => {
  const selected =
    predictions.find((p) => p.branchId === selectedBranchId) ?? predictions[0];

  if (!selected) {
    return null;
  }

  const riskBarColor =
    selected.stockoutRiskPct >= 70
      ? 'bg-red-500'
      : selected.stockoutRiskPct >= 35
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  const urgencyClass =
    selected.restockUrgency === 'CRITICAL'
      ? 'border-red-500/40 bg-red-500/10 text-red-300'
      : selected.restockUrgency === 'ELEVATED'
        ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
        : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300';

  const recentForBranch = restockLogs.filter((r) => r.branch_id === selected.branchId).slice(0, 2);

  return (
    <div className="space-y-4">
      {/* Header Row: Sync Status + Refresh */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-medium text-slate-200">
            Branch Inventory Predictor
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <Database className="h-3 w-3 shrink-0 text-slate-400" />
            <span className="truncate">
              {inventorySyncSource === 'supabase'
                ? 'Synced with warehouse_inventory'
                : inventorySyncNote || 'Local fallback store'}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onRefreshInventory}
          className="inline-flex items-center gap-1 rounded border border-slate-800 bg-[#0B111E] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className="h-3 w-3" />
          <span>Sync</span>
        </button>
      </div>

      {/* 5-Branch Selector */}
      <div
        role="tablist"
        aria-label="Select Dunder Mifflin branch"
        className="flex flex-wrap gap-1 rounded border border-slate-800/90 bg-[#090E1A] p-1"
      >
        {predictions.map((p) => {
          const active = p.branchId === selected.branchId;
          const isCrit = p.stockoutRiskPct >= 70;
          const isWarn = !isCrit && p.stockoutRiskPct >= 35;
          return (
            <button
              key={p.branchId}
              type="button"
              onClick={() => onSelectBranch(p.branchId)}
              className={`flex-1 min-w-[66px] rounded py-1.5 px-2 text-[11px] font-mono font-medium transition-colors whitespace-nowrap flex items-center justify-center gap-1.5 ${
                active
                  ? 'bg-slate-800 text-slate-50 border border-slate-700'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                  isCrit ? 'bg-red-400' : isWarn ? 'bg-amber-400' : 'bg-emerald-400'
                }`}
              />
              <span>{p.branchId}</span>
            </button>
          );
        })}
      </div>

      {/* Selected Branch Data Science KPI Grid */}
      <div className="rounded border border-slate-800/90 bg-[#0B111E] divide-y divide-slate-800/80">
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-100 truncate">
              {selected.branchName}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {selected.city}, {selected.state} · Safety floor{' '}
              <span className="font-mono text-slate-300 tabular-nums">
                {selected.safetyStockReams.toLocaleString()}
              </span>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-mono font-semibold whitespace-nowrap shrink-0 ${urgencyClass}`}
          >
            {selected.restockUrgency === 'CRITICAL' ? (
              <AlertTriangle className="h-3 w-3" />
            ) : (
              <CheckCircle2 className="h-3 w-3" />
            )}
            <span>{selected.restockUrgency}</span>
          </span>
        </div>

        <div className="grid grid-cols-2 divide-x divide-y divide-slate-800/80">
          <div className="p-3">
            <div className="text-[11px] text-slate-400">Live Stock / Burn</div>
            <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
              <span className="text-sm font-semibold text-slate-50">
                {selected.currentReams.toLocaleString()}
              </span>
              <span className="text-[11px] text-slate-400">
                -{selected.dailyBurnRate.toLocaleString()}/d
              </span>
            </div>
          </div>

          <div className="p-3">
            <div className="text-[11px] text-slate-400">Days-of-Supply (DoS)</div>
            <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
              <span
                className={`text-sm font-semibold ${
                  selected.effectiveDosDays < 5
                    ? 'text-red-400'
                    : selected.effectiveDosDays < 8
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }`}
              >
                {selected.effectiveDosDays.toFixed(1)}d
              </span>
              {selected.effectiveDosDays < selected.baseDosDays ? (
                <span className="text-[11px] text-amber-400">
                  base {selected.baseDosDays.toFixed(1)}d
                </span>
              ) : (
                <span className="text-[11px] text-slate-500">nominal</span>
              )}
            </div>
          </div>

          <div className="p-3">
            <div className="text-[11px] text-slate-400">EOQ / Optimal Order</div>
            <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
              <span className="text-xs font-semibold text-slate-100">
                {selected.eoqReams.toLocaleString()} reams
              </span>
            </div>
            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
              ROP {selected.reorderPointReams.toLocaleString()}
            </div>
          </div>

          <div className="p-3">
            <div className="text-[11px] text-slate-400">Recommended Restock</div>
            <div className="mt-1 font-mono text-xs font-semibold text-amber-400 tabular-nums">
              +{selected.recommendedRestockQty.toLocaleString()} reams
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              EOQ + disruption buffer
            </div>
          </div>
        </div>

        {/* Stockout Risk Bar */}
        <div className="p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-200">
              Predicted Stockout Risk
            </span>
            <div className="flex items-center gap-2 font-mono tabular-nums">
              {selected.inboundDelayImpactPct > 0 && (
                <span className="text-[11px] text-amber-400">
                  +{selected.inboundDelayImpactPct}% inbound impact
                </span>
              )}
              <span className="text-sm font-semibold text-slate-50">
                {selected.stockoutRiskPct}%
              </span>
            </div>
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-xs bg-slate-800">
            <div
              className={`h-full transition-all duration-300 ${riskBarColor}`}
              style={{ width: `${selected.stockoutRiskPct}%` }}
            />
          </div>

          {/* CP1 Shipment Coupling Status */}
          {selected.impactedShipments.length > 0 ? (
            <div className="pt-1 space-y-1">
              {selected.impactedShipments.map((imp) => (
                <div
                  key={imp.id}
                  className="flex items-center justify-between gap-2 text-[11px] font-mono"
                >
                  <button
                    type="button"
                    onClick={() => onInspectShipment(imp.id)}
                    className="inline-flex items-center gap-1.5 text-amber-300 hover:underline whitespace-nowrap"
                  >
                    <Truck className="h-3 w-3 shrink-0" />
                    <span>
                      {imp.id} · {imp.anomaly}
                    </span>
                  </button>
                  <span className="text-slate-400 tabular-nums">
                    {imp.reamsCount.toLocaleString()} reams (+{imp.riskSpikePct}% risk)
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[11px] text-slate-500">
              Inbound CP1 fleet to {selected.branchId} operating nominally.
            </div>
          )}
        </div>
      </div>

      {/* 7-Day Demand & Stock Forecast (Recharts AreaChart) */}
      <div className="rounded border border-slate-800/90 bg-[#0B111E] p-3.5">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span className="text-xs font-medium text-slate-200">
            7-Day Demand Forecast
          </span>
          <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 bg-amber-400" />
              Projected
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 bg-emerald-400" />
              Baseline
            </span>
          </div>
        </div>

        <div className="h-[164px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={selected.forecast7Day}
              margin={{ top: 4, right: 6, left: -14, bottom: 0 }}
            >
              <defs>
                <linearGradient id="projectedStockFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#F59E0B" stopOpacity={0.0} />
                </linearGradient>
                <linearGradient id="baselineStockFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10B981" stopOpacity={0.14} />
                  <stop offset="95%" stopColor="#10B981" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#1E293B" strokeDasharray="2 4" vertical={false} />
              <XAxis
                dataKey="day"
                tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={{ stroke: '#1E293B' }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v: number) => `${Math.round(v / 1000)}k`}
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
                formatter={(value, name) => [
                  `${Number(value ?? 0).toLocaleString()} reams`,
                  String(name ?? ''),
                ]}
              />
              <ReferenceLine
                y={selected.safetyStockReams}
                stroke="#EF4444"
                strokeDasharray="3 3"
              />
              <Area
                type="monotone"
                dataKey="baseline_stock"
                name="Scheduled Baseline"
                stroke="#10B981"
                strokeWidth={1.5}
                fill="url(#baselineStockFill)"
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="projected_stock"
                name="Projected Stock"
                stroke="#F59E0B"
                strokeWidth={1.85}
                fill="url(#projectedStockFill)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* One-Click Auto-Restock / Dispatch Action */}
      <div className="rounded border border-slate-800/90 bg-[#0B111E] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-200">
              Autonomous Inventory Action
            </div>
            <div className="text-[11px] text-slate-500">
              Logs to <span className="font-mono text-slate-400">restock_recommendations</span>{' '}
              & Agent Trace
            </div>
          </div>
          <button
            type="button"
            onClick={() => onAutoRestockDispatch(selected.branchId)}
            className="inline-flex items-center gap-1.5 rounded border border-amber-500/50 bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
          >
            <PackageCheck className="h-3.5 w-3.5" />
            <span>Auto-Restock / Dispatch</span>
          </button>
        </div>

        {recentForBranch.length > 0 && (
          <div className="border-t border-slate-800/80 pt-2 space-y-1.5">
            {recentForBranch.map((rec) => (
              <div
                key={rec.id}
                className="flex items-center justify-between gap-2 text-[11px] font-mono"
              >
                <span className="text-emerald-400 truncate">
                  {rec.id} · +{rec.recommended_reams.toLocaleString()} reams (from{' '}
                  {rec.source_branch_id})
                </span>
                <button
                  type="button"
                  onClick={onOpenAgentTrace}
                  className="inline-flex items-center gap-1 text-amber-400 hover:underline whitespace-nowrap shrink-0"
                >
                  <Bot className="h-3 w-3" />
                  <span>Trace</span>
                  <ArrowRight className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* All 5 Branches Live Overview Table */}
      <div className="rounded border border-slate-800/90 bg-[#0B111E] overflow-hidden">
        <div className="px-3.5 py-2 border-b border-slate-800/80 bg-[#090E1A] flex items-center justify-between">
          <span className="text-[11px] font-medium text-slate-300">
            5-Branch Warehouse Stock
          </span>
          <span className="font-mono text-[10px] text-slate-500">
            SCR · STM · UTC · NSH · AKR
          </span>
        </div>

        <div className="divide-y divide-slate-800/70">
          {predictions.map((p) => {
            const isSelected = p.branchId === selected.branchId;
            const riskColor =
              p.stockoutRiskPct >= 70
                ? 'text-red-400'
                : p.stockoutRiskPct >= 35
                  ? 'text-amber-400'
                  : 'text-emerald-400';

            return (
              <button
                key={p.branchId}
                type="button"
                onClick={() => onSelectBranch(p.branchId)}
                className={`w-full grid grid-cols-[54px_1fr_62px_50px] items-center gap-2 px-3.5 py-2 text-left text-[11px] font-mono tabular-nums transition-colors ${
                  isSelected ? 'bg-slate-800/70' : 'hover:bg-slate-800/35'
                }`}
              >
                <span className="font-semibold text-slate-100">{p.branchId}</span>
                <span className="text-slate-300 truncate">
                  {p.currentReams.toLocaleString()}{' '}
                  <span className="text-slate-500">rms</span>
                </span>
                <span className="text-right text-slate-400">
                  {p.effectiveDosDays.toFixed(1)}d
                </span>
                <span className={`text-right font-semibold ${riskColor}`}>
                  {p.stockoutRiskPct}%
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
