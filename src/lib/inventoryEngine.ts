import {
  AgentAction,
  AgentTraceStep,
  Branch,
  BranchPredictionMetrics,
  DemandForecastPoint,
  ImpactedInboundShipment,
  RestockRecommendation,
  Shipment,
  WarehouseInventoryRecord,
} from './types';

/**
 * Checkpoint 2: Data Science Inventory Predictor & Autonomous Restock Engine.
 * Computes live Days-of-Supply (DoS), statistical Mean/StdDev(σ)/Z-Score,
 * Safety Stock = Z * σ * sqrt(Lead Time), Reorder Point (ROP), EOQ,
 * backtested MAPE/RMSE model accuracy, and CSV analytics export.
 */

interface BranchOperationalProfile {
  dailyBurnRate: number;
  safetyStockReams: number;
  reorderPointReams: number;
  unitHoldingCost: number;
  orderSetupCost: number;
  leadTimeDays: number;
  /** 14-day historical demand observations for statistical stdDev & backtest metrics */
  historicalBurnSamples: number[];
}

const BRANCH_PROFILES: Record<string, BranchOperationalProfile> = {
  BLR: {
    dailyBurnRate: 3400,
    safetyStockReams: 12000,
    reorderPointReams: 19000,
    unitHoldingCost: 4.2,
    orderSetupCost: 1450,
    leadTimeDays: 2,
    historicalBurnSamples: [
      3210, 3540, 3380, 3190, 3620, 3450, 3290, 3510, 3410, 3340, 3680, 3260, 3420, 3390,
    ],
  },
  MUM: {
    dailyBurnRate: 2850,
    safetyStockReams: 9500,
    reorderPointReams: 15500,
    unitHoldingCost: 4.8,
    orderSetupCost: 1320,
    leadTimeDays: 2,
    historicalBurnSamples: [
      2710, 2980, 2820, 2690, 3050, 2890, 2760, 2940, 2830, 2790, 3010, 2740, 2880, 2810,
    ],
  },
  DEL: {
    dailyBurnRate: 2600,
    safetyStockReams: 8500,
    reorderPointReams: 14000,
    unitHoldingCost: 4.0,
    orderSetupCost: 1280,
    leadTimeDays: 3,
    historicalBurnSamples: [
      2440, 2730, 2590, 2480, 2780, 2640, 2510, 2690, 2580, 2530, 2740, 2490, 2620, 2580,
    ],
  },
  HYD: {
    dailyBurnRate: 2950,
    safetyStockReams: 10000,
    reorderPointReams: 16500,
    unitHoldingCost: 4.4,
    orderSetupCost: 1390,
    leadTimeDays: 2,
    historicalBurnSamples: [
      2810, 3090, 2940, 2790, 3160, 2980, 2860, 3040, 2920, 2880, 3110, 2840, 2970, 2910,
    ],
  },
  CCU: {
    dailyBurnRate: 2450,
    safetyStockReams: 9000,
    reorderPointReams: 15000,
    unitHoldingCost: 3.8,
    orderSetupCost: 1410,
    leadTimeDays: 3,
    historicalBurnSamples: [
      2310, 2580, 2440, 2320, 2630, 2490, 2370, 2530, 2430, 2390, 2590, 2350, 2470, 2430,
    ],
  },
};

export interface WhatIfScenarioParams {
  /** Percentage demand surge/drop in [-30, 100] */
  demandSurgePct?: number;
  /** Supplier lead time override in [1, 14] days */
  leadTimeDays?: number;
}

export function createInitialWarehouseInventory(branches: Branch[]): WarehouseInventoryRecord[] {
  const nowIso = new Date().toISOString();
  return branches.map((b) => {
    const profile = BRANCH_PROFILES[b.id] ?? {
      dailyBurnRate: 2500,
      safetyStockReams: 9000,
      reorderPointReams: 14500,
      unitHoldingCost: 4.2,
      orderSetupCost: 1350,
      leadTimeDays: 2,
      historicalBurnSamples: [2400, 2600, 2480, 2520, 2550, 2450, 2500],
    };

    return {
      branch_id: b.id,
      branch_name: b.name,
      city: b.city,
      state: b.state,
      current_reams: b.inventoryReams,
      daily_burn_rate: profile.dailyBurnRate,
      reorder_point_reams: profile.reorderPointReams,
      safety_stock_reams: profile.safetyStockReams,
      unit_holding_cost: profile.unitHoldingCost,
      order_setup_cost: profile.orderSetupCost,
      lead_time_days: profile.leadTimeDays,
      last_synced_at: nowIso,
    };
  });
}

