import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Bot,
  CheckCircle2,
  Database,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Table2,
  Truck,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildInventoryAnalyticsCsv,
  buildInventoryAnalyticsJson,
} from '../lib/inventoryEngine';
import { BranchPredictionMetrics, RestockRecommendation, ThemeMode } from '../lib/types';

export type AnalyticsViewMode = 'summary' | 'charts' | 'table' | 'export';

type SortKey =
  | 'branchId'
  | 'currentReams'
  | 'dailyBurnRate'
  | 'effectiveDosDays'
  | 'reorderPointReams'
  | 'eoqReams'
  | 'stockoutRiskPct';

interface InventoryPredictorTabProps {
  predictions: BranchPredictionMetrics[];
  selectedBranchId: string;
  onSelectBranch: (branchId: string) => void;
  demandSurgePct: number;
  onChangeDemandSurge: (pct: number) => void;
  leadTimeDaysOverride: number | null;
  onChangeLeadTimeDays: (days: number | null) => void;
  inventorySyncSource: 'supabase' | 'local';
  inventorySyncNote?: string;
  restockLogs: RestockRecommendation[];
  onAutoRestockDispatch: (branchId: string) => void;
  onRefreshInventory: () => void;
  onInspectShipment: (shipmentId: string) => void;
  onOpenAgentTrace: () => void;
  theme: ThemeMode;
}

const BRANCH_PIE_COLORS: Record<string, string> = {
  BLR: '#F59E0B',
  MUM: '#10B981',
  DEL: '#38BDF8',
  HYD: '#A78BFA',
  CCU: '#64748B',
};

const BRANCH_EST_COST_PER_REAM_INR: Record<string, number> = {
  BLR: 275,
  MUM: 310,
  DEL: 260,
  HYD: 285,
  CCU: 245,
};

