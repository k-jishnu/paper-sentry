import { haversineDistanceMiles } from './mlRiskEngine';
import { AgentAction, AgentTraceStep, Branch, LatLng, Shipment } from './types';

/**
 * Autonomous Agentic AI Dispatcher Engine.
 * Evaluates branch inventory + Haversine proximity, constructs alternate highway
 * corridors, executes simulated tool calls (`reroute_shipment`, `dispatch_backup_truck`),
 * and emits structured [OBSERVE] -> [REASON] -> [TOOL_CALL] -> [RESULT] traces
 * along with a Dunder Mifflin Corporate Incident Memo.
 */

export interface AgentMitigationOutcome {
  updatedShipment: Shipment;
  updatedBranches: Branch[];
  action: AgentAction;
}

/**
 * Builds a realistic diverted alternate route around a congested/broken segment
 * from current truck location to the destination branch.
 */
function buildAlternateCorridor(current: LatLng, destination: LatLng): LatLng[] {
  const midLat = (current.lat + destination.lat) / 2;
  const midLng = (current.lng + destination.lng) / 2;

  // Offset perpendicular to primary corridor to represent an interstate bypass (e.g. I-81 / I-87 detour)
  const dLat = destination.lat - current.lat;
  const dLng = destination.lng - current.lng;
  const detourLat = midLat + (dLng >= 0 ? 0.28 : -0.28);
  const detourLng = midLng + (dLat >= 0 ? -0.26 : 0.26);

  return [
    { lat: current.lat, lng: current.lng },
    {
      lat: current.lat * 0.65 + detourLat * 0.35,
      lng: current.lng * 0.65 + detourLng * 0.35,
    },
    { lat: detourLat, lng: detourLng },
    {
      lat: detourLat * 0.45 + destination.lat * 0.55,
      lng: detourLng * 0.45 + destination.lng * 0.55,
    },
    { lat: destination.lat, lng: destination.lng },
  ];
}

/**
 * Selects the best Dunder Mifflin recovery branch based on inventory availability
 * and Haversine distance to the distressed shipment or its destination.
 */
function selectBestRecoveryBranch(
  shipment: Shipment,
  branches: Branch[]
): { branch: Branch; distanceMiles: number } {
  const candidates = branches
    .filter((b) => b.inventoryReams >= shipment.reamsCount && b.backupTrucksAvailable > 0)
    .map((b) => ({
      branch: b,
      distanceMiles: Math.round(
        haversineDistanceMiles({ lat: shipment.lat, lng: shipment.lng }, { lat: b.lat, lng: b.lng })
      ),
    }))
    .sort((a, b) => a.distanceMiles - b.distanceMiles);

  if (candidates.length > 0) {
    // Prefer a secondary branch if distance is comparable so we demonstrate cross-branch fulfillment
    const nonOrigin = candidates.find((c) => c.branch.id !== shipment.originBranchId);
    if (nonOrigin && nonOrigin.distanceMiles < 220) {
      return nonOrigin;
    }
    return candidates[0];
  }

  return {
    branch: branches[0],
    distanceMiles: Math.round(
      haversineDistanceMiles(
        { lat: shipment.lat, lng: shipment.lng },
        { lat: branches[0].lat, lng: branches[0].lng }
      )
    ),
  };
}

/**
 * Executes the full autonomous mitigation loop for a shipment.
 */