function computeSampleStats(samples: number[]): { mean: number; stdDev: number } {
  if (samples.length === 0) return { mean: 2500, stdDev: 180 };
  const mean = samples.reduce((acc, v) => acc + v, 0) / samples.length;
  const variance =
    samples.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / Math.max(1, samples.length - 1);
  return {
    mean: Math.round(mean),
    stdDev: Math.max(85, Math.round(Math.sqrt(variance))),
  };
}

/**
 * Evaluates live Data Science predictions for a single Dunder Mifflin branch,
 * factoring in What-If Scenario Sliders and live inbound CP1 shipment health.
 */
export function evaluateBranchPrediction(
  record: WarehouseInventoryRecord,
  shipments: Shipment[],
  whatIf: WhatIfScenarioParams = {}
): BranchPredictionMetrics {
  const demandSurgePct = Math.max(-30, Math.min(100, whatIf.demandSurgePct ?? 0));
  const leadTimeDays = Math.max(
    1,
    Math.min(14, Math.round((whatIf.leadTimeDays ?? record.lead_time_days) * 10) / 10)
  );

  const baseBurnRate = Math.max(400, record.daily_burn_rate);
  const effectiveBurnRate = Math.max(
    250,
    Math.round(baseBurnRate * (1 + demandSurgePct / 100))
  );
  const currentReams = Math.max(0, record.current_reams);

  // Statistical Analysis on historical daily demand
  const profile = BRANCH_PROFILES[record.branch_id];
  const samples = profile?.historicalBurnSamples ?? [
    baseBurnRate * 0.94,
    baseBurnRate * 1.05,
    baseBurnRate * 0.98,
    baseBurnRate * 1.03,
    baseBurnRate * 0.96,
    baseBurnRate * 1.04,
    baseBurnRate,
  ];
  const { mean: historicalMean, stdDev: baseSigma } = computeSampleStats(samples);
  const stdDevSigma = Math.max(
    90,
    Math.round(baseSigma * (1 + Math.max(0, demandSurgePct) * 0.004))
  );

  const burnZScore =
    Math.round(((effectiveBurnRate - historicalMean) / Math.max(1, baseSigma)) * 100) / 100;
  const zScoreAnomalyFlag: 'NOMINAL' | 'SURGE_ANOMALY' | 'DROP_ANOMALY' =
    burnZScore >= 1.8
      ? 'SURGE_ANOMALY'
      : burnZScore <= -1.8
        ? 'DROP_ANOMALY'
        : 'NOMINAL';

  // Safety Stock Formula: Z_0.95 (1.65) * sigma * sqrt(Lead Time)
  const serviceLevelZ = 1.65;
  const safetyStockReams = Math.max(
    2000,
    Math.round((serviceLevelZ * stdDevSigma * Math.sqrt(leadTimeDays)) / 100) * 100
  );

  // Dynamic Reorder Point (ROP) = (Effective Daily Burn * Lead Time) + Safety Stock
  const reorderPointReams = Math.round(
    (effectiveBurnRate * leadTimeDays + safetyStockReams) / 100
  ) * 100;

  // Days-of-Supply (DoS) = current_reams / effective_daily_burn_rate
  const baseDosDays = Math.round((currentReams / effectiveBurnRate) * 10) / 10;

  // Evaluate CP1 inbound shipments targeting this branch
  const inboundShipments = shipments.filter((s) => s.destinationBranchId === record.branch_id);
  const impactedShipments: ImpactedInboundShipment[] = [];
  let inboundDelayImpactPct = 0;
  let delayedInboundReams = 0;

  for (const s of inboundShipments) {
    const isBreakdown = s.breakdownActive || s.anomaly === 'BREAKDOWN' || s.status === 'DELAYED';
    const isPacketLoss =
      s.network_status === 'PACKET_LOSS' || s.anomaly === 'PACKET_LOSS' || s.status === 'DEAD_ZONE';
    const isHighRisk = s.delayRiskScore >= 50 || s.anomaly === 'ROUTE_DEVIATION';

    if (isBreakdown || isPacketLoss || isHighRisk) {
      const cargoDays = s.reamsCount / effectiveBurnRate;
      const baseSeverity = isBreakdown ? 34 : isPacketLoss ? 24 : 16;
      const cargoWeight = Math.min(18, Math.round(cargoDays * 4.5));
      const mitigationFactor = s.reroutedByAgent ? 0.65 : 1.0;
      const riskSpikePct = Math.round((baseSeverity + cargoWeight) * mitigationFactor);

      inboundDelayImpactPct += riskSpikePct;
      delayedInboundReams += Math.round(s.reamsCount * (isBreakdown ? 1 : 0.6));

      impactedShipments.push({
        id: s.id,
        truckUnit: s.truckUnit,
        cargo: s.cargo,
        reamsCount: s.reamsCount,
        anomaly: s.anomaly,
        status: s.status,
        delayRiskScore: s.delayRiskScore,
        riskSpikePct,
      });
    }
  }

  inboundDelayImpactPct = Math.min(62, inboundDelayImpactPct);

  // Effective DoS drops when expected inbound replenishment is stalled
  const effectiveReams = Math.max(0, currentReams - delayedInboundReams * 0.35);
  const effectiveDosDays = Math.round((effectiveReams / effectiveBurnRate) * 10) / 10;

  // Stockout Risk % incorporates DoS relative to Lead Time + Safety margin + CP1 disruption spike
  const safeFloorDays = leadTimeDays + 3.5;
  let baseStockRisk = 8;
  if (effectiveDosDays <= leadTimeDays * 0.6) {
    baseStockRisk = 86;
  } else if (effectiveDosDays < safeFloorDays) {
    baseStockRisk = Math.round(14 + ((safeFloorDays - effectiveDosDays) / safeFloorDays) * 68);
  } else if (effectiveDosDays < safeFloorDays + 4) {
    baseStockRisk = Math.round(8 + ((safeFloorDays + 4 - effectiveDosDays) / 4) * 10);
  }

  const stockoutRiskPct = Math.max(4, Math.min(99, baseStockRisk + inboundDelayImpactPct));

  // Classic Wilson EOQ formula: sqrt((2 * D * S) / H) using What-If adjusted annual demand
  const annualDemand = effectiveBurnRate * 365;
  const rawEoq = Math.sqrt(
    (2 * annualDemand * record.order_setup_cost) / Math.max(0.1, record.unit_holding_cost)
  );
  const eoqReams = Math.max(4000, Math.round(rawEoq / 500) * 500);

  // Restock Recommendation accounts for EOQ + ROP shortfall + delayed inbound buffer
  const ropShortfall = Math.max(0, reorderPointReams - currentReams);
  const recommendedRestockQty =
    Math.round((eoqReams + ropShortfall * 0.65 + delayedInboundReams * 0.5) / 500) * 500;

  const restockUrgency: 'NOMINAL' | 'ELEVATED' | 'CRITICAL' =
    stockoutRiskPct >= 70 || effectiveDosDays < leadTimeDays
      ? 'CRITICAL'
      : stockoutRiskPct >= 35 || currentReams <= reorderPointReams
        ? 'ELEVATED'
        : 'NOMINAL';

  // Rolling Holt-Winters / Moving Average Backtest Accuracy (MAPE % & RMSE)
  let absPctErrSum = 0;
  let sqErrSum = 0;
  let backtestCount = 0;
  for (let i = 3; i < samples.length; i++) {
    const predicted = (samples[i - 1] + samples[i - 2] + samples[i - 3]) / 3;
    const actual = samples[i];
    const err = actual - predicted;
    absPctErrSum += Math.abs(err) / Math.max(1, actual);
    sqErrSum += err * err;
    backtestCount++;
  }
  const baseMape = backtestCount > 0 ? (absPctErrSum / backtestCount) * 100 : 4.2;
  const baseRmse = backtestCount > 0 ? Math.sqrt(sqErrSum / backtestCount) : 165;
  const surgeVarianceFactor = 1 + Math.abs(demandSurgePct) * 0.005;
  const mapePct = Math.round(baseMape * surgeVarianceFactor * 10) / 10;
  const rmseReams = Math.round(baseRmse * surgeVarianceFactor);

  // 7-Day Demand & Stock Trajectory Forecast
  const forecast7Day: DemandForecastPoint[] = [];
  const weekdayFactors = [1.0, 1.06, 1.08, 1.03, 0.96, 0.72, 0.85];
  const healthyInboundPerDay =
    inboundShipments.length > 0 && impactedShipments.length === 0
      ? Math.round(inboundShipments.reduce((acc, s) => acc + s.reamsCount, 0) / 3)
      : 0;

  let runningProjected = currentReams;
  let runningBaseline = currentReams;

  for (let d = 1; d <= 7; d++) {
    const demand = Math.round(effectiveBurnRate * weekdayFactors[d - 1]);
    const disruptionDrain = d <= 3 ? Math.round(delayedInboundReams * 0.14) : 0;
    runningProjected = Math.max(0, runningProjected - demand - disruptionDrain);
    runningBaseline = Math.max(
      0,
      runningBaseline - Math.round(baseBurnRate * weekdayFactors[d - 1]) + (d === 2 || d === 4 ? healthyInboundPerDay : 0)
    );

    forecast7Day.push({
      day: `D+${d}`,
      projected_stock: runningProjected,
      baseline_stock: runningBaseline,
      projected_demand: demand,
      safety_threshold: safetyStockReams,
    });
  }

  return {
    branchId: record.branch_id,
    branchName: record.branch_name,
    city: record.city,
    state: record.state,
    currentReams,
    baseDailyBurnRate: baseBurnRate,
    dailyBurnRate: effectiveBurnRate,
    demandSurgePct,
    leadTimeDays,
    meanDailyBurn: historicalMean,
    stdDevSigma,
    burnZScore,
    zScoreAnomalyFlag,
    safetyStockReams,
    reorderPointReams,
    baseDosDays,
    effectiveDosDays,
    stockoutRiskPct,
    inboundDelayImpactPct,
    impactedShipments,
    eoqReams,
    recommendedRestockQty,
    restockUrgency,
    mapePct,
    rmseReams,
    forecast7Day,
  };
}

