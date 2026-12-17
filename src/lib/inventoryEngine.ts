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
 * Computes live Days-of-Supply (DoS), EOQ, 7-day demand curves, and dynamically
 * spikes Stockout Risk % whenever inbound CP1 shipments experience delays,
 * PACKET_LOSS, or BREAKDOWN anomalies.
 */

interface BranchOperationalProfile {
  dailyBurnRate: number;
  safetyStockReams: number;
  reorderPointReams: number;
  unitHoldingCost: number;
  orderSetupCost: number;
  leadTimeDays: number;
}

const BRANCH_PROFILES: Record<string, BranchOperationalProfile> = {
  SCR: {
    dailyBurnRate: 3400,
    safetyStockReams: 12000,
    reorderPointReams: 19000,
    unitHoldingCost: 0.42,
    orderSetupCost: 320,
    leadTimeDays: 2,
  },
  STM: {
    dailyBurnRate: 2850,
    safetyStockReams: 9500,
    reorderPointReams: 15500,
    unitHoldingCost: 0.48,
    orderSetupCost: 290,
    leadTimeDays: 2,
  },
  UTC: {
    dailyBurnRate: 2600,
    safetyStockReams: 8500,
    reorderPointReams: 14000,
    unitHoldingCost: 0.4,
    orderSetupCost: 275,
    leadTimeDays: 2.5,
  },
  NSH: {
    dailyBurnRate: 2950,
    safetyStockReams: 10000,
    reorderPointReams: 16500,
    unitHoldingCost: 0.44,
    orderSetupCost: 300,
    leadTimeDays: 2,
  },
  AKR: {
    dailyBurnRate: 2450,
    safetyStockReams: 9000,
    reorderPointReams: 15000,
    unitHoldingCost: 0.38,
    orderSetupCost: 310,
    leadTimeDays: 3,
  },
};

export function createInitialWarehouseInventory(branches: Branch[]): WarehouseInventoryRecord[] {
  const nowIso = new Date().toISOString();
  return branches.map((b) => {
    const profile = BRANCH_PROFILES[b.id] ?? {
      dailyBurnRate: 2500,
      safetyStockReams: 9000,
      reorderPointReams: 14500,
      unitHoldingCost: 0.42,
      orderSetupCost: 300,
      leadTimeDays: 2,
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

/**
 * Evaluates live Data Science predictions for a single Dunder Mifflin branch,
 * factoring in live inbound CP1 shipment health.
 */
export function evaluateBranchPrediction(
  record: WarehouseInventoryRecord,
  shipments: Shipment[]
): BranchPredictionMetrics {
  const burnRate = Math.max(400, record.daily_burn_rate);
  const currentReams = Math.max(0, record.current_reams);

  // Exact formula: Days-of-Supply (DoS) = current_reams / daily_burn_rate
  const baseDosDays = Math.round((currentReams / burnRate) * 10) / 10;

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
      const cargoDays = s.reamsCount / burnRate;
      const baseSeverity = isBreakdown ? 34 : isPacketLoss ? 24 : 16;
      const cargoWeight = Math.min(18, Math.round(cargoDays * 4.5));
      // Rerouting mitigates ~30% of raw stockout impact once agent engages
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
  const effectiveDosDays = Math.round((effectiveReams / burnRate) * 10) / 10;

  // Baseline DoS Risk (logistic curve around leadTime + safety days)
  const targetMinDos = record.lead_time_days + 5.5; // ~7.5 - 8.5 days safe floor
  let baseStockRisk = 8;
  if (baseDosDays <= 2) {
    baseStockRisk = 82;
  } else if (baseDosDays < targetMinDos) {
    baseStockRisk = Math.round(14 + ((targetMinDos - baseDosDays) / targetMinDos) * 62);
  } else if (baseDosDays < 12) {
    baseStockRisk = Math.round(8 + ((12 - baseDosDays) / 4.5) * 10);
  }

  const stockoutRiskPct = Math.max(4, Math.min(99, baseStockRisk + inboundDelayImpactPct));

  // Classic Wilson EOQ formula: sqrt((2 * D * S) / H)
  const annualDemand = burnRate * 365;
  const rawEoq = Math.sqrt(
    (2 * annualDemand * record.order_setup_cost) / Math.max(0.1, record.unit_holding_cost)
  );
  const eoqReams = Math.max(4000, Math.round(rawEoq / 500) * 500);

  // Restock Recommendation accounts for EOQ + delayed inbound buffer + safety gap
  const safetyGap = Math.max(0, record.reorder_point_reams - currentReams);
  const recommendedRestockQty =
    Math.round((eoqReams + safetyGap * 0.65 + delayedInboundReams * 0.5) / 500) * 500;

  const restockUrgency: 'NOMINAL' | 'ELEVATED' | 'CRITICAL' =
    stockoutRiskPct >= 70 || effectiveDosDays < 4.5
      ? 'CRITICAL'
      : stockoutRiskPct >= 35 || effectiveDosDays < 7.5
        ? 'ELEVATED'
        : 'NOMINAL';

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
    const demand = Math.round(burnRate * weekdayFactors[d - 1]);
    // Under disruption, delayed cargo amplifies drawdown pressure on local stock
    const disruptionDrain = d <= 3 ? Math.round(delayedInboundReams * 0.14) : 0;
    runningProjected = Math.max(0, runningProjected - demand - disruptionDrain);
    runningBaseline = Math.max(
      0,
      runningBaseline - demand + (d === 2 || d === 4 ? healthyInboundPerDay : 0)
    );

    forecast7Day.push({
      day: `D+${d}`,
      projected_stock: runningProjected,
      baseline_stock: runningBaseline,
      projected_demand: demand,
      safety_threshold: record.safety_stock_reams,
    });
  }

  return {
    branchId: record.branch_id,
    branchName: record.branch_name,
    city: record.city,
    state: record.state,
    currentReams,
    dailyBurnRate: burnRate,
    safetyStockReams: record.safety_stock_reams,
    reorderPointReams: record.reorder_point_reams,
    baseDosDays,
    effectiveDosDays,
    stockoutRiskPct,
    inboundDelayImpactPct,
    impactedShipments,
    eoqReams,
    recommendedRestockQty,
    restockUrgency,
    forecast7Day,
  };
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
  const donorTransferQty = Math.min(Math.round(restockQty * 0.45), Math.max(0, donor.current_reams - donor.safety_stock_reams));
  const millOrderQty = Math.max(0, restockQty - donorTransferQty);
  const nowIso = new Date().toISOString();

  const impactedLabel =
    targetMetrics.impactedShipments.length > 0
      ? targetMetrics.impactedShipments.map((s) => `${s.id} (${s.anomaly})`).join(', ')
      : `Burn ${targetMetrics.dailyBurnRate.toLocaleString()}/d`;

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
      content: `EOQ=${targetMetrics.eoqReams.toLocaleString()} reams · Donor ${donor.branch_id} holds ${donor.current_reams.toLocaleString()} reams (surplus ${(donor.current_reams - donor.safety_stock_reams).toLocaleString()})`,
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
      stockoutRiskBefore: targetMetrics.stockoutRiskPct,
    },
    corporate_memo: {
      subject: `RESTOCK · ${targetMetrics.branchId} Predictive Replenishment`,
      to: `David Wallace · ${targetBranchObj?.manager ?? targetMetrics.city}`,
      from: 'PAPER-SENTRY Predictor',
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
