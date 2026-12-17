/**
 * Core domain models for PAPER-SENTRY: Dunder Mifflin Supply Chain Command Center.
 * Designed for 100% client-side execution with drop-in compatibility for Supabase & Gemini API.
 */

export type NetworkStatus = 'CONNECTED' | 'PACKET_LOSS' | 'BUFFERING' | 'RECONCILED';

export type AnomalyType =
  | 'NORMAL'
  | 'ROUTE_DEVIATION'
  | 'GPS_SPOOF'
  | 'BREAKDOWN'
  | 'PACKET_LOSS';

export type ShipmentStatus =
  | 'IN_TRANSIT'
  | 'DELAYED'
  | 'REROUTED'
  | 'DEAD_ZONE'
  | 'RECOVERING';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Branch {
  id: string;
  name: string;
  city: string;
  state: string;
  manager: string;
  lat: number;
  lng: number;
  inventoryReams: number;
  backupTrucksAvailable: number;
  status: 'OPERATIONAL' | 'DISPATCHING';
}

export interface TelemetryPacket {
  shipmentId: string;
  packet_seq: number;
  network_status: NetworkStatus;
  lat: number;
  lng: number;
  speed: number; // mph
  cargo_temp: number; // Fahrenheit
  timestamp: string; // ISO-8601
  buffered?: boolean;
  risk_score?: number;
  geofence_status?: string;
}

export interface TelemetryHistoryPoint {
  time: string;
  seq: number;
  speed: number;
  riskScore: number;
  cargoTemp: number;
  packetLoss: boolean;
}

export interface RiskBreakdown {
  routeDeviationMiles: number;
  routeDeviationScore: number; // 0-40 contribution
  speedZScore: number;
  speedAnomalyScore: number; // 0-40 contribution
  networkIntegrityPenalty: number; // 0-20 contribution
  predictedEtaMinutes: number;
  baselineEtaMinutes: number;
  etaDeltaMinutes: number;
}

export interface Shipment {
  id: string;
  cargo: string;
  reamsCount: number;
  driver: string;
  truckUnit: string;
  originBranchId: string;
  destinationBranchId: string;
  originName: string;
  destinationName: string;
  status: ShipmentStatus;
  anomaly: AnomalyType;
  /** Ordered planned highway corridor waypoints */
  plannedRoute: LatLng[];
  /** Current fractional progress along active route [0..1] */
  routeProgress: number;
  /** Alternate corridor waypoints injected when Agentic AI reroutes the truck */
  alternateRoute?: LatLng[];
  /** Backup truck dispatch route from nearest stocked branch */
  backupDispatchRoute?: {
    fromBranchId: string;
    fromBranchName: string;
    toLatLng: LatLng;
    waypoints: LatLng[];
    reamsDispatched: number;
  };
  lat: number;
  lng: number;
  headingDeg: number;
  speed: number;
  targetSpeed: number;
  cargo_temp: number;
  packet_seq: number;
  expected_seq: number;
  network_status: NetworkStatus;
  droppedPacketsCount: number;
  totalPacketsExpected: number;
  bufferedPackets: TelemetryPacket[];
  deadZoneTicksRemaining: number;
  breakdownActive: boolean;
  delayRiskScore: number; // 0-100
  riskBreakdown: RiskBreakdown;
  history: TelemetryHistoryPoint[];
  lastUpdated: string;
  reroutedByAgent: boolean;
}

export interface AgentTraceStep {
  phase: 'OBSERVE' | 'REASON' | 'TOOL_CALL' | 'RESULT';
  content: string;
}

export interface AgentAction {
  id: string;
  shipmentId: string;
  trigger_reason: string;
  reasoning_trace: AgentTraceStep[];
  tool_called: string;
  action_payload: Record<string, unknown>;
  corporate_memo: {
    subject: string;
    to: string;
    from: string;
    body: string;
  };
  timestamp: string;
  engineSource: 'LOCAL_AUTONOMOUS' | 'GEMINI_API';
}

export interface IntegrationConfig {
  supabaseConfigured: boolean;
  geminiConfigured: boolean;
}