export function runAutonomousAgentMitigation(
  shipment: Shipment,
  branches: Branch[],
  triggerReason: string,
  engineSource: 'LOCAL_AUTONOMOUS' | 'GEMINI_API' = 'LOCAL_AUTONOMOUS'
): AgentMitigationOutcome {
  const destBranch =
    branches.find((b) => b.id === shipment.destinationBranchId) ?? branches[1];
  const { branch: recoveryBranch, distanceMiles: recoveryDist } = selectBestRecoveryBranch(
    shipment,
    branches
  );

  const alternateRoute = buildAlternateCorridor(
    { lat: shipment.lat, lng: shipment.lng },
    { lat: destBranch.lat, lng: destBranch.lng }
  );

  const backupWaypoints: LatLng[] = [
    { lat: recoveryBranch.lat, lng: recoveryBranch.lng },
    {
      lat: (recoveryBranch.lat + destBranch.lat) / 2 + 0.12,
      lng: (recoveryBranch.lng + destBranch.lng) / 2 - 0.12,
    },
    { lat: destBranch.lat, lng: destBranch.lng },
  ];

  const savedEtaMinutes = Math.max(24, Math.round(shipment.riskBreakdown.etaDeltaMinutes * 0.68) || 34);
  const timestamp = new Date().toISOString();

  const reasoning_trace: AgentTraceStep[] = [
    {
      phase: 'OBSERVE',
      content: `${shipment.id} · ${shipment.anomaly} · ${shipment.speed.toFixed(0)} mph · Risk ${shipment.delayRiskScore}% · ${shipment.network_status}`,
    },
    {
      phase: 'REASON',
      content: `Dest: ${destBranch.city} · Nearest stock: ${recoveryBranch.id} (${recoveryDist} mi, ${recoveryBranch.inventoryReams.toLocaleString()} reams)`,
    },
    {
      phase: 'TOOL_CALL',
      content: `reroute_shipment("${shipment.id}", "BYPASS_ALT") · dispatch_backup_truck("${recoveryBranch.id}"→"${destBranch.id}", ${shipment.reamsCount})`,
    },
    {
      phase: 'RESULT',
      content: `Bypass active · Backup unit dispatched from ${recoveryBranch.city} · -${savedEtaMinutes}m ETA saved`,
    },
  ];

  const action: AgentAction = {
    id: `ACT-${Date.now().toString(36).toUpperCase()}`,
    shipmentId: shipment.id,
    trigger_reason: triggerReason,
    reasoning_trace,
    tool_called: 'reroute_shipment + dispatch_backup_truck',
    action_payload: {
      shipmentId: shipment.id,
      recoveryBranchId: recoveryBranch.id,
      destinationBranchId: destBranch.id,
      reamsAllocated: shipment.reamsCount,
      estimatedMinutesSaved: savedEtaMinutes,
      waypointsCount: alternateRoute.length,
    },
    corporate_memo: {
      subject: `MEMO · ${shipment.id} Autonomous Mitigation`,
      to: `David Wallace · ${destBranch.manager}`,
      from: 'PAPER-SENTRY Dispatcher',
      body: `Diverted ${shipment.truckUnit} (${shipment.driver}) to bypass corridor and dispatched ${shipment.reamsCount.toLocaleString()} reams from ${recoveryBranch.city} (-${savedEtaMinutes}m ETA saved).`,
    },
    timestamp,
    engineSource,
  };

  // Update branches (deduct allocated reserve & standby truck)
  const updatedBranches = branches.map((b) => {
    if (b.id === recoveryBranch.id) {
      return {
        ...b,
        inventoryReams: Math.max(0, b.inventoryReams - Math.round(shipment.reamsCount * 0.25)),
        backupTrucksAvailable: Math.max(0, b.backupTrucksAvailable - 1),
        status: 'DISPATCHING' as const,
      };
    }
    return b;
  });

  // Update shipment with active alternate route & backup dispatch line, recovering from breakdown
  const updatedShipment: Shipment = {
    ...shipment,
    status: 'REROUTED',
    anomaly: 'NORMAL',
    breakdownActive: false,
    speed: Math.max(54, shipment.targetSpeed - 4),
    alternateRoute,
    routeProgress: 0.04,
    reroutedByAgent: true,
    delayRiskScore: 24,
    backupDispatchRoute: {
      fromBranchId: recoveryBranch.id,
      fromBranchName: recoveryBranch.name,
      toLatLng: { lat: destBranch.lat, lng: destBranch.lng },
      waypoints: backupWaypoints,
      reamsDispatched: shipment.reamsCount,
    },
    riskBreakdown: {
      ...shipment.riskBreakdown,
      predictedEtaMinutes: Math.max(15, shipment.riskBreakdown.baselineEtaMinutes + 12),
      etaDeltaMinutes: 12,
    },
    lastUpdated: timestamp,
  };

  return {
    updatedShipment,
    updatedBranches,
    action,
  };
}
