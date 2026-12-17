import { haversineDistanceKm } from './mlRiskEngine';
import { Branch, LatLng, Shipment, TelemetryHistoryPoint } from './types';

/**
 * 5 Major Indian Regional Paper Supply Hubs with real-world coordinates
 * across KA, MH, DL, TS, and WB.
 */
export const INITIAL_BRANCHES: Branch[] = [
  {
    id: 'BLR',
    name: 'Bengaluru Hub (HQ)',
    city: 'Bengaluru',
    state: 'KA',
    manager: 'Rajesh Kumar',
    lat: 12.9716,
    lng: 77.5946,
    inventoryReams: 48500,
    backupTrucksAvailable: 3,
    status: 'OPERATIONAL',
  },
  {
    id: 'MUM',
    name: 'Mumbai Depot',
    city: 'Mumbai',
    state: 'MH',
    manager: 'Vikram Nair',
    lat: 19.076,
    lng: 72.8777,
    inventoryReams: 24200,
    backupTrucksAvailable: 2,
    status: 'OPERATIONAL',
  },
  {
    id: 'DEL',
    name: 'Delhi NCR Hub',
    city: 'New Delhi',
    state: 'DL',
    manager: 'Anita Sharma',
    lat: 28.7041,
    lng: 77.1025,
    inventoryReams: 19800,
    backupTrucksAvailable: 2,
    status: 'OPERATIONAL',
  },
  {
    id: 'HYD',
    name: 'Hyderabad Hub',
    city: 'Hyderabad',
    state: 'TS',
    manager: 'Suresh Reddy',
    lat: 17.385,
    lng: 78.4867,
    inventoryReams: 31400,
    backupTrucksAvailable: 2,
    status: 'OPERATIONAL',
  },
  {
    id: 'CCU',
    name: 'Kolkata Depot',
    city: 'Kolkata',
    state: 'WB',
    manager: 'Arjun Mehta',
    lat: 22.5726,
    lng: 88.3639,
    inventoryReams: 27600,
    backupTrucksAvailable: 2,
    status: 'OPERATIONAL',
  },
];

/**
 * Formats shipment/truck ID using short convention: trk<id>
 * Example: trk100, trk101, trk105
 */
export function formatTruckShipmentId(numericId: number): string {
  return `trk${numericId}`;
}

/**
 * Helper to interpolate a point along a multi-waypoint polyline at progress t in [0, 1].
 */
export function interpolateAlongRoute(
  route: LatLng[],
  t: number
): { lat: number; lng: number; headingDeg: number } {
  if (route.length === 0) {
    return { lat: 12.9716, lng: 77.5946, headingDeg: 0 };
  }
  if (route.length === 1) {
    return { lat: route[0].lat, lng: route[0].lng, headingDeg: 0 };
  }

  const clamped = Math.max(0, Math.min(1, t));
  const segmentLengths: number[] = [];
  let totalLength = 0;

  for (let i = 0; i < route.length - 1; i++) {
    const dLat = route[i + 1].lat - route[i].lat;
    const dLng = route[i + 1].lng - route[i].lng;
    const len = Math.sqrt(dLat * dLat + dLng * dLng);
    segmentLengths.push(len);
    totalLength += len;
  }

  if (totalLength === 0) {
    return { lat: route[0].lat, lng: route[0].lng, headingDeg: 0 };
  }

  const targetDist = clamped * totalLength;
  let accum = 0;

  for (let i = 0; i < segmentLengths.length; i++) {
    const segLen = segmentLengths[i];
    if (accum + segLen >= targetDist || i === segmentLengths.length - 1) {
      const localT = segLen > 0 ? (targetDist - accum) / segLen : 0;
      const a = route[i];
      const b = route[i + 1];
      const lat = a.lat + (b.lat - a.lat) * localT;
      const lng = a.lng + (b.lng - a.lng) * localT;
      const rad = Math.atan2(b.lng - a.lng, b.lat - a.lat);
      const headingDeg = ((rad * 180) / Math.PI + 360) % 360;
      return { lat, lng, headingDeg };
    }
    accum += segLen;
  }

  const last = route[route.length - 1];
  return { lat: last.lat, lng: last.lng, headingDeg: 0 };
}

const osrmRouteCache = new Map<string, LatLng[]>();

function downsampleRoute(coords: LatLng[], maxPoints = 220): LatLng[] {
  if (coords.length <= maxPoints) return coords;
  const sampled: LatLng[] = [coords[0]];
  const step = (coords.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i++) {
    sampled.push(coords[Math.round(i * step)]);
  }
  sampled.push(coords[coords.length - 1]);
  return sampled;
}

