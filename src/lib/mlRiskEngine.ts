import { AnomalyType, LatLng, NetworkStatus, RiskBreakdown, TelemetryHistoryPoint } from './types';

/**
 * Real-time Data Science & ML Risk Scoring Engine (India Metric Telemetry).
 * Calculates Haversine corridor deviation (km), rolling speed Z-score anomaly,
 * composite Delay Risk Score (0-100%), and dynamic ETA prediction.
 */

const EARTH_RADIUS_KM = 6371.0;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle Haversine distance in kilometers between two GPS points.
 */
export function haversineDistanceKm(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);

  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Minimum Haversine distance (km) from current truck coordinates to any segment
 * of the planned national highway corridor.
 */
export function distanceToPlannedCorridorKm(pos: LatLng, route: LatLng[]): number {
  if (route.length === 0) return 0;
  if (route.length === 1) return haversineDistanceKm(pos, route[0]);

  let minKm = Infinity;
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
    const dist = haversineDistanceKm(pos, closest);
    if (dist < minKm) minKm = dist;
  }

  return Math.round(minKm * 100) / 100;
}

/**
 * Computes rolling Speed Z-Score relative to truck's normal cruising distribution (km/h).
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
  const stdDev = Math.max(4.0, Math.sqrt(variance));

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
  const corridorKm = distanceToPlannedCorridorKm(
    { lat: input.lat, lng: input.lng },
    input.activeRoute
  );
  const plannedDeviationKm = distanceToPlannedCorridorKm(
    { lat: input.lat, lng: input.lng },
    input.plannedRoute
  );

  const speedZScore = calculateSpeedZScore(input.speed, input.history, input.nominalSpeed);

  // 1. Route Deviation component (0 - 40 pts)
  const routeDeviationScore = input.reroutedByAgent
    ? Math.min(18, Math.round(corridorKm * 1.4))
    : Math.min(40, Math.round(plannedDeviationKm * 3.8));

  // 2. Speed Anomaly component (0 - 76 pts on standstill)
  let speedAnomalyScore = 0;
  if (input.breakdownActive || input.speed <= 6) {
    speedAnomalyScore = 76;
  } else if (speedZScore < -1.5) {
    speedAnomalyScore = Math.min(45, Math.round(Math.abs(speedZScore) * 14));
  } else {
    speedAnomalyScore = Math.min(12, Math.round(Math.abs(speedZScore) * 3));
  }

  // 3. Network Integrity Penalty (0 - 28 pts)
  let networkIntegrityPenalty = 0;
  if (input.networkStatus === 'PACKET_LOSS' || input.networkStatus === 'BUFFERING') {
    networkIntegrityPenalty = Math.min(28, 12 + input.bufferedCount * 4);
  }

  const baselineNoise = input.reroutedByAgent ? 14 : 8;
  const rawScore = baselineNoise + routeDeviationScore + speedAnomalyScore + networkIntegrityPenalty;
  const delayRiskScore = Math.max(4, Math.min(99, Math.round(rawScore)));

  let anomaly: AnomalyType = 'NORMAL';
  if (input.breakdownActive || input.speed <= 6) {
    anomaly = 'BREAKDOWN';
  } else if (input.networkStatus === 'PACKET_LOSS') {
    anomaly = 'PACKET_LOSS';
  } else if (plannedDeviationKm > 14 && !input.reroutedByAgent) {
    anomaly = 'ROUTE_DEVIATION';
  } else if (speedZScore < -2.4) {
    anomaly = 'ROUTE_DEVIATION';
  }

  // Dynamic ETA calculation based on remaining distance (km) & effective velocity (km/h)
  const remainingFraction = Math.max(0.05, 1 - input.routeProgress);
  const totalRouteKm = estimateRouteKm(input.activeRoute);
  const remainingKm = totalRouteKm * remainingFraction;
  const baselineEtaMinutes = Math.max(
    18,
    Math.round((remainingKm / Math.max(50, input.nominalSpeed)) * 60)
  );

  const effectiveSpeed = input.breakdownActive || input.speed < 10 ? 22 : Math.max(25, input.speed);
  const penaltyMinutes = input.breakdownActive ? 110 : input.reroutedByAgent ? 25 : 0;
  const predictedEtaMinutes = Math.max(
    baselineEtaMinutes,
    Math.round((remainingKm / effectiveSpeed) * 60 + penaltyMinutes)
  );

  return {
    delayRiskScore,
    anomaly,
    breakdown: {
      routeDeviationKm: input.reroutedByAgent ? corridorKm : plannedDeviationKm,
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

function estimateRouteKm(route: LatLng[]): number {
  let km = 0;
  for (let i = 0; i < route.length - 1; i++) {
    km += haversineDistanceKm(route[i], route[i + 1]);
  }
  return Math.max(80, km);
}