export const InventoryPredictorTab: React.FC<InventoryPredictorTabProps> = ({
  predictions,
  selectedBranchId,
  onSelectBranch,
  demandSurgePct,
  onChangeDemandSurge,
  leadTimeDaysOverride,
  onChangeLeadTimeDays,
  inventorySyncSource,
  inventorySyncNote,
  restockLogs,
  onAutoRestockDispatch,
  onRefreshInventory,
  onInspectShipment,
  onOpenAgentTrace,
  theme,
}) => {
  const [viewMode, setViewMode] = useState<AnalyticsViewMode>('charts');
  const [sortKey, setSortKey] = useState<SortKey>('stockoutRiskPct');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const isLight = theme === 'light';
  const gridStroke = isLight ? '#E2E8F0' : '#1E293B';
  const tickColor = isLight ? '#475569' : '#64748B';
  const tooltipStyle = {
    backgroundColor: isLight ? '#FFFFFF' : '#090E1A',
    borderColor: isLight ? '#E2E8F0' : '#1E293B',
    borderRadius: '4px',
    fontSize: '10px',
    fontFamily: 'JetBrains Mono',
    color: isLight ? '#0F172A' : '#F1F5F9',
  };

  const selected =
    predictions.find((p) => p.branchId === selectedBranchId) ?? predictions[0];

  const sortedPredictions = useMemo(() => {
    const copy = [...predictions];
    copy.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === 'string' && typeof bv === 'string') {
        return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      const na = Number(av);
      const nb = Number(bv);
      return sortDir === 'asc' ? na - nb : nb - na;
    });
    return copy;
  }, [predictions, sortKey, sortDir]);

  const totalNetworkReams = useMemo(
    () => predictions.reduce((sum, p) => sum + p.currentReams, 0),
    [predictions]
  );

  const stockComparisonData = useMemo(
    () =>
      predictions.map((p) => ({
        branch: p.branchId,
        liveStock: p.currentReams,
        rop: p.reorderPointReams,
        isSelected: p.branchId === selected?.branchId,
      })),
    [predictions, selected?.branchId]
  );

  const riskGaugeData = useMemo(
    () =>
      [...predictions]
        .sort((a, b) => b.stockoutRiskPct - a.stockoutRiskPct)
        .map((p) => ({
          branch: p.branchId,
          riskPct: p.stockoutRiskPct,
        })),
    [predictions]
  );

  const burnVsFloorData = useMemo(() => {
    if (!selected) return [];
    const sustainableDailyBurn = Math.max(
      250,
      Math.round((selected.currentReams - selected.safetyStockReams) / 7)
    );
    return selected.forecast7Day.map((f) => ({
      day: f.day,
      dailyBurn: f.projected_demand,
      safetyFloor: sustainableDailyBurn,
    }));
  }, [selected]);

  const supplyShareData = useMemo(
    () =>
      predictions.map((p) => ({
        name: p.branchId,
        branchName: p.branchName,
        value: p.currentReams,
        sharePct:
          totalNetworkReams > 0
            ? Math.round((p.currentReams / totalNetworkReams) * 1000) / 10
            : 0,
        color: BRANCH_PIE_COLORS[p.branchId] ?? '#64748B',
      })),
    [predictions, totalNetworkReams]
  );

  const liveJsonPreview = useMemo(
    () => buildInventoryAnalyticsJson(predictions),
    [predictions]
  );

  if (!selected) {
    return null;
  }

  const unitCostInr = BRANCH_EST_COST_PER_REAM_INR[selected.branchId] ?? 275;
  const estRestockCostLakhs = ((selected.recommendedRestockQty * unitCostInr) / 100000).toFixed(2);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'branchId' || key === 'effectiveDosDays' ? 'asc' : 'desc');
    }
  };

  const triggerDownload = (content: string, mime: string, filename: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadCsv = () => {
    const csv = buildInventoryAnalyticsCsv(predictions);
    triggerDownload(
      csv,
      'text/csv;charset=utf-8;',
      `paper_sentry_india_inventory_${new Date().toISOString().slice(0, 10)}.csv`
    );
  };

  const handleDownloadJson = () => {
    triggerDownload(
      liveJsonPreview,
      'application/json;charset=utf-8;',
      `paper_sentry_india_inventory_${new Date().toISOString().slice(0, 10)}.json`
    );
  };

  const riskBarColor =
    selected.stockoutRiskPct >= 70
      ? 'bg-red-500'
      : selected.stockoutRiskPct >= 35
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  const urgencyClass =
    selected.restockUrgency === 'CRITICAL'
      ? 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
      : selected.restockUrgency === 'ELEVATED'
        ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
        : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';

  const hasWhatIfOverride = demandSurgePct !== 0 || leadTimeDaysOverride !== null;
  const recentForBranch = restockLogs
    .filter((r) => r.branch_id === selected.branchId)
    .slice(0, 2);

  const scenarioClause =
    demandSurgePct === 0
      ? 'under baseline demand conditions'
      : `under a ${demandSurgePct > 0 ? `+${demandSurgePct}% demand surge` : `${demandSurgePct}% demand contraction`} scenario`;

  const leadTimeClause = `${selected.leadTimeDays}-day supplier lead time`;

  const inboundClause =
    selected.impactedShipments.length > 0
      ? ` Inbound fleet coupling detects ${selected.impactedShipments.length} disrupted shipment${selected.impactedShipments.length > 1 ? 's' : ''} (${selected.impactedShipments.map((s) => `${s.id} · ${s.anomaly}`).join(', ')}), adding +${selected.inboundDelayImpactPct}% risk.`
      : ' All inbound NH replenishment corridors are operating normally with zero delay penalty.';

  const actionClause =
    selected.restockUrgency === 'CRITICAL'
      ? `Immediate Auto-Restock dispatch of +${selected.recommendedRestockQty.toLocaleString()} reams (est. ₹${estRestockCostLakhs}L) is strongly advised to avoid an imminent stockout.`
      : selected.restockUrgency === 'ELEVATED'
        ? `Schedule a proactive replenishment order of +${selected.recommendedRestockQty.toLocaleString()} reams (est. ₹${estRestockCostLakhs}L) aligned to the ${selected.reorderPointReams.toLocaleString()}-ream reorder point.`
        : `Stock posture remains healthy; maintain standard EOQ cadence of ${selected.eoqReams.toLocaleString()} reams (₹${unitCostInr}/ream) when stock approaches ${selected.reorderPointReams.toLocaleString()} reams.`;

  const SortIcon: React.FC<{ column: SortKey }> = ({ column }) => {
    if (sortKey !== column) {
      return <ArrowUpDown className="h-2.5 w-2.5 text-slate-400 dark:text-slate-600 shrink-0" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="h-2.5 w-2.5 text-amber-600 dark:text-amber-400 shrink-0" />
    ) : (
      <ArrowDown className="h-2.5 w-2.5 text-amber-600 dark:text-amber-400 shrink-0" />
    );
  };

  return (
    <div className="space-y-3">
      {/* Header Row: Sync Status + Sync */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
            Hub Inventory Predictor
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
          className="inline-flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
          <span>Sync</span>
        </button>
      </div>

      {/* 5-Hub Selector (BLR, MUM, DEL, HYD, CCU) */}
      <div
        role="tablist"
        aria-label="Select Indian Regional Hub"
        className="flex flex-wrap gap-1 rounded border border-slate-200 dark:border-slate-800/90 bg-slate-100 dark:bg-[#090E1A] p-1"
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
              className={`flex-1 min-w-[62px] rounded py-1.5 px-2 text-[11px] font-mono font-medium transition-colors whitespace-nowrap flex items-center justify-center gap-1.5 ${
                active
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 border border-slate-300 dark:border-slate-700 shadow-2xs dark:shadow-none'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                  isCrit
                    ? 'bg-red-500 dark:bg-red-400'
                    : isWarn
                      ? 'bg-amber-500 dark:bg-amber-400'
                      : 'bg-emerald-500 dark:bg-emerald-400'
                }`}
              />
              <span>{p.branchId}</span>
            </button>
          );
        })}
      </div>

      {/* Interactive What-If Scenario Modeling Sliders (Live Across All 4 Views) */}
      <div className="rounded border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-slate-200">
            <SlidersHorizontal className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
            <span>What-If Scenario Modeling</span>
          </span>

          {hasWhatIfOverride && (
            <button
              type="button"
              onClick={() => {
                onChangeDemandSurge(0);
                onChangeLeadTimeDays(null);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-mono text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">Daily Demand Surge</span>
              <span
                className={`font-mono font-semibold tabular-nums ${
                  demandSurgePct > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : demandSurgePct < 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-800 dark:text-slate-200'
                }`}
              >
                {demandSurgePct > 0 ? `+${demandSurgePct}%` : `${demandSurgePct}%`}
              </span>
            </div>
            <input
              type="range"
              min={-30}
              max={100}
              step={5}
              value={demandSurgePct}
              onChange={(e) => onChangeDemandSurge(Number(e.target.value))}
              aria-label="Daily Demand Surge Percentage"
              className="w-full h-1.5 rounded bg-slate-200 dark:bg-slate-800 accent-amber-500 dark:accent-amber-400 cursor-pointer"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">Supplier Lead Time</span>
              <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                {selected.leadTimeDays}d
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={14}
              step={1}
              value={selected.leadTimeDays}
              onChange={(e) => onChangeLeadTimeDays(Number(e.target.value))}
              aria-label="Supplier Lead Time in Days"
              className="w-full h-1.5 rounded bg-slate-200 dark:bg-slate-800 accent-amber-500 dark:accent-amber-400 cursor-pointer"
            />
          </label>
        </div>
      </div>

      {/* Statistical Analytics Strip */}
      <div className="rounded border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] divide-y divide-slate-200 dark:divide-slate-800/80">
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-50 dark:bg-[#090E1A]">
          <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
            Statistical Telemetry ({selected.branchId} · ₹{unitCostInr}/rm)
          </span>
          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
            MAPE {selected.mapePct.toFixed(1)}% · RMSE {selected.rmseReams} rms
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-slate-200 dark:divide-slate-800/80">
          <div className="p-2">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Mean Burn</div>
            <div className="mt-0.5 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {selected.meanDailyBurn.toLocaleString()}/d
            </div>
          </div>

          <div className="p-2">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Std Dev (σ)</div>
            <div className="mt-0.5 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              ±{selected.stdDevSigma.toLocaleString()}
            </div>
          </div>

          <div className="p-2">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Z-Score</div>
            <div
              className={`mt-0.5 font-mono text-xs font-semibold tabular-nums truncate ${
                selected.zScoreAnomalyFlag === 'SURGE_ANOMALY'
                  ? 'text-red-600 dark:text-red-400'
                  : selected.zScoreAnomalyFlag === 'DROP_ANOMALY'
                    ? 'text-sky-600 dark:text-sky-400'
                    : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {selected.burnZScore >= 0 ? '+' : ''}
              {selected.burnZScore.toFixed(2)}{' '}
              <span className="text-[10px] font-normal">
                {selected.zScoreAnomalyFlag === 'NOMINAL'
                  ? 'OK'
                  : selected.zScoreAnomalyFlag === 'SURGE_ANOMALY'
                    ? 'SURGE'
                    : 'DROP'}
              </span>
            </div>
          </div>

          <div className="p-2" title="Safety Stock = Z(1.65) * sigma * sqrt(Lead Time)">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Safety (Z·σ·√LT)</div>
            <div className="mt-0.5 font-mono text-xs font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
              {selected.safetyStockReams.toLocaleString()}
            </div>
          </div>
        </div>
      </div>

      {/* Analytics View Toggle Bar (4 Buttons Right Above Results/Chart Section) */}
      <div
        role="tablist"
        aria-label="Analytics View Format"
        className="grid grid-cols-4 gap-1 rounded border border-slate-200 dark:border-slate-800/90 bg-slate-100 dark:bg-[#090E1A] p-1"
      >
        {(
          [
            { id: 'summary', label: 'Summary', Icon: FileText },
            { id: 'charts', label: 'Charts', Icon: BarChart3 },
            { id: 'table', label: 'Table', Icon: Table2 },
            { id: 'export', label: 'Export', Icon: Download },
          ] as const
        ).map(({ id, label, Icon }) => {
          const active = viewMode === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setViewMode(id)}
              className={`flex items-center justify-center gap-1.5 rounded py-1.5 px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white dark:bg-[#0F172A] text-amber-600 dark:text-amber-400 border border-amber-500/50 dark:border-amber-500/40 shadow-2xs dark:shadow-none'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* VIEW 1: SUMMARY (EXECUTIVE PARAGRAPH VIEW + KPI DETAILS) */}
      {viewMode === 'summary' && (
        <div className="space-y-3">
          <div className="rounded border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] divide-y divide-slate-200 dark:divide-slate-800/80">
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-50 dark:bg-[#090E1A]">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  Executive Analytics Brief · {selected.branchName}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {selected.city}, {selected.state} · Model backtest{' '}
                  <span className="font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {(100 - selected.mapePct).toFixed(1)}%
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

            {/* Executive Narrative Paragraph */}
            <div className="p-3.5">
              <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                <span className="font-semibold text-amber-600 dark:text-amber-400">
                  {selected.branchName}
                </span>{' '}
                ({selected.branchId}) currently holds{' '}
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-50">
                  {selected.currentReams.toLocaleString()} reams
                </span>{' '}
                {scenarioClause} with a projected burn rate of{' '}
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-50">
                  {selected.dailyBurnRate.toLocaleString()} reams/day
                </span>{' '}
                and a <span className="font-mono text-slate-900 dark:text-slate-100">{leadTimeClause}</span>. Effective
                Days-of-Supply stands at{' '}
                <span
                  className={`font-mono font-semibold ${
                    selected.effectiveDosDays < selected.leadTimeDays
                      ? 'text-red-600 dark:text-red-400'
                      : selected.effectiveDosDays < selected.leadTimeDays + 4
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {selected.effectiveDosDays.toFixed(1)} days
                </span>{' '}
                against a{' '}
                <span className="font-mono text-slate-900 dark:text-slate-100">
                  {selected.safetyStockReams.toLocaleString()}-ream
                </span>{' '}
                safety floor, placing predicted Stockout Risk at{' '}
                <span
                  className={`font-mono font-semibold ${
                    selected.stockoutRiskPct >= 70
                      ? 'text-red-600 dark:text-red-400'
                      : selected.stockoutRiskPct >= 35
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {selected.stockoutRiskPct}%
                </span>
                .{inboundClause} {actionClause}
              </p>
            </div>

            {/* Key Quantitative Readout */}
            <div className="grid grid-cols-2 divide-x divide-y divide-slate-200 dark:divide-slate-800/80">
              <div className="p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Live Stock / Burn</div>
                <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                    {selected.currentReams.toLocaleString()}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    -{selected.dailyBurnRate.toLocaleString()}/d
                  </span>
                </div>
              </div>

              <div className="p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Days-of-Supply (DoS)</div>
                <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                  <span
                    className={`text-sm font-semibold ${
                      selected.effectiveDosDays < selected.leadTimeDays
                        ? 'text-red-600 dark:text-red-400'
                        : selected.effectiveDosDays < selected.leadTimeDays + 4
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {selected.effectiveDosDays.toFixed(1)}d
                  </span>
                  <span className="text-[11px] text-slate-500">
                    LT {selected.leadTimeDays}d
                  </span>
                </div>
              </div>

              <div className="p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">EOQ / Reorder Point</div>
                <div className="mt-1 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {selected.eoqReams.toLocaleString()} reams
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  ROP {selected.reorderPointReams.toLocaleString()}
                </div>
              </div>

              <div className="p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Recommended Restock</div>
                <div className="mt-1 font-mono text-xs font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                  +{selected.recommendedRestockQty.toLocaleString()} reams
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  Est. ₹{estRestockCostLakhs}L · EOQ + buffer
                </div>
              </div>
            </div>

            {/* Stockout Risk Bar + CP1 Shipments */}
            <div className="p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  Predicted Stockout Risk
                </span>
                <div className="flex items-center gap-2 font-mono tabular-nums">
                  {selected.inboundDelayImpactPct > 0 && (
                    <span className="text-[11px] text-amber-600 dark:text-amber-400">
                      +{selected.inboundDelayImpactPct}% inbound impact
                    </span>
                  )}
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                    {selected.stockoutRiskPct}%
                  </span>
                </div>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-xs bg-slate-200 dark:bg-slate-800">
                <div
                  className={`h-full transition-all duration-300 ${riskBarColor}`}
                  style={{ width: `${selected.stockoutRiskPct}%` }}
                />
              </div>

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
                        className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-300 hover:underline whitespace-nowrap"
                      >
                        <Truck className="h-3 w-3 shrink-0" />
                        <span>
                          {imp.id} · {imp.anomaly}
                        </span>
                      </button>
                      <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                        {imp.reamsCount.toLocaleString()} rms (+{imp.riskSpikePct}%)
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-slate-500">
                  Inbound NH fleet to {selected.branchId} operating nominally.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: CHARTS (5 RECHARTS VISUAL ANALYTICS GRID) */}
      {viewMode === 'charts' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {/* Chart 1: 7-Day Demand Forecast (Area Chart) */}
          <div className="sm:col-span-2 rounded border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-3">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200">
                1. 7-Day Demand Forecast ({selected.branchId})
              </span>
              <div className="flex items-center gap-2.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <span className="h-0.5 w-2.5 bg-amber-500 dark:bg-amber-400" />
                  Projected
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-0.5 w-2.5 bg-emerald-500 dark:bg-emerald-400" />
                  Baseline
                </span>
              </div>
            </div>

            <div className="h-[154px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={selected.forecast7Day}
                  margin={{ top: 4, right: 6, left: -16, bottom: 0 }}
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
                  <CartesianGrid stroke={gridStroke} strokeDasharray="2 4" vertical={false} />
                  <XAxis
                    dataKey="day"
                    tick={{ fill: tickColor, fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    axisLine={{ stroke: gridStroke }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v: number) => `${Math.round(v / 1000)}k`}
                    tick={{ fill: tickColor, fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    labelStyle={{ color: isLight ? '#64748B' : '#94A3B8' }}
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
                    name="Baseline"
                    stroke="#10B981"
                    strokeWidth={1.5}
                    fill="url(#baselineStockFill)"
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="projected_stock"
                    name="Projected"
                    stroke="#F59E0B"
                    strokeWidth={1.85}
                    fill="url(#projectedStockFill)"
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 2: 5-Hub Stock Comparison (Bar Chart) */}
          <div className="rounded border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-3">
            <div className="flex items-center justify-between gap-1 mb-2">
              <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200 truncate">
                2. 5-Hub Stock vs ROP
              </span>
              <span className="font-mono text-[10px] text-slate-500">rms</span>
            </div>

            <div className="h-[140px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={stockComparisonData}
                  margin={{ top: 4, right: 4, left: -20, bottom: 0 }}
                >
                  <CartesianGrid stroke={gridStroke} strokeDasharray="2 4" vertical={false} />
                  <XAxis
                    dataKey="branch"
                    tick={{ fill: tickColor, fontSize: 9, fontFamily: 'JetBrains Mono' }}
                    axisLine={{ stroke: gridStroke }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v: number) => `${Math.round(v / 1000)}k`}
                    tick={{ fill: tickColor, fontSize: 9, fontFamily: 'JetBrains Mono' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(value, name) => [
                      `${Number(value ?? 0).toLocaleString()} rms`,
                      String(name ?? ''),
                    ]}
                  />
                  <Bar dataKey="liveStock" name="Stock" radius={[2, 2, 0, 0]} isAnimationActive={false}>
                    {stockComparisonData.map((entry) => (
                      <Cell
                        key={entry.branch}
                        fill={entry.isSelected ? '#F59E0B' : '#10B981'}
                      />
                    ))}
                  </Bar>
                  <Bar
                    dataKey="rop"
                    name="ROP"
                    fill={isLight ? '#CBD5E1' : '#334155'}
                    radius={[2, 2, 0, 0]}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 3: Stockout Risk % Horizontal Bar Gauge */}
          <div className="rounded border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-3">
            <div className="flex items-center justify-between gap-1 mb-2">
              <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200 truncate">
                3. Stockout Risk % Gauge
              </span>
              <span
                className={`font-mono text-[10px] font-semibold tabular-nums ${
                  selected.stockoutRiskPct >= 70
                    ? 'text-red-600 dark:text-red-400'
                    : selected.stockoutRiskPct >= 35
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {selected.branchId} {selected.stockoutRiskPct}%
              </span>
            </div>

            <div className="h-[140px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={riskGaugeData}
                  layout="vertical"
                  margin={{ top: 2, right: 10, left: -18, bottom: 0 }}
                >
                  <CartesianGrid stroke={gridStroke} strokeDasharray="2 4" horizontal={false} />
                  <XAxis
                    type="number"
                    domain={[0, 100]}
                    tick={{ fill: tickColor, fontSize: 9, fontFamily: 'JetBrains Mono' }}
                    axisLine={{ stroke: gridStroke }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="branch"
                    tick={{
                      fill: isLight ? '#0F172A' : '#CBD5E1',
                      fontSize: 9,
                      fontFamily: 'JetBrains Mono',
                    }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(value) => [`${Number(value ?? 0)}%`, 'Stockout Risk']}
                  />
                  <Bar
                    dataKey="riskPct"
                    name="Risk %"
                    radius={[0, 2, 2, 0]}
                    barSize={12}
                    isAnimationActive={false}
                  >
                    {riskGaugeData.map((entry) => (
                      <Cell
                        key={entry.branch}
                        fill={
                          entry.riskPct >= 70
                            ? '#EF4444'
                            : entry.riskPct >= 35
                              ? '#F59E0B'
                              : '#10B981'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 4: Daily Burn vs. Safety Floor (Line Chart) */}
          <div className="rounded border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-3">
            <div className="flex items-center justify-between gap-1 mb-2">
              <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200 truncate">
                4. Burn vs. Safety Floor
              </span>
              <span className="font-mono text-[10px] text-slate-500">rms/d</span>
            </div>

            <div className="h-[140px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={burnVsFloorData}
                  margin={{ top: 4, right: 6, left: -20, bottom: 0 }}
                >
                  <CartesianGrid stroke={gridStroke} strokeDasharray="2 4" vertical={false} />
                  <XAxis
                    dataKey="day"
                    tick={{ fill: tickColor, fontSize: 9, fontFamily: 'JetBrains Mono' }}
                    axisLine={{ stroke: gridStroke }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v: number) => `${(v / 1000).toFixed(1)}k`}
                    tick={{ fill: tickColor, fontSize: 9, fontFamily: 'JetBrains Mono' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(value, name) => [
                      `${Number(value ?? 0).toLocaleString()} rms/d`,
                      String(name ?? ''),
                    ]}
                  />
                  <Line
                    type="monotone"
                    dataKey="dailyBurn"
                    name="Daily Burn"
                    stroke="#F59E0B"
                    strokeWidth={1.8}
                    dot={{ r: 2, fill: '#F59E0B' }}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="safetyFloor"
                    name="Safe Floor"
                    stroke="#10B981"
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 5: Supply Share by Hub (Donut Chart) */}
          <div className="rounded border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-3">
            <div className="flex items-center justify-between gap-1 mb-2">
              <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200 truncate">
                5. Supply Share by Hub
              </span>
              <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                {Math.round(totalNetworkReams / 1000)}k tot
              </span>
            </div>

            <div className="flex items-center gap-2 h-[140px]">
              <div className="w-[54%] h-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={supplyShareData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={28}
                      outerRadius={48}
                      paddingAngle={2}
                      stroke={isLight ? '#FFFFFF' : '#0B111E'}
                      strokeWidth={1.5}
                      isAnimationActive={false}
                    >
                      {supplyShareData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(value) => [
                        `${Number(value ?? 0).toLocaleString()} reams`,
                        'Stock',
                      ]}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="w-[46%] space-y-1 font-mono text-[10px] tabular-nums">
                {supplyShareData.map((item) => (
                  <div
                    key={item.name}
                    className="flex items-center justify-between gap-1 text-slate-700 dark:text-slate-300"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-xs shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span
                        className={
                          item.name === selected.branchId
                            ? 'text-amber-600 dark:text-amber-400 font-semibold'
                            : 'text-slate-700 dark:text-slate-300'
                        }
                      >
                        {item.name}
                      </span>
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">{item.sharePct}%</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 3: TABLE (SORTABLE 5-HUB DATA GRID) */}
      {viewMode === 'table' && (
        <div className="rounded border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] overflow-hidden">
          <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800/80 bg-slate-50 dark:bg-[#090E1A] flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200">
              5-Hub Analytics Data Grid
            </span>
            <span className="font-mono text-[10px] text-slate-500">
              Click column to sort
            </span>
          </div>

          <div className="overflow-x-auto sentry-scroll">
            <table className="w-full border-collapse text-left font-mono text-[11px] tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090E1A] text-[10px] text-slate-500 dark:text-slate-400">
                  {(
                    [
                      { key: 'branchId', label: 'Hub', align: 'left' },
                      { key: 'currentReams', label: 'Stock', align: 'right' },
                      { key: 'dailyBurnRate', label: 'Burn', align: 'right' },
                      { key: 'effectiveDosDays', label: 'DoS', align: 'right' },
                      { key: 'reorderPointReams', label: 'ROP', align: 'right' },
                      { key: 'eoqReams', label: 'EOQ', align: 'right' },
                      { key: 'stockoutRiskPct', label: 'Risk', align: 'right' },
                    ] as const
                  ).map((col) => (
                    <th key={col.key} className="px-2.5 py-2 font-medium whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSort(col.key)}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 transition-colors ${
                          col.align === 'right' ? 'flex-row-reverse ml-auto' : ''
                        }`}
                      >
                        <SortIcon column={col.key} />
                        <span>{col.label}</span>
                      </button>
                    </th>
                  ))}
                  <th className="px-2.5 py-2 font-medium text-right whitespace-nowrap">
                    Status
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                {sortedPredictions.map((p) => {
                  const isSelected = p.branchId === selected.branchId;
                  const statusBadge =
                    p.restockUrgency === 'CRITICAL'
                      ? 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
                      : p.restockUrgency === 'ELEVATED'
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';

                  return (
                    <tr
                      key={p.branchId}
                      onClick={() => onSelectBranch(p.branchId)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-slate-100 dark:bg-slate-800/70'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/35'
                      }`}
                    >
                      <td className="px-2.5 py-2 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {p.branchId}
                      </td>
                      <td className="px-2.5 py-2 text-right text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {p.currentReams.toLocaleString()}
                      </td>
                      <td className="px-2.5 py-2 text-right text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {p.dailyBurnRate.toLocaleString()}/d
                      </td>
                      <td
                        className={`px-2.5 py-2 text-right whitespace-nowrap ${
                          p.effectiveDosDays < p.leadTimeDays
                            ? 'text-red-600 dark:text-red-400'
                            : p.effectiveDosDays < p.leadTimeDays + 4
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {p.effectiveDosDays.toFixed(1)}d
                      </td>
                      <td className="px-2.5 py-2 text-right text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {p.reorderPointReams.toLocaleString()}
                      </td>
                      <td className="px-2.5 py-2 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {p.eoqReams.toLocaleString()}
                      </td>
                      <td
                        className={`px-2.5 py-2 text-right font-semibold whitespace-nowrap ${
                          p.stockoutRiskPct >= 70
                            ? 'text-red-600 dark:text-red-400'
                            : p.stockoutRiskPct >= 35
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {p.stockoutRiskPct}%
                      </td>
                      <td className="px-2.5 py-2 text-right whitespace-nowrap">
                        <span
                          className={`inline-block rounded border px-1.5 py-0.5 text-[9px] font-semibold ${statusBadge}`}
                        >
                          {p.restockUrgency}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VIEW 4: EXPORT (ONE-CLICK CSV & JSON DOWNLOADS + LIVE PAYLOAD PREVIEW) */}
      {viewMode === 'export' && (
        <div className="rounded border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] divide-y divide-slate-200 dark:divide-slate-800/80">
          <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-[#090E1A] flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Export Live Analytics Dataset
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Includes active What-If surge ({demandSurgePct > 0 ? `+${demandSurgePct}%` : `${demandSurgePct}%`}) & 7-day forecast
              </div>
            </div>
            <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
              5 hubs
            </span>
          </div>

          <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="flex items-center justify-center gap-2 rounded border border-amber-500/50 bg-amber-500/10 px-3 py-2.5 text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-colors"
            >
              <FileSpreadsheet className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>Download CSV</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadJson}
              className="flex items-center justify-center gap-2 rounded border border-emerald-500/45 bg-emerald-500/10 px-3 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors"
            >
              <FileCode2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Download JSON</span>
            </button>
          </div>

          <div className="p-3 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400">
              <span>LIVE JSON PREVIEW</span>
              <span>{predictions.length} hubs</span>
            </div>
            <pre className="max-h-[180px] overflow-auto sentry-scroll rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090E1A] p-2.5 font-mono text-[10px] leading-relaxed text-slate-700 dark:text-slate-300">
              {liveJsonPreview}
            </pre>
          </div>
        </div>
      )}

      {/* One-Click Auto-Restock / Dispatch Action (Always Accessible) */}
      <div className="rounded border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
              Autonomous Inventory Action ({selected.branchId})
            </div>
            <div className="text-[11px] text-slate-500">
              Recommended{' '}
              <span className="font-mono text-amber-600 dark:text-amber-400">
                +{selected.recommendedRestockQty.toLocaleString()} reams
              </span>{' '}
              (₹{estRestockCostLakhs}L) · Agent Trace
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
          <div className="border-t border-slate-200 dark:border-slate-800/80 pt-2 space-y-1.5">
            {recentForBranch.map((rec) => (
              <div
                key={rec.id}
                className="flex items-center justify-between gap-2 text-[11px] font-mono"
              >
                <span className="text-emerald-600 dark:text-emerald-400 truncate">
                  {rec.id} · +{rec.recommended_reams.toLocaleString()} reams (from{' '}
                  {rec.source_branch_id})
                </span>
                <button
                  type="button"
                  onClick={onOpenAgentTrace}
                  className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap shrink-0"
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
    </div>
  );
};
