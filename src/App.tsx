import { Activity, Bot, Flame, PackageCheck } from 'lucide-react';
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AgentTraceTab } from './components/AgentTraceTab';
import { ChaosSimulatorTab } from './components/ChaosSimulatorTab';
import { CreateShipmentModal } from './components/CreateShipmentModal';
import { InventoryPredictorTab } from './components/InventoryPredictorTab';
import { TelemetryRiskTab } from './components/TelemetryRiskTab';
import { TopKpiHeader } from './components/TopKpiHeader';
import { runAutonomousAgentMitigation } from './lib/agentEngine';
import {
  CloudSyncInfo,
  fetchRestockRecommendationsFromSupabase,
  fetchWarehouseInventoryFromSupabase,
  getCloudSyncInfo,
  persistAgentActionToSupabase,
  persistRestockRecommendationToSupabase,
  persistTelemetryToSupabase,
  subscribeCloudSyncStatus,
  syncWarehouseInventoryToSupabase,
  upsertBranchesToSupabase,
  upsertShipmentsToSupabase,
  verifySupabaseConnection,
} from './lib/integrations';
import {
  createInitialWarehouseInventory,
  evaluateBranchPrediction,
  runAutoRestockDispatch,
} from './lib/inventoryEngine';
import { evaluateShipmentRisk } from './lib/mlRiskEngine';
import {
  createInitialBranches,
  createInitialShipments,
  fetchOsrmDrivingRoute,
  interpolateAlongRoute,
} from './lib/mockData';
import { computeFleetPacketIntegrity, processNetworkTick } from './lib/networkEngine';
import {
  AgentAction,
  Branch,
  RestockRecommendation,
  Shipment,
  ShipmentStatus,
  TelemetryHistoryPoint,
  TelemetryPacket,
  ThemeMode,
  WarehouseInventoryRecord,
} from './lib/types';

// Lazy-loaded client-only Leaflet map prevents SSR hydration mismatches
const LazySupplyChainMap = React.lazy(() => import('./components/SupplyChainMap'));

type SidebarTab = 'telemetry' | 'agent' | 'chaos' | 'inventory';

const THEME_STORAGE_KEY = 'paper_sentry_theme';

function getInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Ignore storage access restrictions
  }
  return 'dark';
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [branches, setBranches] = useState<Branch[]>(() => createInitialBranches());
  const [shipments, setShipments] = useState<Shipment[]>(() => createInitialShipments());
  const [selectedShipmentId, setSelectedShipmentId] = useState<string>('trk100');
  const [activeTab, setActiveTab] = useState<SidebarTab>('telemetry');
  const [agentActions, setAgentActions] = useState<AgentAction[]>([]);
  const [isStreaming, setIsStreaming] = useState<boolean>(true);
  const [autoHealEnabled, setAutoHealEnabled] = useState<boolean>(true);
  const [cloudSync, setCloudSync] = useState<CloudSyncInfo>(() => getCloudSyncInfo());
  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);
  const [nextShipmentNumber, setNextShipmentNumber] = useState<number>(105);

  // Checkpoint 2: Warehouse Inventory Predictor state
  const [warehouseInventory, setWarehouseInventory] = useState<WarehouseInventoryRecord[]>(() =>
    createInitialWarehouseInventory(createInitialBranches())
  );
  const [selectedBranchId, setSelectedBranchId] = useState<string>('BLR');
  const [demandSurgePct, setDemandSurgePct] = useState<number>(0);
  const [leadTimeDaysOverride, setLeadTimeDaysOverride] = useState<number | null>(null);
  const [inventorySyncSource, setInventorySyncSource] = useState<'supabase' | 'local'>('local');
  const [inventorySyncNote, setInventorySyncNote] = useState<string | undefined>(undefined);
  const [restockLogs, setRestockLogs] = useState<RestockRecommendation[]>([]);

  // Sync Tailwind dark class + persist chosen theme in localStorage
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage access restrictions
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const branchesRef = useRef(branches);
  branchesRef.current = branches;

  const shipmentsRef = useRef(shipments);
  shipmentsRef.current = shipments;

  const warehouseInventoryRef = useRef(warehouseInventory);
  warehouseInventoryRef.current = warehouseInventory;

  const initialBootstrapDoneRef = useRef(false);
  const [selfHealingCooldownActive, setSelfHealingCooldownActive] = useState<boolean>(false);
  const selfHealingBadgeTimerRef = useRef<number | null>(null);

  const hydrateFleetOsrmRoutes = useCallback(async (targetShipments: Shipment[]) => {
    const resolvedRoutes = await Promise.all(
      targetShipments.map(async (s) => {
        const start = s.plannedRoute[0];
        const end = s.plannedRoute[s.plannedRoute.length - 1];
        if (!start || !end) return { id: s.id, route: null };
        const osrmRoute = await fetchOsrmDrivingRoute(start, end);
        return { id: s.id, route: osrmRoute };
      })
    );

    const routeById = new Map(
      resolvedRoutes.filter((r) => r.route && r.route.length > 1).map((r) => [r.id, r.route!])
    );
    if (routeById.size === 0) return;

    setShipments((prev) =>
      prev.map((s) => {
        const osrmRoute = routeById.get(s.id);
        if (!osrmRoute) return s;
        const pos = interpolateAlongRoute(
          s.reroutedByAgent && s.alternateRoute ? s.alternateRoute : osrmRoute,
          s.routeProgress
        );
        return {
          ...s,
          plannedRoute: osrmRoute,
          lat: s.reroutedByAgent ? s.lat : pos.lat,
          lng: s.reroutedByAgent ? s.lng : pos.lng,
          headingDeg: s.reroutedByAgent ? s.headingDeg : pos.headingDeg,
        };
      })
    );
  }, []);

  const syncAllEntitiesToSupabase = useCallback(
    async (options: { forceInventoryUpsert?: boolean } = {}) => {
      const currentBranches = branchesRef.current;
      const currentInventory = warehouseInventoryRef.current;
      const currentShipments = shipmentsRef.current;

      const [invResult, recs] = await Promise.all([
        fetchWarehouseInventoryFromSupabase(currentInventory, {
          forceUpsert: options.forceInventoryUpsert,
        }),
        fetchRestockRecommendationsFromSupabase(),
      ]);

      setWarehouseInventory(invResult.records);
      setInventorySyncSource(invResult.source);
      setInventorySyncNote(invResult.note);

      const syncedBranches = currentBranches.map((b) => {
        const match = invResult.records.find((r) => r.branch_id === b.id);
        return match ? { ...b, inventoryReams: match.current_reams } : b;
      });
      setBranches(syncedBranches);

      // Must await parent `branches` before child `shipments` to satisfy shipments_origin_branch_fkey
      await upsertBranchesToSupabase(syncedBranches, invResult.records);
      await upsertShipmentsToSupabase(currentShipments, { branches: syncedBranches });

      if (recs.length > 0) {
        setRestockLogs(recs);
      }
    },
    []
  );

  // On app load: verify Supabase across all 6 tables, hydrate OSRM Indian highway geometry, and sync parent->child
  useEffect(() => {
    const unsubscribe = subscribeCloudSyncStatus(setCloudSync);
    void hydrateFleetOsrmRoutes(shipmentsRef.current);
    void (async () => {
      await verifySupabaseConnection();
      await syncAllEntitiesToSupabase({ forceInventoryUpsert: false });
      initialBootstrapDoneRef.current = true;
    })();
    return unsubscribe;
  }, [syncAllEntitiesToSupabase, hydrateFleetOsrmRoutes]);

  const autoHealTimerRef = useRef<Map<string, number>>(new Map());

  // Execute Autonomous Agentic AI Mitigation for a shipment
  const executeMitigation = useCallback((shipmentId: string, triggerReason: string) => {
    const currentShipments = shipmentsRef.current;
    const target = currentShipments.find((s) => s.id === shipmentId);
    if (!target) return;

    const outcome = runAutonomousAgentMitigation(
      target,
      branchesRef.current,
      triggerReason,
      'LOCAL_AUTONOMOUS'
    );

    const updatedShipments = currentShipments.map((s) =>
      s.id === shipmentId ? outcome.updatedShipment : s
    );

    const nextInventory = warehouseInventoryRef.current.map((rec) => {
      const updatedBranch = outcome.updatedBranches.find((b) => b.id === rec.branch_id);
      return updatedBranch
        ? {
            ...rec,
            current_reams: updatedBranch.inventoryReams,
            last_synced_at: new Date().toISOString(),
          }
        : rec;
    });

    setBranches(outcome.updatedBranches);
    setWarehouseInventory(nextInventory);
    setShipments(updatedShipments);
    setAgentActions((prev) => [outcome.action, ...prev]);

    // Trigger short active-mitigation window so SELF-HEALING transitions back to green LIVE TELEMETRY once stabilized
    setSelfHealingCooldownActive(true);
    if (selfHealingBadgeTimerRef.current !== null) {
      window.clearTimeout(selfHealingBadgeTimerRef.current);
    }
    selfHealingBadgeTimerRef.current = window.setTimeout(() => {
      selfHealingBadgeTimerRef.current = null;
      setSelfHealingCooldownActive(false);
    }, 3500);

    // Asynchronously upgrade alternate & backup dispatch polylines with real OSRM road geometry
    const altPoints = outcome.updatedShipment.alternateRoute;
    const backupRoute = outcome.updatedShipment.backupDispatchRoute;
    if (altPoints && altPoints.length >= 2) {
      const altStart = altPoints[0];
      const altEnd = altPoints[altPoints.length - 1];
      void (async () => {
        const [osrmAlt, osrmBackup] = await Promise.all([
          fetchOsrmDrivingRoute(altStart, altEnd),
          backupRoute && backupRoute.waypoints.length >= 2
            ? fetchOsrmDrivingRoute(
                backupRoute.waypoints[0],
                backupRoute.waypoints[backupRoute.waypoints.length - 1]
              )
            : Promise.resolve(null),
        ]);

        if (!osrmAlt && !osrmBackup) return;
        setShipments((prev) =>
          prev.map((s) => {
            if (s.id !== shipmentId || !s.reroutedByAgent) return s;
            const nextAlt = osrmAlt ?? s.alternateRoute;
            const nextPos = nextAlt ? interpolateAlongRoute(nextAlt, s.routeProgress) : null;
            return {
              ...s,
              alternateRoute: nextAlt,
              lat: nextPos ? nextPos.lat : s.lat,
              lng: nextPos ? nextPos.lng : s.lng,
              headingDeg: nextPos ? nextPos.headingDeg : s.headingDeg,
              backupDispatchRoute:
                s.backupDispatchRoute && osrmBackup
                  ? { ...s.backupDispatchRoute, waypoints: osrmBackup }
                  : s.backupDispatchRoute,
            };
          })
        );
      })();
    }

    void (async () => {
      await syncWarehouseInventoryToSupabase(nextInventory);
      await upsertBranchesToSupabase(outcome.updatedBranches, nextInventory);
      await upsertShipmentsToSupabase(updatedShipments, { branches: outcome.updatedBranches });
      await persistAgentActionToSupabase(outcome.action);
    })();
  }, []);

  // Main real-time Telemetry + Network + ML Risk loop (1.4s tick)
  useEffect(() => {
    if (!isStreaming) return;

    const intervalId = window.setInterval(() => {
      const now = new Date();
      const timeLabel = now.toLocaleTimeString('en-IN', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      const packetsToPersist: TelemetryPacket[] = [];
      const nextShipments = shipmentsRef.current.map((s) => {
        const activeRoute =
          s.reroutedByAgent && s.alternateRoute ? s.alternateRoute : s.plannedRoute;

        // Compute next speed (km/h) & movement step
        const speedJitter = (Math.random() - 0.5) * 3.8;
        const nextSpeed = s.breakdownActive
          ? 0
          : Math.max(48, Math.min(78, Math.round((s.targetSpeed + speedJitter) * 10) / 10));

        const progressStep = s.breakdownActive ? 0 : 0.0085 * (nextSpeed / 64);
        let nextProgress = s.routeProgress + progressStep;
        let clearedAlternate = false;

        if (nextProgress >= 0.99) {
          nextProgress = 0.03;
          clearedAlternate = true;
        }

        const routeForPos = clearedAlternate ? s.plannedRoute : activeRoute;
        const pos = interpolateAlongRoute(routeForPos, nextProgress);
        const nextTemp = Math.max(
          19.0,
          Math.min(31.0, Math.round((s.cargo_temp + (Math.random() - 0.5) * 0.3) * 10) / 10)
        );

        // 1. Network Engine tick (handles dead-zone packet loss & burst reconciliation)
        const decrementedDeadZone = Math.max(0, s.deadZoneTicksRemaining - 1);
        const netResult = processNetworkTick(
          { ...s, deadZoneTicksRemaining: decrementedDeadZone },
          pos.lat,
          pos.lng,
          nextSpeed,
          nextTemp
        );

        // Reconstruct history points (burst-insert reconciled buffered packets if reconnected!)
        let nextHistory: TelemetryHistoryPoint[] = [...s.history];
        if (netResult.reconciledCount > 0 && s.bufferedPackets.length > 0) {
          for (const bp of s.bufferedPackets) {
            nextHistory.push({
              time: new Date(bp.timestamp).toLocaleTimeString('en-IN', {
                hour12: false,
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              }),
              seq: bp.packet_seq,
              speed: bp.speed,
              riskScore: s.delayRiskScore,
              cargoTemp: bp.cargo_temp,
              packetLoss: true,
            });
          }
        }

        // 2. Data Science ML Risk Engine evaluation
        const riskEval = evaluateShipmentRisk({
          lat: pos.lat,
          lng: pos.lng,
          speed: nextSpeed,
          nominalSpeed: s.targetSpeed,
          plannedRoute: s.plannedRoute,
          activeRoute: routeForPos,
          routeProgress: nextProgress,
          history: nextHistory,
          networkStatus: netResult.networkStatus,
          bufferedCount: netResult.bufferedPackets.length,
          breakdownActive: s.breakdownActive,
          reroutedByAgent: clearedAlternate ? false : s.reroutedByAgent,
        });

        const geofenceStatus =
          riskEval.anomaly === 'ROUTE_DEVIATION'
            ? 'DEVIATION'
            : riskEval.anomaly === 'BREAKDOWN'
              ? 'ALERT'
              : s.reroutedByAgent
                ? 'REROUTED'
                : 'SAFE';

        // Persist packet event to Supabase (including PACKET_LOSS ticks and RECONCILED bursts)
        if (netResult.reconciledCount > 0 && s.bufferedPackets.length > 0) {
          for (const bp of s.bufferedPackets) {
            packetsToPersist.push({
              ...bp,
              network_status: 'RECONCILED',
              risk_score: riskEval.delayRiskScore,
              geofence_status: geofenceStatus,
            });
          }
        }
        packetsToPersist.push({
          ...(netResult.packet ?? {
            shipmentId: s.id,
            packet_seq: netResult.newPacketSeq,
            network_status: netResult.networkStatus,
            lat: pos.lat,
            lng: pos.lng,
            speed: nextSpeed,
            cargo_temp: nextTemp,
            timestamp: now.toISOString(),
          }),
          risk_score: riskEval.delayRiskScore,
          geofence_status: geofenceStatus,
        });

        nextHistory.push({
          time: timeLabel,
          seq: netResult.newPacketSeq,
          speed: nextSpeed,
          riskScore: riskEval.delayRiskScore,
          cargoTemp: nextTemp,
          packetLoss: netResult.sequenceGapDetected,
        });
        if (nextHistory.length > 24) {
          nextHistory = nextHistory.slice(-24);
        }

        const nextStatus: ShipmentStatus = s.breakdownActive
          ? 'DELAYED'
          : netResult.networkStatus === 'PACKET_LOSS'
            ? 'DEAD_ZONE'
            : clearedAlternate
              ? 'IN_TRANSIT'
              : s.reroutedByAgent
                ? 'REROUTED'
                : 'IN_TRANSIT';

        return {
          ...s,
          lat: pos.lat,
          lng: pos.lng,
          headingDeg: pos.headingDeg,
          routeProgress: nextProgress,
          speed: nextSpeed,
          cargo_temp: nextTemp,
          packet_seq: netResult.newPacketSeq,
          expected_seq: netResult.newExpectedSeq,
          network_status: netResult.networkStatus,
          droppedPacketsCount: s.droppedPacketsCount + netResult.droppedPacketsDelta,
          totalPacketsExpected: s.totalPacketsExpected + 1,
          bufferedPackets: netResult.bufferedPackets,
          deadZoneTicksRemaining: decrementedDeadZone,
          delayRiskScore: riskEval.delayRiskScore,
          anomaly: riskEval.anomaly,
          riskBreakdown: riskEval.breakdown,
          status: nextStatus,
          reroutedByAgent: clearedAlternate ? false : s.reroutedByAgent,
          alternateRoute: clearedAlternate ? undefined : s.alternateRoute,
          backupDispatchRoute: clearedAlternate ? undefined : s.backupDispatchRoute,
          history: nextHistory,
          lastUpdated: now.toISOString(),
        };
      });

      setShipments(nextShipments);
      if (initialBootstrapDoneRef.current) {
        void persistTelemetryToSupabase(packetsToPersist);
        void upsertShipmentsToSupabase(nextShipments, {
          isBackgroundTick: true,
          branches: branchesRef.current,
        });
      }
    }, 1400);

    return () => window.clearInterval(intervalId);
  }, [isStreaming]);

  // Autonomous Agent Watcher: auto-triggers 03. Autonomous Reroute & Dispatch
  // whenever Risk > 70%, Breakdown, or Highway Dead Zone (PACKET_LOSS) fires
  useEffect(() => {
    if (!autoHealEnabled) return;

    for (const s of shipments) {
      const needsHeal =
        (s.delayRiskScore > 70 ||
          s.breakdownActive ||
          s.network_status === 'PACKET_LOSS' ||
          s.deadZoneTicksRemaining > 0) &&
        !s.reroutedByAgent &&
        !autoHealTimerRef.current.has(s.id);

      if (needsHeal) {
        const triggerReason =
          s.network_status === 'PACKET_LOSS' || s.deadZoneTicksRemaining > 0
            ? `Network Anomaly: Highway Dead Zone (${s.anomaly} · Seq #${s.packet_seq})`
            : `ML Delay Risk exceeded 70% threshold (${s.anomaly} · ${s.delayRiskScore}%)`;

        const timer = window.setTimeout(() => {
          autoHealTimerRef.current.delete(s.id);
          executeMitigation(s.id, triggerReason);
        }, 1800);
        autoHealTimerRef.current.set(s.id, timer);
      }
    }
  }, [shipments, autoHealEnabled, executeMitigation]);

  // Clean up any pending auto-heal or badge cooldown timers on unmount
  useEffect(() => {
    const timers = autoHealTimerRef.current;
    return () => {
      for (const t of timers.values()) {
        window.clearTimeout(t);
      }
      timers.clear();
      if (selfHealingBadgeTimerRef.current !== null) {
        window.clearTimeout(selfHealingBadgeTimerRef.current);
        selfHealingBadgeTimerRef.current = null;
      }
    };
  }, []);

  // Chaos Handlers (each fires immediate Supabase sync for real-time auditability)
  const handleSimulateDeadZone = useCallback((shipmentId: string) => {
    const target = shipmentsRef.current.find((s) => s.id === shipmentId);
    if (target) {
      void persistTelemetryToSupabase({
        shipmentId: target.id,
        packet_seq: target.packet_seq + 1,
        network_status: 'PACKET_LOSS',
        lat: target.lat,
        lng: target.lng,
        speed: target.speed,
        cargo_temp: target.cargo_temp,
        timestamp: new Date().toISOString(),
      });
    }

    const nextShipments: Shipment[] = shipmentsRef.current.map((s) =>
      s.id === shipmentId
        ? {
            ...s,
            packet_seq: s.packet_seq + 1,
            deadZoneTicksRemaining: 6,
            network_status: 'PACKET_LOSS',
            anomaly: 'PACKET_LOSS',
            status: 'DEAD_ZONE',
            reroutedByAgent: false,
          }
        : s
    );
    setShipments(nextShipments);
    void upsertShipmentsToSupabase(nextShipments);
  }, []);

  const handleForceReconnect = useCallback((shipmentId: string) => {
    const target = shipmentsRef.current.find((s) => s.id === shipmentId);
    if (target) {
      const burstRows: TelemetryPacket[] = target.bufferedPackets.map((bp) => ({
        ...bp,
        network_status: 'RECONCILED',
      }));
      burstRows.push({
        shipmentId: target.id,
        packet_seq: target.packet_seq + 1,
        network_status: 'RECONCILED',
        lat: target.lat,
        lng: target.lng,
        speed: target.speed,
        cargo_temp: target.cargo_temp,
        timestamp: new Date().toISOString(),
      });
      void persistTelemetryToSupabase(burstRows);
    }

    const nextShipments: Shipment[] = shipmentsRef.current.map((s) =>
      s.id === shipmentId
        ? {
            ...s,
            packet_seq: s.packet_seq + 1,
            expected_seq: s.packet_seq + 1,
            bufferedPackets: [],
            network_status: 'RECONCILED',
            anomaly: s.breakdownActive ? 'BREAKDOWN' : 'NORMAL',
            status: s.breakdownActive ? 'DELAYED' : s.reroutedByAgent ? 'REROUTED' : 'IN_TRANSIT',
            deadZoneTicksRemaining: 0,
          }
        : s
    );
    setShipments(nextShipments);
    void upsertShipmentsToSupabase(nextShipments);
  }, []);

  const handleSimulateBreakdown = useCallback((shipmentId: string) => {
    const target = shipmentsRef.current.find((s) => s.id === shipmentId);
    if (target) {
      void persistTelemetryToSupabase({
        shipmentId: target.id,
        packet_seq: target.packet_seq + 1,
        network_status: target.network_status,
        lat: target.lat,
        lng: target.lng,
        speed: 0,
        cargo_temp: target.cargo_temp,
        timestamp: new Date().toISOString(),
      });
    }

    const nextShipments: Shipment[] = shipmentsRef.current.map((s) => {
      if (s.id !== shipmentId) return s;

      const riskEval = evaluateShipmentRisk({
        lat: s.lat,
        lng: s.lng,
        speed: 0,
        nominalSpeed: s.targetSpeed,
        plannedRoute: s.plannedRoute,
        activeRoute: s.reroutedByAgent && s.alternateRoute ? s.alternateRoute : s.plannedRoute,
        routeProgress: s.routeProgress,
        history: s.history,
        networkStatus: s.network_status,
        bufferedCount: s.bufferedPackets.length,
        breakdownActive: true,
        reroutedByAgent: false,
      });

      const nextHistory = [
        ...s.history.slice(-23),
        {
          time: new Date().toLocaleTimeString('en-IN', {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
          seq: s.packet_seq + 1,
          speed: 0,
          riskScore: riskEval.delayRiskScore,
          cargoTemp: s.cargo_temp,
          packetLoss: false,
        },
      ];

      return {
        ...s,
        packet_seq: s.packet_seq + 1,
        expected_seq: s.packet_seq + 1,
        speed: 0,
        breakdownActive: true,
        reroutedByAgent: false,
        status: 'DELAYED',
        anomaly: 'BREAKDOWN',
        delayRiskScore: riskEval.delayRiskScore,
        riskBreakdown: riskEval.breakdown,
        history: nextHistory,
      };
    });
    setShipments(nextShipments);
    void upsertShipmentsToSupabase(nextShipments);
  }, []);

  const handleTriggerAutonomousReroute = useCallback(
    (shipmentId: string) => {
      const pending = autoHealTimerRef.current.get(shipmentId);
      if (pending) {
        window.clearTimeout(pending);
        autoHealTimerRef.current.delete(shipmentId);
      }
      executeMitigation(shipmentId, 'Manual Judge Dispatch / Executive Override');
      setActiveTab('agent');
    },
    [executeMitigation]
  );

  const handleCreateShipment = useCallback((newShipment: Shipment) => {
    const nextShipments = [...shipmentsRef.current, newShipment];
    const nextBranches = branchesRef.current.map((b) =>
      b.id === newShipment.originBranchId
        ? {
            ...b,
            inventoryReams: Math.max(0, b.inventoryReams - newShipment.reamsCount),
          }
        : b
    );

    const nextInventory = warehouseInventoryRef.current.map((rec) =>
      rec.branch_id === newShipment.originBranchId
        ? {
            ...rec,
            current_reams: Math.max(0, rec.current_reams - newShipment.reamsCount),
            last_synced_at: new Date().toISOString(),
          }
        : rec
    );

    setShipments(nextShipments);
    setBranches(nextBranches);
    setWarehouseInventory(nextInventory);
    setNextShipmentNumber((n) => n + 1);
    setSelectedShipmentId(newShipment.id);
    setActiveTab('telemetry');

    // Hydrate newly dispatched shipment with real OSRM highway geometry
    void hydrateFleetOsrmRoutes([newShipment]);

    void (async () => {
      await upsertBranchesToSupabase(nextBranches, nextInventory);
      await syncWarehouseInventoryToSupabase(nextInventory);
      await upsertShipmentsToSupabase(nextShipments, { branches: nextBranches });
      await persistTelemetryToSupabase({
        shipmentId: newShipment.id,
        packet_seq: newShipment.packet_seq,
        network_status: newShipment.network_status,
        lat: newShipment.lat,
        lng: newShipment.lng,
        speed: newShipment.speed,
        cargo_temp: newShipment.cargo_temp,
        timestamp: newShipment.lastUpdated,
        risk_score: newShipment.delayRiskScore,
        geofence_status: 'SAFE',
      });
    })();
  }, [hydrateFleetOsrmRoutes]);

  const handleResetSimulation = useCallback(() => {
    for (const t of autoHealTimerRef.current.values()) {
      window.clearTimeout(t);
    }
    autoHealTimerRef.current.clear();

    const freshBranches = createInitialBranches();
    const freshShipments = createInitialShipments();
    const freshInventory = createInitialWarehouseInventory(freshBranches);
    setBranches(freshBranches);
    setWarehouseInventory(freshInventory);
    setRestockLogs([]);
    setShipments(freshShipments);
    setAgentActions([]);
    setSelectedShipmentId('trk100');
    setSelectedBranchId('BLR');
    setDemandSurgePct(0);
    setLeadTimeDaysOverride(null);
    setNextShipmentNumber(105);
    setIsStreaming(true);
    if (selfHealingBadgeTimerRef.current !== null) {
      window.clearTimeout(selfHealingBadgeTimerRef.current);
      selfHealingBadgeTimerRef.current = null;
    }
    setSelfHealingCooldownActive(false);

    void hydrateFleetOsrmRoutes(freshShipments);

    void (async () => {
      await upsertBranchesToSupabase(freshBranches, freshInventory);
      await upsertShipmentsToSupabase(freshShipments, { branches: freshBranches });
      await syncWarehouseInventoryToSupabase(freshInventory);
    })();
  }, [hydrateFleetOsrmRoutes]);

  // Derived KPI metrics
  const selectedShipment = useMemo(
    () => shipments.find((s) => s.id === selectedShipmentId) ?? shipments[0],
    [shipments, selectedShipmentId]
  );

  const packetIntegrity = useMemo(
    () => computeFleetPacketIntegrity(shipments),
    [shipments]
  );

  const avgRiskScore = useMemo(() => {
    if (shipments.length === 0) return 0;
    const sum = shipments.reduce((acc, s) => acc + s.delayRiskScore, 0);
    return Math.round(sum / shipments.length);
  }, [shipments]);

  const selfHealingActive = useMemo(
    () =>
      selfHealingCooldownActive ||
      shipments.some(
        (s) =>
          s.breakdownActive ||
          s.network_status === 'PACKET_LOSS' ||
          s.delayRiskScore >= 40
      ),
    [shipments, selfHealingCooldownActive]
  );

  // Checkpoint 2: Live Data Science inventory predictions coupled with What-If sliders & CP1 shipments
  const branchPredictions = useMemo(
    () =>
      warehouseInventory.map((rec) =>
        evaluateBranchPrediction(rec, shipments, {
          demandSurgePct,
          leadTimeDays: leadTimeDaysOverride ?? undefined,
        })
      ),
    [warehouseInventory, shipments, demandSurgePct, leadTimeDaysOverride]
  );

  const criticalBranchesCount = useMemo(
    () => branchPredictions.filter((p) => p.stockoutRiskPct >= 70).length,
    [branchPredictions]
  );

  const handleAutoRestockDispatch = useCallback(
    (branchId: string) => {
      const targetMetrics = branchPredictions.find((p) => p.branchId === branchId);
      if (!targetMetrics) return;

      const outcome = runAutoRestockDispatch(targetMetrics, warehouseInventory, branches);
      setWarehouseInventory(outcome.updatedInventory);
      setBranches(outcome.updatedBranches);
      setRestockLogs((prev) => [outcome.recommendation, ...prev]);
      setAgentActions((prev) => [outcome.agentAction, ...prev]);

      void upsertBranchesToSupabase(outcome.updatedBranches, outcome.updatedInventory);
      void syncWarehouseInventoryToSupabase(outcome.updatedInventory);
      void persistRestockRecommendationToSupabase(outcome.recommendation);
      void persistAgentActionToSupabase(outcome.agentAction);
    },
    [branchPredictions, warehouseInventory, branches]
  );

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-slate-50 dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 lg:overflow-hidden">
      <TopKpiHeader
        shipments={shipments}
        packetIntegrity={packetIntegrity}
        avgRiskScore={avgRiskScore}
        aiActionsCount={agentActions.length}
        isStreaming={isStreaming}
        onToggleStreaming={() => setIsStreaming((v) => !v)}
        selfHealingActive={selfHealingActive}
        cloudSync={cloudSync}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenCreateShipment={() => setIsCreateModalOpen(true)}
        onRetryCloudSync={() => {
          void (async () => {
            await verifySupabaseConnection();
            await syncAllEntitiesToSupabase({ forceInventoryUpsert: true });
          })();
        }}
      />

      {/* Split Workspace: 65% Interactive Map | 35% Command Sidebar */}
      <main className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Center Stage (65% width on desktop) */}
        <section
          aria-label="Live India Supply Chain Map"
          className="w-full lg:w-[65%] h-[55vh] lg:h-full border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 relative"
        >
          <Suspense
            fallback={
              <div className="h-full w-full flex items-center justify-center bg-slate-100 dark:bg-[#0B1220] text-xs font-mono text-slate-500 dark:text-slate-400">
                Initializing Leaflet spatial viewport...
              </div>
            }
          >
            <LazySupplyChainMap
              branches={branches}
              shipments={shipments}
              selectedShipmentId={selectedShipment.id}
              onSelectShipment={(id) => setSelectedShipmentId(id)}
              theme={theme}
            />
          </Suspense>
        </section>

        {/* Right Command Sidebar (35% width on desktop) */}
        <aside
          aria-label="Telemetry, Agent Trace, Chaos Controls, and Inventory Predictor"
          className="w-full lg:w-[35%] flex flex-col min-h-0 bg-slate-50 dark:bg-[#0D1422]"
        >
          {/* 4-Tab Segmented Navigation */}
          <div className="shrink-0 flex items-stretch border-b border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#090E1A] overflow-x-auto sentry-scroll">
            <button
              type="button"
              onClick={() => setActiveTab('telemetry')}
              className={`flex-1 min-w-fit flex items-center justify-center gap-1.5 px-2.5 py-2.5 text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'telemetry'
                  ? 'border-amber-500 dark:border-amber-400 text-slate-900 dark:text-slate-50 bg-slate-50 dark:bg-[#0D1422]'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Activity className="h-3.5 w-3.5 shrink-0" />
              <span>Telemetry & Risk</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('agent')}
              className={`flex-1 min-w-fit flex items-center justify-center gap-1.5 px-2.5 py-2.5 text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'agent'
                  ? 'border-amber-500 dark:border-amber-400 text-slate-900 dark:text-slate-50 bg-slate-50 dark:bg-[#0D1422]'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Bot className="h-3.5 w-3.5 shrink-0" />
              <span>Agent Trace</span>
              {agentActions.length > 0 && (
                <span className="font-mono text-[10px] text-amber-600 dark:text-amber-400 tabular-nums">
                  ({agentActions.length})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('chaos')}
              className={`flex-1 min-w-fit flex items-center justify-center gap-1.5 px-2.5 py-2.5 text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'chaos'
                  ? 'border-amber-500 dark:border-amber-400 text-slate-900 dark:text-slate-50 bg-slate-50 dark:bg-[#0D1422]'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Flame className="h-3.5 w-3.5 shrink-0" />
              <span>Chaos Simulator</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('inventory')}
              className={`flex-1 min-w-fit flex items-center justify-center gap-1.5 px-2.5 py-2.5 text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'inventory'
                  ? 'border-amber-500 dark:border-amber-400 text-slate-900 dark:text-slate-50 bg-slate-50 dark:bg-[#0D1422]'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <PackageCheck className="h-3.5 w-3.5 shrink-0" />
              <span>Inventory Predictor</span>
              {criticalBranchesCount > 0 && (
                <span className="font-mono text-[10px] text-red-600 dark:text-red-400 tabular-nums">
                  ({criticalBranchesCount})
                </span>
              )}
            </button>
          </div>

          {/* Scrollable Tab Body */}
          <div className="flex-1 overflow-y-auto sentry-scroll p-4">
            {activeTab === 'telemetry' && (
              <TelemetryRiskTab
                shipments={shipments}
                selectedShipment={selectedShipment}
                onSelectShipment={setSelectedShipmentId}
                theme={theme}
              />
            )}

            {activeTab === 'agent' && (
              <AgentTraceTab
                actions={agentActions}
                onClearActions={() => setAgentActions([])}
                onSelectShipment={(id) => {
                  if (id.endsWith('-INV')) {
                    setSelectedBranchId(id.replace('-INV', ''));
                    setActiveTab('inventory');
                  } else {
                    setSelectedShipmentId(id);
                    setActiveTab('telemetry');
                  }
                }}
              />
            )}

            {activeTab === 'chaos' && (
              <ChaosSimulatorTab
                shipments={shipments}
                selectedShipment={selectedShipment}
                onSelectShipment={setSelectedShipmentId}
                autoHealEnabled={autoHealEnabled}
                onToggleAutoHeal={() => setAutoHealEnabled((v) => !v)}
                onSimulateDeadZone={handleSimulateDeadZone}
                onForceReconnect={handleForceReconnect}
                onSimulateBreakdown={handleSimulateBreakdown}
                onTriggerAutonomousReroute={handleTriggerAutonomousReroute}
                onResetSimulation={handleResetSimulation}
              />
            )}

            {activeTab === 'inventory' && (
              <InventoryPredictorTab
                predictions={branchPredictions}
                selectedBranchId={selectedBranchId}
                onSelectBranch={(branchId) => {
                  setSelectedBranchId(branchId);
                }}
                demandSurgePct={demandSurgePct}
                onChangeDemandSurge={setDemandSurgePct}
                leadTimeDaysOverride={leadTimeDaysOverride}
                onChangeLeadTimeDays={setLeadTimeDaysOverride}
                inventorySyncSource={inventorySyncSource}
                inventorySyncNote={inventorySyncNote}
                restockLogs={restockLogs}
                onAutoRestockDispatch={handleAutoRestockDispatch}
                onRefreshInventory={() => {
                  void (async () => {
                    await verifySupabaseConnection();
                    await syncAllEntitiesToSupabase({ forceInventoryUpsert: true });
                  })();
                }}
                onInspectShipment={(shipmentId) => {
                  setSelectedShipmentId(shipmentId);
                  setActiveTab('telemetry');
                }}
                onOpenAgentTrace={() => setActiveTab('agent')}
                theme={theme}
              />
            )}
          </div>
        </aside>
      </main>

      <CreateShipmentModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        branches={branches}
        nextNumericId={nextShipmentNumber}
        onCreateShipment={handleCreateShipment}
      />
    </div>
  );
}
