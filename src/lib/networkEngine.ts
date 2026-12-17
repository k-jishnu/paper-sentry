import { NetworkStatus, Shipment, TelemetryPacket } from './types';

/**
 * Simulated WebSocket / MQTT Telemetry Stream & Packet Sequence Reconciliation Engine.
 * Tracks monotonic `packet_seq` per shipment, detects dropped packets when sequence numbers skip,
 * buffers missed frames during dead zones, and executes burst reconciliation on reconnect.
 */

export interface NetworkTickResult {
  packet: TelemetryPacket | null;
  sequenceGapDetected: boolean;
  gapSize: number;
  reconciledCount: number;
  networkStatus: NetworkStatus;
  newPacketSeq: number;
  newExpectedSeq: number;
  bufferedPackets: TelemetryPacket[];
  droppedPacketsDelta: number;
}

/**
 * Processes one telemetry frame for a shipment.
 * - During a dead zone (`deadZoneTicksRemaining > 0`), the truck still physically moves,
 *   incrementing its internal `packet_seq` and storing frames in an offline edge buffer,
 *   but the Cloud Broker sees a dropped transmission (`PACKET_LOSS` / `BUFFERING`).
 * - When the dead zone ends, `reconcileBufferedPackets` bursts all missed packets back
 *   in sequence order and marks the link `RECONCILED`.
 */
export function processNetworkTick(
  shipment: Shipment,
  nextLat: number,
  nextLng: number,
  nextSpeed: number,
  nextTemp: number
): NetworkTickResult {
  const nowIso = new Date().toISOString();
  const nextSeq = shipment.packet_seq + 1;

  const frame: TelemetryPacket = {
    shipmentId: shipment.id,
    packet_seq: nextSeq,
    network_status: shipment.deadZoneTicksRemaining > 0 ? 'PACKET_LOSS' : 'CONNECTED',
    lat: nextLat,
    lng: nextLng,
    speed: nextSpeed,
    cargo_temp: nextTemp,
    timestamp: nowIso,
    buffered: shipment.deadZoneTicksRemaining > 0,
  };

  // Edge node is inside a highway dead zone -> buffer locally, drop from cloud stream
  if (shipment.deadZoneTicksRemaining > 0) {
    return {
      packet: null,
      sequenceGapDetected: true,
      gapSize: 1,
      reconciledCount: 0,
      networkStatus: 'PACKET_LOSS',
      newPacketSeq: nextSeq,
      newExpectedSeq: shipment.expected_seq, // Cloud expected_seq stalls!
      bufferedPackets: [...shipment.bufferedPackets, frame],
      droppedPacketsDelta: 1,
    };
  }

  // Reconnection burst: if edge buffer holds missed packets, flush & reconcile them now!
  if (shipment.bufferedPackets.length > 0) {
    const reconciledCount = shipment.bufferedPackets.length;
    return {
      packet: {
        ...frame,
        network_status: 'RECONCILED',
        buffered: false,
      },
      sequenceGapDetected: false,
      gapSize: 0,
      reconciledCount,
      networkStatus: 'RECONCILED',
      newPacketSeq: nextSeq,
      newExpectedSeq: nextSeq, // Cloud catches up to edge sequence
      bufferedPackets: [],
      droppedPacketsDelta: 0,
    };
  }

  // Normal live MQTT frame: verify sequence continuity
  const expectedNext = shipment.expected_seq + 1;
  const gap = Math.max(0, nextSeq - expectedNext);

  return {
    packet: {
      ...frame,
      network_status: shipment.network_status === 'RECONCILED' ? 'CONNECTED' : 'CONNECTED',
    },
    sequenceGapDetected: gap > 0,
    gapSize: gap,
    reconciledCount: 0,
    networkStatus: gap > 0 ? 'PACKET_LOSS' : 'CONNECTED',
    newPacketSeq: nextSeq,
    newExpectedSeq: nextSeq,
    bufferedPackets: [],
    droppedPacketsDelta: gap,
  };
}

/**
 * Computes global Fleet Network Packet Integrity (%) across all shipments.
 * Temporarily degrades during active packet loss / sequence gaps and recovers
 * once offline buffers are burst-reconciled.
 */
export function computeFleetPacketIntegrity(shipments: Shipment[]): number {
  if (shipments.length === 0) return 100;

  let totalExpected = 0;
  let totalUnreconciledLoss = 0;

  for (const s of shipments) {
    totalExpected += s.totalPacketsExpected;
    // Active buffered/unreconciled gaps impact integrity heavily; historical reconciled loss has tiny residual decay
    const activeGap = s.bufferedPackets.length * 4;
    const historicalPenalty = s.network_status === 'PACKET_LOSS' ? s.droppedPacketsCount * 2 : s.droppedPacketsCount * 0.25;
    totalUnreconciledLoss += activeGap + historicalPenalty;
  }

  const ratio = Math.max(0.72, Math.min(1, 1 - totalUnreconciledLoss / Math.max(100, totalExpected)));
  return Math.round(ratio * 1000) / 10;
}
