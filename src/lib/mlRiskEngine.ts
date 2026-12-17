import { AnomalyType, LatLng, NetworkStatus, RiskBreakdown, TelemetryHistoryPoint } from './types';

/**
 * Real-time Data Science & ML Risk Scoring Engine.
 * Calculates Haversine corridor deviation, rolling speed Z-score anomaly,
 * composite Delay Risk Score (0-100%), and dynamic ETA prediction.
 */

const EARTH_RADIUS_MILES = 3958.8;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle Haversine distance in statute miles between two GPS points.
 */
export function haversineDistanceMiles(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);

  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Minimum Haversine distance (miles) from current truck coordinates to any segment
 * of the planned highway corridor.
 */
export function distanceToPlannedCorridorMiles(pos: LatLng, route: LatLng[]): number {
  if (route.length === 0) return 0;
  if (route.length === 1) return haversineDistanceMiles(pos, route[0]);

  let minMiles = Infinity;
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i];
    const b = route[i + 1];
    const dx = b.lng - a.lng;
    const dy = b.lat - a.lat;
    const lenSq = dx * dx + dy * dy;
    let projT = 0;
    if (lenSq > 0) {
      projT = Math.max(0, Math.min(1, ((pos.lng - a.lng) * dx + (pos.lat - a.lat) * dy) / lenSq));
    }
    const closest: LatLng = {
      lat: a.lat + dy * projT,
      lng: a.lng + dx * projT,
    };
    const dist = haversineDistanceMiles(pos, closest);
    if (dist < minMiles) minMiles = dist;
  }

  return Math.round(minMiles * 100) / 100;
}

/**
 * Computes rolling Speed Z-Score relative to truck's normal cruising distribution.
 */
export function calculateSpeedZScore(
  currentSpeed: number,
  history: TelemetryHistoryPoint[],
  nominalSpeed: number
): number {
  const sample = history.length >= 4 ? history.slice(-10).map((h) => h.speed) : [nominalSpeed];
  const mean =
    sample.reduce((acc, val) => acc + val, 0) / sample.length || nominalSpeed;
  const variance =
    sample.reduce((acc, val) => acc + Math.pow(val - mean, 2), 0) / sample.length;
  const stdDev = Math.max(3.5, Math.sqrt(variance));

  // Blend historical mean with nominal highway baseline so sustained breakdowns stay anomalous
  const referenceMean = mean * 0.35 + nominalSpeed * 0.65;
  const z = (currentSpeed - referenceMean) / stdDev;
  return Math.round(z * 100) / 100;
}

export interface RiskEvaluationInput {
  lat: number;
  lng: number;
  speed: number;
  nominalSpeed: number;
  plannedRoute: LatLng[];
  activeRoute: LatLng[];
  routeProgress: number;
  history: TelemetryHistoryPoint[];
  networkStatus: NetworkStatus;
  bufferedCount: number;
  breakdownActive: boolean;
  reroutedByAgent: boolean;
}

export interface RiskEvaluationOutput {
  delayRiskScore: number;
  anomaly: AnomalyType;
  breakdown: RiskBreakdown;
}

/**
 * Evaluates composite Delay Risk Score (0–100%) and classifies active anomaly state.
 */
export function evaluateShipmentRisk(input: RiskEvaluationInput): RiskEvaluationOutput {
  const corridorMiles = distanceToPlannedCorridorMiles(
    { lat: input.lat, lng: input.lng },
    input.activeRoute
  );
  const plannedDeviationMiles = distanceToPlannedCorridorMiles(
    { lat: input.lat, lng: input.lng },
    input.plannedRoute
  );

  const speedZScore = calculateSpeedZScore(input.speed, input.history, input.nominalSpeed);

  // 1. Route Deviation component (0 - 40 pts)
  const routeDeviationScore = input.reroutedByAgent
    ? Math.min(18, Math.round(corridorMiles * 2.5))
    : Math.min(40, Math.round(plannedDeviationMiles * 6.5));

  // 2. Speed Anomaly component (0 - 45 pts)
  let speedAnomalyScore = 0;
  if (input.breakdownActive || input.speed <= 5) {
    speedAnomalyScore = 76; // Severe standstill spikes risk directly above 90% when combined with Z-score
  } else if (speedZScore < -1.5) {
    speedAnomalyScore = Math.min(45, Math.round(Math.abs(speedZScore) * 14));
  } else {
    speedAnomalyScore = Math.min(12, Math.round(Math.abs(speedZScore) * 3));
  }

  // 3. Network Integrity Penalty (0 - 25 pts)
  let networkIntegrityPenalty = 0;
  if (input.networkStatus === 'PACKET_LOSS' || input.networkStatus === 'BUFFERING') {
    networkIntegrityPenalty = Math.min(28, 12 + input.bufferedCount * 4);
  }

  // Baseline noise (6-12%)
  const baselineNoise = input.reroutedByAgent ? 14 : 8;

  const rawScore = baselineNoise + routeDeviationScore + speedAnomalyScore + networkIntegrityPenalty;
  const delayRiskScore = Math.max(4, Math.min(99, Math.round(rawScore)));

  // Classify Anomaly Badge
  let anomaly: AnomalyType = 'NORMAL';
  if (input.breakdownActive || input.speed <= 4) {
    anomaly = 'BREAKDOWN';
  } else if (input.networkStatus === 'PACKET_LOSS') {
    anomaly = 'PACKET_LOSS';
  } else if (plannedDeviationMiles > 8 && !input.reroutedByAgent) {
    anomaly = 'ROUTE_DEVIATION';
  } else if (speedZScore < -2.4) {
    anomaly = 'ROUTE_DEVIATION';
  }

  // Dynamic ETA calculation based on remaining distance & effective velocity
  const remainingFraction = Math.max(0.05, 1 - input.routeProgress);
  const totalRouteMiles = estimateRouteMiles(input.activeRoute);
  const remainingMiles = totalRouteMiles * remainingFraction;
  const baselineEtaMinutes = Math.max(8, Math.round((remainingMiles / Math.max(45, input.nominalSpeed)) * 60));

  const effectiveSpeed = input.breakdownActive || input.speed < 8 ? 14 : Math.max(18, input.speed);
  const penaltyMinutes = input.breakdownActive ? 95 : input.reroutedByAgent ? 18 : 0;
  const predictedEtaMinutes = Math.max(
    baselineEtaMinutes,
    Math.round((remainingMiles / effectiveSpeed) * 60 + penaltyMinutes)
  );

  return {
    delayRiskScore,
    anomaly,
    breakdown: {
      routeDeviationMiles: input.reroutedByAgent ? corridorMiles : plannedDeviationMiles,
      routeDeviationScore,
      speedZScore,
      speedAnomalyScore,
      networkIntegrityPenalty,
      predictedEtaMinutes,
      baselineEtaMinutes,
      etaDeltaMinutes: Math.max(0, predictedEtaMinutes - baselineEtaMinutes),
    },
  };
}

function estimateRouteMiles(route: LatLng[]): number {
  let miles = 0;
  for (let i = 0; i < route.length - 1; i++) {
    miles += haversineDistanceMiles(route[i], route[i + 1]);
  }
  return Math.max(40, miles);
}