/**
 * Generates an RFC-4180 compliant CSV exporting the 5-branch Data Science & Forecast dataset.
 */
export function buildInventoryAnalyticsCsv(predictions: BranchPredictionMetrics[]): string {
  const headers = [
    'branch_code',
    'branch_name',
    'city',
    'state',
    'current_reams',
    'daily_burn_rate',
    'demand_surge_pct',
    'lead_time_days',
    'mean_daily_burn',
    'std_dev_sigma',
    'burn_z_score',
    'z_anomaly_flag',
    'safety_stock_reams',
    'reorder_point_reams',
    'base_dos_days',
    'effective_dos_days',
    'eoq_reams',
    'recommended_restock_reams',
    'stockout_risk_pct',
    'inbound_delay_impact_pct',
    'mape_pct',
    'rmse_reams',
    'forecast_d1_stock',
    'forecast_d2_stock',
    'forecast_d3_stock',
    'forecast_d4_stock',
    'forecast_d5_stock',
    'forecast_d6_stock',
    'forecast_d7_stock',
  ];

  const escapeCsv = (val: string | number) => {
    const str = String(val);
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };

  const rows = predictions.map((p) => [
    p.branchId,
    p.branchName,
    p.city,
    p.state,
    p.currentReams,
    p.dailyBurnRate,
    p.demandSurgePct,
    p.leadTimeDays,
    p.meanDailyBurn,
    p.stdDevSigma,
    p.burnZScore,
    p.zScoreAnomalyFlag,
    p.safetyStockReams,
    p.reorderPointReams,
    p.baseDosDays,
    p.effectiveDosDays,
    p.eoqReams,
    p.recommendedRestockQty,
    p.stockoutRiskPct,
    p.inboundDelayImpactPct,
    p.mapePct,
    p.rmseReams,
    ...p.forecast7Day.map((f) => f.projected_stock),
  ]);

  return [
    headers.map(escapeCsv).join(','),
    ...rows.map((r) => r.map(escapeCsv).join(',')),
  ].join('\n');
}

