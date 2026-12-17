import { haversineDistanceMiles } from './mlRiskEngine';
import { Branch, LatLng, Shipment, TelemetryHistoryPoint } from './types';

/**
 * 5 Dunder Mifflin Regional Branches with real-world coordinates
 * across PA, CT, NY, NH, and OH.
 */
export const INITIAL_BRANCHES: Branch[] = [
  {
    id: 'SCR',
    name: 'Scranton Branch (HQ)',
    city: 'Scranton',
    state: 'PA',
    manager: 'Michael Scott',
    lat: 41.409,
    lng: -75.6624,
    inventoryReams: 48500,
    backupTrucksAvailable: 3,
    status: 'OPERATIONAL',
  },
  {
    id: 'STM',
    name: 'Stamford Branch',
    city: 'Stamford',
    state: 'CT',
    manager: 'Josh Porter',
    lat: 41.0534,
    lng: -73.5387,
    inventoryReams: 24200,
    backupTrucksAvailable: 2,
    status: 'OPERATIONAL',
  },
  {
    id: 'UTC',
    name: 'Utica Branch',
    city: 'Utica',
    state: 'NY',
    manager: 'Karen Filippelli',
    lat: 43.1009,
    lng: -75.2327,
    inventoryReams: 19800,
    backupTrucksAvailable: 2,
    status: 'OPERATIONAL',
  },
  {
    id: 'NSH',
    name: 'Nashua Branch',
    city: 'Nashua',
    state: 'NH',
    manager: 'Holly Flax',
    lat: 42.7654,
    lng: -71.4676,
    inventoryReams: 31400,
    backupTrucksAvailable: 2,
    status: 'OPERATIONAL',
  },
  {
    id: 'AKR',
    name: 'Akron Branch',
    city: 'Akron',
    state: 'OH',
    manager: 'Craig Dean',
    lat: 41.0814,
    lng: -81.519,
    inventoryReams: 27600,
    backupTrucksAvailable: 2,
    status: 'OPERATIONAL',
  },
];

/**
 * Formats shipment/truck ID using convention: trk<branch><id>
 * Example: trknsh1000 (trk = truck, nsh = Nashua, NH, 1000 = numeric id)
 */
export function formatTruckShipmentId(destinationBranchId: string, numericId: number): string {
  return `trk${destinationBranchId.toLowerCase()}${numericId}`;
}

/**
 * Helper to interpolate a point along a multi-waypoint polyline at progress t in [0, 1].
 */
