import { haversineDistanceKm } from './mlRiskEngine';
import { AgentAction, AgentTraceStep, Branch, LatLng, Shipment } from './types';

/**
 * Autonomous Agentic AI Dispatcher Engine (India Supply Chain Network).
 * Evaluates hub inventory + Haversine proximity (km), constructs alternate national
 * highway corridors (including nearest-hub diversion on BREAKDOWN), executes simulated
 * tool calls (`reroute_shipment`, `dispatch_backup_truck`), and emits structured traces.
 */

export interface AgentMitigationOutcome {
  updatedShipment: Shipment;
  updatedBranches: Branch[];
  action: AgentAction;
}

/**
 * Builds a clean fallback alternate corridor between current truck location and target hub
 * (automatically upgraded to OSRM highway geometry by App.tsx when network is reachable).
 */
function buildAlternateCorridor(
  current: LatLng,
  destination: LatLng,
  isBreakdownDirect: boolean
): LatLng[] {
  const midLat = (current.lat + destination.lat) / 2;
  const midLng = (current.lng + destination.lng) / 2;

  if (isBreakdownDirect) {
    return [
      { lat: current.lat, lng: current.lng },
      {
        lat: current.lat * 0.65 + destination.lat * 0.35,
        lng: current.lng * 0.65 + destination.lng * 0.35,
      },
      { lat: midLat, lng: midLng },
      {
        lat: current.lat * 0.3 + destination.lat * 0.7,
        lng: current.lng * 0.3 + destination.lng * 0.7,
      },
      { lat: destination.lat, lng: destination.lng },
    ];
  }

  const dLat = destination.lat - current.lat;
  const dLng = destination.lng - current.lng;
  const detourLat = midLat + (dLng >= 0 ? 0.55 : -0.55);
  const detourLng = midLng + (dLat >= 0 ? -0.52 : 0.52);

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
 * Ranks all Indian regional hubs by exact Haversine distance (km) from the truck's live GPS fix.
 */
function rankAllHubsByDistance(
  current: LatLng,
  branches: Branch[]
): Array<{ branch: Branch; distanceKm: number }> {
  return branches
    .map((b) => ({
      branch: b,
      distanceKm: Math.round(haversineDistanceKm(current, { lat: b.lat, lng: b.lng })),
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

/**
 * Selects the best Indian recovery hub based on inventory availability
 * and Haversine distance (km) to the distressed shipment.
 */
function selectBestRecoveryBranch(
  shipment: Shipment,
  branches: Branch[]
): { branch: Branch; distanceKm: number } {
  const candidates = branches
    .filter((b) => b.inventoryReams >= shipment.reamsCount && b.backupTrucksAvailable > 0)
    .map((b) => ({
      branch: b,
      distanceKm: Math.round(
        haversineDistanceKm({ lat: shipment.lat, lng: shipment.lng }, { lat: b.lat, lng: b.lng })
      ),
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm);

  if (candidates.length > 0) {
    return candidates[0];
  }

  const rankedAll = rankAllHubsByDistance({ lat: shipment.lat, lng: shipment.lng }, branches);
  return rankedAll[0];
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
  const isBreakdown =
    shipment.breakdownActive ||
    shipment.anomaly === 'BREAKDOWN' ||
    /breakdown/i.test(triggerReason);

  const rankedHubs = rankAllHubsByDistance(
    { lat: shipment.lat, lng: shipment.lng },
    branches
  );

  // On BREAKDOWN, calculate Haversine distance to all 5 Indian hubs and divert to the nearest hub
  const originalDestBranch =
    branches.find((b) => b.id === shipment.destinationBranchId) ?? branches[1] ?? branches[0];

  const nearestHubEntry = rankedHubs[0] ?? { branch: originalDestBranch, distanceKm: 0 };
  const targetDestBranch = isBreakdown ? nearestHubEntry.branch : originalDestBranch;
  const targetDestDistanceKm = isBreakdown
    ? nearestHubEntry.distanceKm
    : Math.round(
        haversineDistanceKm(
          { lat: shipment.lat, lng: shipment.lng },
          { lat: targetDestBranch.lat, lng: targetDestBranch.lng }
        )
      );

  const { branch: recoveryBranch, distanceKm: recoveryDistKm } = selectBestRecoveryBranch(
    shipment,
    branches
  );

  const alternateRoute = buildAlternateCorridor(
    { lat: shipment.lat, lng: shipment.lng },
    { lat: targetDestBranch.lat, lng: targetDestBranch.lng },
    isBreakdown
  );

  const backupTarget: LatLng =
    recoveryBranch.id === targetDestBranch.id
      ? { lat: shipment.lat, lng: shipment.lng }
      : { lat: targetDestBranch.lat, lng: targetDestBranch.lng };

  const backupWaypoints: LatLng[] = [
    { lat: recoveryBranch.lat, lng: recoveryBranch.lng },
    {
      lat: (recoveryBranch.lat + backupTarget.lat) / 2 + 0.25,
      lng: (recoveryBranch.lng + backupTarget.lng) / 2 - 0.25,
    },
    backupTarget,
  ];

  const savedEtaMinutes = Math.max(
    35,
    Math.round(shipment.riskBreakdown.etaDeltaMinutes * 0.68) || 45
  );
  const timestamp = new Date().toISOString();

  const nearestHubSummary = rankedHubs
    .slice(0, 3)
    .map((h) => `${h.branch.id} (${h.distanceKm} km)`)
    .join(', ');

  const reasoning_trace: AgentTraceStep[] = [
    {
      phase: 'OBSERVE',
      content: `${shipment.id} · ${shipment.anomaly} · ${shipment.speed.toFixed(0)} km/h · Risk ${shipment.delayRiskScore}% · GPS (${shipment.lat.toFixed(2)}, ${shipment.lng.toFixed(2)})`,
    },
    {
      phase: 'REASON',
      content: isBreakdown
        ? `Breakdown Haversine scan: ${nearestHubSummary} -> Nearest hub ${targetDestBranch.id} (${targetDestDistanceKm} km)`
        : `Dest: ${targetDestBranch.city} (${targetDestDistanceKm} km) · Nearest stock: ${recoveryBranch.id} (${recoveryDistKm} km, ${recoveryBranch.inventoryReams.toLocaleString()} reams)`,
    },
    {
      phase: 'TOOL_CALL',
      content: isBreakdown
        ? `reroute_shipment("${shipment.id}", "${targetDestBranch.id}_NEAREST_HUB") · dispatch_backup_truck("${recoveryBranch.id}"→"${targetDestBranch.id}", ${shipment.reamsCount})`
        : `reroute_shipment("${shipment.id}", "NH_BYPASS_ALT") · dispatch_backup_truck("${recoveryBranch.id}"→"${targetDestBranch.id}", ${shipment.reamsCount})`,
    },
    {
      phase: 'RESULT',
      content: isBreakdown
        ? `Diverted to nearest hub ${targetDestBranch.city} (${targetDestBranch.id}) · Backup unit from ${recoveryBranch.city} · -${savedEtaMinutes}m ETA saved`
        : `NH bypass active · Backup unit dispatched from ${recoveryBranch.city} · -${savedEtaMinutes}m ETA saved`,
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
      destinationBranchId: targetDestBranch.id,
      nearestHubDistanceKm: targetDestDistanceKm,
      reamsAllocated: shipment.reamsCount,
      estimatedMinutesSaved: savedEtaMinutes,
      waypointsCount: alternateRoute.length,
    },
    corporate_memo: {
      subject: `MEMO · ${shipment.id} ${isBreakdown ? `Nearest-Hub Diversion (${targetDestBranch.id})` : 'Autonomous Mitigation'}`,
      to: `Priya Deshmukh · ${targetDestBranch.manager}`,
      from: 'PAPER-SENTRY India Dispatcher',
      body: isBreakdown
        ? `Diverted ${shipment.truckUnit} (${shipment.driver}) to nearest Indian hub ${targetDestBranch.city} (${targetDestBranch.id}, ${targetDestDistanceKm} km via Haversine) and dispatched ${shipment.reamsCount.toLocaleString()} backup reams from ${recoveryBranch.city}.`
        : `Diverted ${shipment.truckUnit} (${shipment.driver}) onto alternate NH bypass and dispatched ${shipment.reamsCount.toLocaleString()} reams from ${recoveryBranch.city} (-${savedEtaMinutes}m ETA saved).`,
    },
    timestamp,
    engineSource,
  };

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

  const updatedDestinationName = `${targetDestBranch.city}, ${targetDestBranch.state}`;

  const updatedShipment: Shipment = {
    ...shipment,
    destinationBranchId: targetDestBranch.id,
    destinationName: updatedDestinationName,
    status: 'REROUTED',
    anomaly: 'NORMAL',
    breakdownActive: false,
    speed: Math.max(58, shipment.targetSpeed - 3),
    alternateRoute,
    routeProgress: 0.04,
    reroutedByAgent: true,
    delayRiskScore: 24,
    backupDispatchRoute: {
      fromBranchId: recoveryBranch.id,
      fromBranchName: recoveryBranch.name,
      toLatLng: backupTarget,
      waypoints: backupWaypoints,
      reamsDispatched: shipment.reamsCount,
    },
    riskBreakdown: {
      ...shipment.riskBreakdown,
      predictedEtaMinutes: Math.max(25, shipment.riskBreakdown.baselineEtaMinutes + 18),
      etaDeltaMinutes: 18,
    },
    lastUpdated: timestamp,
  };

  return {
    updatedShipment,
    updatedBranches,
    action,
  };
}