/**
 * Generates structured JSON exporting live 5-branch analytics, statistical metrics,
 * What-If scenario parameters, and 7-day forecasts.
 */
export function buildInventoryAnalyticsJson(predictions: BranchPredictionMetrics[]): string {
  const payload = {
    exported_at: new Date().toISOString(),
    system: 'PAPER-SENTRY Inventory Predictor',
    scenario: {
      demand_surge_pct: predictions[0]?.demandSurgePct ?? 0,
      lead_time_days_active: predictions.map((p) => ({
        branch: p.branchId,
        lead_time_days: p.leadTimeDays,
      })),
    },
    branches: predictions.map((p) => ({
      branch_code: p.branchId,
      branch_name: p.branchName,
      location: `${p.city}, ${p.state}`,
      status: p.restockUrgency,
      live_stock_reams: p.currentReams,
      daily_burn_rate: p.dailyBurnRate,
      days_of_supply: p.effectiveDosDays,
      reorder_point_reams: p.reorderPointReams,
      safety_stock_reams: p.safetyStockReams,
      eoq_reams: p.eoqReams,
      recommended_restock_reams: p.recommendedRestockQty,
      stockout_risk_pct: p.stockoutRiskPct,
      inbound_delay_impact_pct: p.inboundDelayImpactPct,
      statistics: {
        mean_daily_burn: p.meanDailyBurn,
        std_dev_sigma: p.stdDevSigma,
        z_score: p.burnZScore,
        z_anomaly_flag: p.zScoreAnomalyFlag,
        mape_pct: p.mapePct,
        rmse_reams: p.rmseReams,
      },
      impacted_inbound_shipments: p.impactedShipments,
      forecast_7_day: p.forecast7Day,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export interface AutoRestockOutcome {
  recommendation: RestockRecommendation;
  updatedInventory: WarehouseInventoryRecord[];
  updatedBranches: Branch[];
  agentAction: AgentAction;
}

/**
 * Executes a one-click Autonomous Inventory Restock & Dispatch:
 * - Selects the highest-surplus donor branch
 * - Transfers / schedules EOQ-aligned replenishment
 * - Emits a RestockRecommendation log & [OBSERVE]->[REASON]->[TOOL_CALL]->[RESULT] AgentAction
 */
export function runAutoRestockDispatch(
  targetMetrics: BranchPredictionMetrics,
  inventory: WarehouseInventoryRecord[],
  branches: Branch[]
): AutoRestockOutcome {
  const donorCandidates = inventory
    .filter((rec) => rec.branch_id !== targetMetrics.branchId)
    .map((rec) => ({
      rec,
      dos: rec.current_reams / Math.max(400, rec.daily_burn_rate),
    }))
    .sort((a, b) => b.dos - a.dos);

  const donor = donorCandidates[0]?.rec ?? inventory[0];
  const restockQty = targetMetrics.recommendedRestockQty;
  const donorTransferQty = Math.min(
    Math.round(restockQty * 0.45),
    Math.max(0, donor.current_reams - donor.safety_stock_reams)
  );
  const millOrderQty = Math.max(0, restockQty - donorTransferQty);
  const nowIso = new Date().toISOString();

  const impactedLabel =
    targetMetrics.impactedShipments.length > 0
      ? targetMetrics.impactedShipments.map((s) => `${s.id} (${s.anomaly})`).join(', ')
      : `Burn ${targetMetrics.dailyBurnRate.toLocaleString()}/d (Z=${targetMetrics.burnZScore.toFixed(2)})`;

  const triggerReason =
    targetMetrics.impactedShipments.length > 0
      ? `Inbound Disruption (${impactedLabel}) · Stockout Risk ${targetMetrics.stockoutRiskPct}%`
      : `Predictive Reorder (${targetMetrics.effectiveDosDays}d DoS · Risk ${targetMetrics.stockoutRiskPct}%)`;

  const recommendation: RestockRecommendation = {
    id: `RST-${Date.now().toString(36).toUpperCase()}`,
    branch_id: targetMetrics.branchId,
    branch_name: targetMetrics.branchName,
    current_reams: targetMetrics.currentReams,
    days_of_supply: targetMetrics.effectiveDosDays,
    stockout_risk_pct: targetMetrics.stockoutRiskPct,
    recommended_reams: restockQty,
    eoq_reams: targetMetrics.eoqReams,
    source_branch_id: donor.branch_id,
    trigger_reason: triggerReason,
    status: 'DISPATCHED',
    created_at: nowIso,
  };

  const trace: AgentTraceStep[] = [
    {
      phase: 'OBSERVE',
      content: `${targetMetrics.branchId} stock ${targetMetrics.currentReams.toLocaleString()} reams · DoS ${targetMetrics.effectiveDosDays}d · Risk ${targetMetrics.stockoutRiskPct}% · ${impactedLabel}`,
    },
    {
      phase: 'REASON',
      content: `EOQ=${targetMetrics.eoqReams.toLocaleString()} · ROP=${targetMetrics.reorderPointReams.toLocaleString()} · Donor ${donor.branch_id} holds ${donor.current_reams.toLocaleString()} reams`,
    },
    {
      phase: 'TOOL_CALL',
      content: `dispatch_restock(to="${targetMetrics.branchId}", from="${donor.branch_id}", transfer=${donorTransferQty}, mill_eoq=${millOrderQty})`,
    },
    {
      phase: 'RESULT',
      content: `+${restockQty.toLocaleString()} reams allocated to ${targetMetrics.city} · DoS restored to ${Math.round(((targetMetrics.currentReams + restockQty) / targetMetrics.dailyBurnRate) * 10) / 10}d`,
    },
  ];

  const targetBranchObj = branches.find((b) => b.id === targetMetrics.branchId);
  const agentAction: AgentAction = {
    id: `ACT-${Date.now().toString(36).toUpperCase()}`,
    shipmentId: `${targetMetrics.branchId}-INV`,
    trigger_reason: triggerReason,
    reasoning_trace: trace,
    tool_called: 'dispatch_restock + log_restock_recommendation',
    action_payload: {
      branchId: targetMetrics.branchId,
      donorBranchId: donor.branch_id,
      recommendedReams: restockQty,
      eoqReams: targetMetrics.eoqReams,
      reorderPointReams: targetMetrics.reorderPointReams,
      stockoutRiskBefore: targetMetrics.stockoutRiskPct,
    },
    corporate_memo: {
      subject: `RESTOCK · ${targetMetrics.branchId} Predictive Replenishment`,
      to: `Priya Deshmukh · ${targetBranchObj?.manager ?? targetMetrics.city}`,
      from: 'PAPER-SENTRY India Predictor',
      body: `Dispatched ${restockQty.toLocaleString()} replacement reams to ${targetMetrics.city} (${donorTransferQty.toLocaleString()} from ${donor.branch_id}, ${millOrderQty.toLocaleString()} mill EOQ) to prevent projected stockout.`,
    },
    timestamp: nowIso,
    engineSource: 'LOCAL_AUTONOMOUS',
  };

  const updatedInventory = inventory.map((rec) => {
    if (rec.branch_id === targetMetrics.branchId) {
      return {
        ...rec,
        current_reams: rec.current_reams + restockQty,
        last_synced_at: nowIso,
      };
    }
    if (rec.branch_id === donor.branch_id && donorTransferQty > 0) {
      return {
        ...rec,
        current_reams: Math.max(rec.safety_stock_reams, rec.current_reams - donorTransferQty),
        last_synced_at: nowIso,
      };
    }
    return rec;
  });

  const updatedBranches = branches.map((b) => {
    const matchingInv = updatedInventory.find((r) => r.branch_id === b.id);
    if (!matchingInv) return b;
    return {
      ...b,
      inventoryReams: matchingInv.current_reams,
      status: b.id === donor.branch_id ? ('DISPATCHING' as const) : b.status,
    };
  });

  return {
    recommendation,
    updatedInventory,
    updatedBranches,
    agentAction,
  };
}