export function interpolateAlongRoute(
  route: LatLng[],
  t: number
): { lat: number; lng: number; headingDeg: number } {
  if (route.length === 0) {
    return { lat: 41.409, lng: -75.6624, headingDeg: 0 };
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
    const len = Math.sqrt(dLat * dLat + dLng * dyOrFallback(dLng));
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

function dyOrFallback(val: number): number {
  return val * val;
}

function seedHistory(baseSpeed: number, baseTemp: number, startSeq: number): TelemetryHistoryPoint[] {
  const now = Date.now();
  const points: TelemetryHistoryPoint[] = [];
  for (let i = 11; i >= 0; i--) {
    const ts = new Date(now - i * 2000);
    const jitter = Math.sin(i * 0.9) * 2.2;
    const speed = Math.round((baseSpeed + jitter) * 10) / 10;
    points.push({
      time: ts.toLocaleTimeString('en-US', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      seq: startSeq - i,
      speed,
      riskScore: Math.max(6, Math.min(22, Math.round(11 + Math.cos(i) * 4))),
      cargoTemp: Math.round((baseTemp + Math.sin(i * 0.4) * 0.6) * 10) / 10,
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
  baseSpeed: number;
  baseTemp: number;
  startSeq: number;
  baselineEtaMinutes: number;
}

const RAW_SHIPMENTS: RawRouteSpec[] = [
  {
    id: 'trknsh1000',
    cargo: 'Sabre Printer Paper (Palette B)',
    reamsCount: 8500,
    driver: 'Roy Anderson',
    truckUnit: 'TRK-NSH-00',
    originBranchId: 'UTC',
    destinationBranchId: 'NSH',
    originName: 'Utica, NY',
    destinationName: 'Nashua, NH',
    // I-90 Mohawk Valley -> Albany -> Gardner -> Nashua
    plannedRoute: [
      { lat: 43.1009, lng: -75.2327 },
      { lat: 42.98, lng: -74.62 },
      { lat: 42.81, lng: -73.94 },
      { lat: 42.6526, lng: -73.7562 },
      { lat: 42.56, lng: -72.6 },
      { lat: 42.64, lng: -71.95 },
      { lat: 42.7654, lng: -71.4676 },
    ],
    initialProgress: 0.48,
    baseSpeed: 64,
    baseTemp: 63.2,
    startSeq: 2210,
    baselineEtaMinutes: 190,
  },
  {
    id: 'trkstm1001',
    cargo: '10,000 Reams Premium Bond',
    reamsCount: 10000,
    driver: 'Darryl Philbin',
    truckUnit: 'TRK-STM-01',
    originBranchId: 'SCR',
    destinationBranchId: 'STM',
    originName: 'Scranton, PA',
    destinationName: 'Stamford, CT',
    // I-84 Corridor across Pocono Mtns -> Hudson Valley -> CT
    plannedRoute: [
      { lat: 41.409, lng: -75.6624 },
      { lat: 41.365, lng: -75.28 },
      { lat: 41.32, lng: -74.805 },
      { lat: 41.45, lng: -74.42 },
      { lat: 41.503, lng: -74.01 },
      { lat: 41.39, lng: -73.65 },
      { lat: 41.0534, lng: -73.5387 },
    ],
    initialProgress: 0.36,
    baseSpeed: 62,
    baseTemp: 64.5,
    startSeq: 1040,
    baselineEtaMinutes: 145,
  },
  {
    id: 'trkscr1002',
    cargo: 'Dunder Mifflin Recycled Copy 20lb',
    reamsCount: 12000,
    driver: 'Lonny Collins',
    truckUnit: 'TRK-SCR-02',
    originBranchId: 'AKR',
    destinationBranchId: 'SCR',
    originName: 'Akron, OH',
    destinationName: 'Scranton, PA',
    // I-80 East across Northern PA
    plannedRoute: [
      { lat: 41.0814, lng: -81.519 },
      { lat: 41.18, lng: -80.42 },
      { lat: 41.19, lng: -79.42 },
      { lat: 41.12, lng: -78.44 },
      { lat: 41.16, lng: -77.45 },
      { lat: 41.24, lng: -76.55 },
      { lat: 41.409, lng: -75.6624 },
    ],
    initialProgress: 0.55,
    baseSpeed: 66,
    baseTemp: 65.0,
    startSeq: 3380,
    baselineEtaMinutes: 215,
  },
  {
    id: 'trknsh1003',
    cargo: 'Executive Cardstock & Stationery',
    reamsCount: 6200,
    driver: 'Hidetoshi Hasagawa',
    truckUnit: 'TRK-NSH-03',
    originBranchId: 'STM',
    destinationBranchId: 'NSH',
    originName: 'Stamford, CT',
    destinationName: 'Nashua, NH',
    // I-95 / I-91 / I-495 New England Corridor
    plannedRoute: [
      { lat: 41.0534, lng: -73.5387 },
      { lat: 41.308, lng: -72.927 },
      { lat: 41.765, lng: -72.673 },
      { lat: 42.101, lng: -72.589 },
      { lat: 42.262, lng: -71.802 },
      { lat: 42.54, lng: -71.56 },
      { lat: 42.7654, lng: -71.4676 },
    ],
    initialProgress: 0.28,
    baseSpeed: 59,
    baseTemp: 62.8,
    startSeq: 4115,
    baselineEtaMinutes: 165,
  },
  {
    id: 'trkutc1004',
    cargo: 'High-Gloss Brochure Stock',
    reamsCount: 7400,
    driver: 'Glenn Vance',
    truckUnit: 'TRK-UTC-04',
    originBranchId: 'SCR',
    destinationBranchId: 'UTC',
    originName: 'Scranton, PA',
    destinationName: 'Utica, NY',
    // I-81 North -> Binghamton -> Syracuse -> I-90 Utica
    plannedRoute: [
      { lat: 41.409, lng: -75.6624 },
      { lat: 41.78, lng: -75.74 },
      { lat: 42.0987, lng: -75.918 },
      { lat: 42.58, lng: -76.12 },
      { lat: 43.048, lng: -76.147 },
      { lat: 43.09, lng: -75.68 },
      { lat: 43.1009, lng: -75.2327 },
    ],
    initialProgress: 0.42,
    baseSpeed: 61,
    baseTemp: 63.9,
    startSeq: 5090,
    baselineEtaMinutes: 120,
  },
];

export function createInitialShipments(): Shipment[] {
  const nowIso = new Date().toISOString();
  return RAW_SHIPMENTS.map((spec) => {
    const pos = interpolateAlongRoute(spec.plannedRoute, spec.initialProgress);
    const remainingEta = Math.max(15, Math.round(spec.baselineEtaMinutes * (1 - spec.initialProgress)));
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
        routeDeviationMiles: 0.2,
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
 * Creates a live, telemetry-ready Shipment with a curved highway corridor between any two branches.
 */
export function buildNewShipment(params: NewShipmentParams): Shipment {
  const { originBranch, destinationBranch, cargo, reamsCount, driver, numericId } = params;
  const id = formatTruckShipmentId(destinationBranch.id, numericId);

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
  const miles = Math.max(
    45,
    haversineDistanceMiles(
      { lat: originBranch.lat, lng: originBranch.lng },
      { lat: destinationBranch.lat, lng: destinationBranch.lng }
    ) * 1.18
  );
  const baseSpeed = 62;
  const baseTemp = 64.0;
  const startSeq = 6000 + numericId;
  const remainingEta = Math.max(20, Math.round((miles / baseSpeed) * 60 * (1 - initialProgress)));
  const nowIso = new Date().toISOString();

  return {
    id,
    cargo: cargo.trim() || '20lb Premium Copy Paper',
    reamsCount: Math.max(100, reamsCount),
    driver: driver.trim() || 'Kevin Malone',
    truckUnit: `TRK-${destinationBranch.id}-${String(numericId).slice(-2)}`,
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
      routeDeviationMiles: 0.1,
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