/**
 * Fetches real highway driving geometry between two coordinates from the public OSRM API.
 * Returns null gracefully if offline, timed out, or rate-limited so callers keep fallback waypoints.
 */
export async function fetchOsrmDrivingRoute(
  from: LatLng,
  to: LatLng,
  timeoutMs = 6500
): Promise<LatLng[] | null> {
  const cacheKey = `${from.lat.toFixed(4)},${from.lng.toFixed(4)}->${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;
  const cached = osrmRouteCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;

    const payload = (await response.json()) as {
      code?: string;
      routes?: Array<{
        geometry?: {
          coordinates?: Array<[number, number]>;
        };
      }>;
    };

    const rawCoords = payload?.routes?.[0]?.geometry?.coordinates;
    if (!Array.isArray(rawCoords) || rawCoords.length < 2) {
      return null;
    }

    const mapped: LatLng[] = rawCoords.map(([lng, lat]) => ({ lat, lng }));
    const result = downsampleRoute(mapped, 220);
    osrmRouteCache.set(cacheKey, result);
    return result;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

function seedHistory(baseSpeed: number, baseTempC: number, startSeq: number): TelemetryHistoryPoint[] {
  const now = Date.now();
  const points: TelemetryHistoryPoint[] = [];
  for (let i = 11; i >= 0; i--) {
    const ts = new Date(now - i * 2000);
    const jitter = Math.sin(i * 0.9) * 2.4;
    const speed = Math.round((baseSpeed + jitter) * 10) / 10;
    points.push({
      time: ts.toLocaleTimeString('en-IN', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      seq: startSeq - i,
      speed,
      riskScore: Math.max(6, Math.min(22, Math.round(11 + Math.cos(i) * 4))),
      cargoTemp: Math.round((baseTempC + Math.sin(i * 0.4) * 0.5) * 10) / 10,
      packetLoss: false,
    });
  }
  return points;
}

interface RawRouteSpec {
  id: string;
  cargo: string;
  reamsCount: number;
  driver: string;
  truckUnit: string;
  originBranchId: string;
  destinationBranchId: string;
  originName: string;
  destinationName: string;
  plannedRoute: LatLng[];
  initialProgress: number;
  baseSpeed: number; // km/h
  baseTemp: number; // Celsius
  startSeq: number;
  baselineEtaMinutes: number;
}

const RAW_SHIPMENTS: RawRouteSpec[] = [
  {
    id: 'trk100',
    cargo: 'JK Copier A4 75gsm',
    reamsCount: 8500,
    driver: 'Rajesh Kumar',
    truckUnit: 'TRK-100',
    originBranchId: 'BLR',
    destinationBranchId: 'MUM',
    originName: 'Bengaluru, KA',
    destinationName: 'Mumbai, MH',
    // NH-48 Corridor: Bengaluru -> Tumakuru -> Hubballi -> Kolhapur -> Pune -> Mumbai
    plannedRoute: [
      { lat: 12.9716, lng: 77.5946 },
      { lat: 13.3392, lng: 77.101 },
      { lat: 14.4644, lng: 75.9218 },
      { lat: 15.3647, lng: 75.124 },
      { lat: 16.705, lng: 74.2433 },
      { lat: 18.5204, lng: 73.8567 },
      { lat: 19.076, lng: 72.8777 },
    ],
    initialProgress: 0.48,
    baseSpeed: 64,
    baseTemp: 24.2,
    startSeq: 2210,
    baselineEtaMinutes: 910,
  },
  {
    id: 'trk101',
    cargo: 'BILT Royal Bond A4 80gsm',
    reamsCount: 10000,
    driver: 'Vikram Nair',
    truckUnit: 'TRK-101',
    originBranchId: 'MUM',
    destinationBranchId: 'DEL',
    originName: 'Mumbai, MH',
    destinationName: 'New Delhi, DL',
    // NH-48 Western Expressway: Mumbai -> Surat -> Vadodara -> Udaipur -> Jaipur -> Gurugram -> Delhi NCR
    plannedRoute: [
      { lat: 19.076, lng: 72.8777 },
      { lat: 21.1702, lng: 72.8311 },
      { lat: 22.3072, lng: 73.1812 },
      { lat: 24.5854, lng: 73.7125 },
      { lat: 26.9124, lng: 75.7873 },
      { lat: 28.4595, lng: 77.0266 },
      { lat: 28.7041, lng: 77.1025 },
    ],
    initialProgress: 0.36,
    baseSpeed: 66,
    baseTemp: 23.5,
    startSeq: 1040,
    baselineEtaMinutes: 1290,
  },
  {
    id: 'trk102',
    cargo: 'TNPL Recycled Copy 70gsm',
    reamsCount: 12000,
    driver: 'Anita Sharma',
    truckUnit: 'TRK-102',
    originBranchId: 'DEL',
    destinationBranchId: 'CCU',
    originName: 'New Delhi, DL',
    destinationName: 'Kolkata, WB',
    // NH-19 Grand Trunk Corridor: Delhi NCR -> Agra -> Kanpur -> Prayagraj -> Varanasi -> Dhanbad -> Kolkata
    plannedRoute: [
      { lat: 28.7041, lng: 77.1025 },
      { lat: 27.1767, lng: 78.0081 },
      { lat: 26.4499, lng: 80.3319 },
      { lat: 25.4358, lng: 81.8463 },
      { lat: 25.3176, lng: 82.9739 },
      { lat: 23.7957, lng: 86.4304 },
      { lat: 22.5726, lng: 88.3639 },
    ],
    initialProgress: 0.55,
    baseSpeed: 62,
    baseTemp: 25.1,
    startSeq: 3380,
    baselineEtaMinutes: 1380,
  },
  {
    id: 'trk103',
    cargo: 'JK Cedar Executive 90gsm',
    reamsCount: 6200,
    driver: 'Suresh Reddy',
    truckUnit: 'TRK-103',
    originBranchId: 'HYD',
    destinationBranchId: 'CCU',
    originName: 'Hyderabad, TS',
    destinationName: 'Kolkata, WB',
    // NH-65 -> NH-16 East Coast Corridor: Hyderabad -> Vijayawada -> Visakhapatnam -> Bhubaneswar -> Kolkata
    plannedRoute: [
      { lat: 17.385, lng: 78.4867 },
      { lat: 16.5062, lng: 80.648 },
      { lat: 17.6868, lng: 83.2185 },
      { lat: 19.315, lng: 84.7941 },
      { lat: 20.2961, lng: 85.8245 },
      { lat: 21.4934, lng: 86.9135 },
      { lat: 22.5726, lng: 88.3639 },
    ],
    initialProgress: 0.28,
    baseSpeed: 61,
    baseTemp: 26.4,
    startSeq: 4115,
    baselineEtaMinutes: 1410,
  },
  {
    id: 'trk104',
    cargo: 'Trident Spectra Glossy Stock',
    reamsCount: 7400,
    driver: 'Arjun Mehta',
    truckUnit: 'TRK-104',
    originBranchId: 'BLR',
    destinationBranchId: 'HYD',
    originName: 'Bengaluru, KA',
    destinationName: 'Hyderabad, TS',
    // NH-44 Deccan Corridor: Bengaluru -> Devanahalli -> Anantapur -> Kurnool -> Jadcherla -> Hyderabad
    plannedRoute: [
      { lat: 12.9716, lng: 77.5946 },
      { lat: 13.2466, lng: 77.7112 },
      { lat: 14.6819, lng: 77.6006 },
      { lat: 15.8281, lng: 78.0373 },
      { lat: 16.759, lng: 78.1411 },
      { lat: 17.385, lng: 78.4867 },
    ],
    initialProgress: 0.42,
    baseSpeed: 68,
    baseTemp: 24.8,
    startSeq: 5090,
    baselineEtaMinutes: 510,
  },
];

export function createInitialShipments(): Shipment[] {
  const nowIso = new Date().toISOString();
  return RAW_SHIPMENTS.map((spec) => {
    const pos = interpolateAlongRoute(spec.plannedRoute, spec.initialProgress);
    const remainingEta = Math.max(
      25,
      Math.round(spec.baselineEtaMinutes * (1 - spec.initialProgress))
    );
    return {
      id: spec.id,
      cargo: spec.cargo,
      reamsCount: spec.reamsCount,
      driver: spec.driver,
      truckUnit: spec.truckUnit,
      originBranchId: spec.originBranchId,
      destinationBranchId: spec.destinationBranchId,
      originName: spec.originName,
      destinationName: spec.destinationName,
      status: 'IN_TRANSIT',
      anomaly: 'NORMAL',
      plannedRoute: spec.plannedRoute,
      routeProgress: spec.initialProgress,
      lat: pos.lat,
      lng: pos.lng,
      headingDeg: pos.headingDeg,
      speed: spec.baseSpeed,
      targetSpeed: spec.baseSpeed,
      cargo_temp: spec.baseTemp,
      packet_seq: spec.startSeq,
      expected_seq: spec.startSeq,
      network_status: 'CONNECTED',
      droppedPacketsCount: 0,
      totalPacketsExpected: 120,
      bufferedPackets: [],
      deadZoneTicksRemaining: 0,
      breakdownActive: false,
      delayRiskScore: 12,
      riskBreakdown: {
        routeDeviationKm: 0.3,
        routeDeviationScore: 1,
        speedZScore: 0.12,
        speedAnomalyScore: 3,
        networkIntegrityPenalty: 0,
        predictedEtaMinutes: remainingEta,
        baselineEtaMinutes: remainingEta,
        etaDeltaMinutes: 0,
      },
      history: seedHistory(spec.baseSpeed, spec.baseTemp, spec.startSeq),
      lastUpdated: nowIso,
      reroutedByAgent: false,
    };
  });
}

export interface NewShipmentParams {
  originBranch: Branch;
  destinationBranch: Branch;
  cargo: string;
  reamsCount: number;
  driver: string;
  numericId: number;
}

/**
 * Creates a live, telemetry-ready Shipment along an Indian national highway corridor between any two hubs.
 */
export function buildNewShipment(params: NewShipmentParams): Shipment {
  const { originBranch, destinationBranch, cargo, reamsCount, driver, numericId } = params;
  const id = formatTruckShipmentId(numericId);

  const midLat = (originBranch.lat + destinationBranch.lat) / 2;
  const midLng = (originBranch.lng + destinationBranch.lng) / 2;
  const dLat = destinationBranch.lat - originBranch.lat;
  const dLng = destinationBranch.lng - originBranch.lng;

  const plannedRoute: LatLng[] = [
    { lat: originBranch.lat, lng: originBranch.lng },
    {
      lat: originBranch.lat + dLat * 0.25 + dLng * 0.03,
      lng: originBranch.lng + dLng * 0.25 - dLat * 0.03,
    },
    {
      lat: midLat + dLng * 0.04,
      lng: midLng - dLat * 0.04,
    },
    {
      lat: originBranch.lat + dLat * 0.75 + dLng * 0.02,
      lng: originBranch.lng + dLng * 0.75 - dLat * 0.02,
    },
    { lat: destinationBranch.lat, lng: destinationBranch.lng },
  ];

  const initialProgress = 0.05;
  const pos = interpolateAlongRoute(plannedRoute, initialProgress);
  const km = Math.max(
    90,
    haversineDistanceKm(
      { lat: originBranch.lat, lng: originBranch.lng },
      { lat: destinationBranch.lat, lng: destinationBranch.lng }
    ) * 1.18
  );
  const baseSpeed = 64; // km/h
  const baseTemp = 24.5; // °C
  const startSeq = 6000 + numericId;
  const remainingEta = Math.max(45, Math.round((km / baseSpeed) * 60 * (1 - initialProgress)));
  const nowIso = new Date().toISOString();

  return {
    id,
    cargo: cargo.trim() || 'JK Copier A4 75gsm',
    reamsCount: Math.max(100, reamsCount),
    driver: driver.trim() || 'Rohan Kulkarni',
    truckUnit: `TRK-${numericId}`,
    originBranchId: originBranch.id,
    destinationBranchId: destinationBranch.id,
    originName: `${originBranch.city}, ${originBranch.state}`,
    destinationName: `${destinationBranch.city}, ${destinationBranch.state}`,
    status: 'IN_TRANSIT',
    anomaly: 'NORMAL',
    plannedRoute,
    routeProgress: initialProgress,
    lat: pos.lat,
    lng: pos.lng,
    headingDeg: pos.headingDeg,
    speed: baseSpeed,
    targetSpeed: baseSpeed,
    cargo_temp: baseTemp,
    packet_seq: startSeq,
    expected_seq: startSeq,
    network_status: 'CONNECTED',
    droppedPacketsCount: 0,
    totalPacketsExpected: 60,
    bufferedPackets: [],
    deadZoneTicksRemaining: 0,
    breakdownActive: false,
    delayRiskScore: 10,
    riskBreakdown: {
      routeDeviationKm: 0.2,
      routeDeviationScore: 1,
      speedZScore: 0.08,
      speedAnomalyScore: 2,
      networkIntegrityPenalty: 0,
      predictedEtaMinutes: remainingEta,
      baselineEtaMinutes: remainingEta,
      etaDeltaMinutes: 0,
    },
    history: seedHistory(baseSpeed, baseTemp, startSeq),
    lastUpdated: nowIso,
    reroutedByAgent: false,
  };
}

export function createInitialBranches(): Branch[] {
  return INITIAL_BRANCHES.map((b) => ({ ...b }));
}
