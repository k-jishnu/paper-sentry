import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  AgentAction,
  Branch,
  IntegrationConfig,
  RestockRecommendation,
  Shipment,
  TelemetryPacket,
  WarehouseInventoryRecord,
} from './types';

/**
 * Real Supabase JS Client & Gemini API Integration Hooks.
 * Aligns strictly with the 6 live Supabase tables:
 *  - branches: code, name, lat, lng, paper_inventory, daily_burn_rate, reorder_point, standby_trucks
 *  - shipments: id, truck_code, driver_name, origin_branch, dest_branch, sku, cargo_reams, status,
 *               current_lat, current_lng, speed, cargo_temp, eta_minutes, risk_score, packet_seq
 *  - warehouse_inventory: branch_code, sku, current_reams, daily_burn_rate, reorder_point, unit_cost
 *  - restock_recommendations: branch_code, sku, predicted_days_left, recommended_qty, status, reasoning
 *  - telemetry_packets: shipment_id, packet_seq, network_status, lat, lng, speed, cargo_temp, geofence_status, risk_score, recorded_at
 *  - agent_actions: shipment_id, trigger_reason, reasoning_trace, tool_called, action_payload, status
 */

export type CloudSyncStatus = 'local' | 'syncing' | 'synced' | 'error';

export interface CloudSyncInfo {
  status: CloudSyncStatus;
  lastError: string | null;
  lastSyncedAt: string | null;
}

const BRANCH_DEFAULT_SKU: Record<string, string> = {
  BLR: 'JK Copier A4 75gsm',
  MUM: 'BILT Royal Bond A4 80gsm',
  DEL: 'TNPL Recycled Copy 70gsm',
  HYD: 'JK Cedar Executive 90gsm',
  CCU: 'Trident Spectra Glossy Stock',
};

type EnvRecord = Record<string, string | undefined>;

function getEnv(): EnvRecord {
  return (import.meta as unknown as { env?: EnvRecord }).env ?? {};
}

function getSupabaseCredentials(): { url: string; key: string } | null {
  const env = getEnv();
  const url =
    env.VITE_SUPABASE_URL ||
    env.NEXT_PUBLIC_SUPABASE_URL ||
    '';
  const key =
    env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    env.VITE_SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    '';

  if (!url || !key) {
    return null;
  }
  return { url, key };
}

let cachedSupabaseClient: SupabaseClient | null = null;
let cachedCredKey = '';

export function getSupabaseClient(): SupabaseClient | null {
  const creds = getSupabaseCredentials();
  if (!creds) return null;

  const signature = `${creds.url}::${creds.key}`;
  if (!cachedSupabaseClient || cachedCredKey !== signature) {
    cachedSupabaseClient = createClient(creds.url, creds.key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedCredKey = signature;
  }
  return cachedSupabaseClient;
}

// Pub/Sub for header Cloud Sync status badge
let currentSyncInfo: CloudSyncInfo = {
  status: getSupabaseCredentials() ? 'syncing' : 'local',
  lastError: null,
  lastSyncedAt: null,
};

const listeners = new Set<(info: CloudSyncInfo) => void>();

function updateSyncInfo(next: CloudSyncInfo) {
  currentSyncInfo = next;
  for (const listener of listeners) {
    listener(currentSyncInfo);
  }
}

export function getCloudSyncInfo(): CloudSyncInfo {
  return currentSyncInfo;
}

export function subscribeCloudSyncStatus(
  listener: (info: CloudSyncInfo) => void
): () => void {
  listeners.add(listener);
  listener(currentSyncInfo);
  return () => {
    listeners.delete(listener);
  };
}

export function getIntegrationConfig(): IntegrationConfig {
  const env = getEnv();
  return {
    supabaseConfigured: Boolean(getSupabaseCredentials()),
    geminiConfigured: Boolean(env.VITE_GEMINI_ENDPOINT),
  };
}

// Halts 1.4s background tick flooding on 42501 or transient network outage; resets on manual actions & Sync
let telemetryTickHalted = false;
let shipmentTickHalted = false;
let telemetrySyncInFlight = false;
let shipmentSyncInFlight = false;
let branchSyncInFlight = false;
let networkBackoffUntil = 0;
let consecutiveNetworkFailures = 0;
const missingAnonGrants = new Set<string>();

function isPermissionDeniedError(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'code' in err &&
      (err as { code?: string }).code === '42501'
  );
}

function isNetworkFetchError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (!err) return false;
  if (err instanceof TypeError) return true;
  const msg =
    typeof err === 'string'
      ? err
      : typeof err === 'object' && 'message' in err
        ? String((err as { message?: unknown }).message ?? '')
        : '';
  const details =
    typeof err === 'object' && 'details' in err
      ? String((err as { details?: unknown }).details ?? '')
      : '';
  const combined = `${msg} ${details}`.toLowerCase();
  return (
    combined.includes('failed to fetch') ||
    combined.includes('networkerror') ||
    combined.includes('load failed') ||
    combined.includes('network request failed') ||
    combined.includes('err_network')
  );
}

function isInNetworkBackoff(isBackgroundTick = false): boolean {
  if (!isBackgroundTick) return false;
  return Date.now() < networkBackoffUntil;
}

function resetNetworkBackoff() {
  networkBackoffUntil = 0;
  consecutiveNetworkFailures = 0;
}

function recordNetworkBackoff(context: string) {
  const firstFailure = consecutiveNetworkFailures === 0;
  consecutiveNetworkFailures += 1;
  const delayMs = Math.min(60000, 12000 * Math.pow(2, Math.min(2, consecutiveNetworkFailures - 1)));
  networkBackoffUntil = Date.now() + delayMs;
  if (firstFailure) {
    console.warn(
      `[Supabase ${context}] Network unreachable (Failed to fetch). Continuing in local resilience mode and retrying in ${Math.round(delayMs / 1000)}s.`
    );
  }
  updateSyncInfo({
    status: 'local',
    lastError: 'Supabase network unreachable — running in local resilience mode (click to retry)',
    lastSyncedAt: currentSyncInfo.lastSyncedAt,
  });
}

function recordSyncedIfHealthy() {
  resetNetworkBackoff();
  if (missingAnonGrants.size > 0) {
    updateSyncInfo({
      status: 'error',
      lastError: `Run GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon; (${Array.from(missingAnonGrants).join(', ')})`,
      lastSyncedAt: currentSyncInfo.lastSyncedAt,
    });
    return;
  }

  updateSyncInfo({
    status: 'synced',
    lastError: null,
    lastSyncedAt: new Date().toISOString(),
  });
}

function handleTableError(table: string, operation: string, error: unknown) {
  if (isNetworkFetchError(error)) {
    recordNetworkBackoff(`${table} ${operation}`);
    return;
  }

  if (isPermissionDeniedError(error)) {
    const firstSeen = !missingAnonGrants.has(table);
    missingAnonGrants.add(table);
    if (firstSeen) {
      console.warn(
        `[Supabase ${table} ${operation}] Permission denied (42501) for anon role. Run in Supabase SQL Editor: GRANT SELECT, INSERT, UPDATE, DELETE ON public.${table} TO anon, authenticated;`,
        error
      );
    }
    recordSyncedIfHealthy();
    return;
  }

  const errObj = error as { code?: string; message?: string };
  console.error(`[Supabase ${table} ${operation} error]`, error);
  updateSyncInfo({
    status: 'error',
    lastError: `${errObj?.code ?? 'ERR'}: ${errObj?.message ?? 'Supabase request failed'}`,
    lastSyncedAt: currentSyncInfo.lastSyncedAt,
  });
}

/**
 * Verifies Supabase connectivity and table privileges across all 6 tables on mount or manual retry.
 */
export async function verifySupabaseConnection(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    telemetryTickHalted = false;
    shipmentTickHalted = false;
    resetNetworkBackoff();
    missingAnonGrants.clear();
    updateSyncInfo({
      status: 'local',
      lastError: null,
      lastSyncedAt: null,
    });
    return;
  }

  telemetryTickHalted = false;
  shipmentTickHalted = false;
  resetNetworkBackoff();
  missingAnonGrants.clear();
  updateSyncInfo({ ...currentSyncInfo, status: 'syncing' });

  const checks: Array<{ table: string; col: string }> = [
    { table: 'telemetry_packets', col: 'packet_seq' },
    { table: 'agent_actions', col: 'status' },
    { table: 'branches', col: 'code' },
    { table: 'shipments', col: 'id' },
    { table: 'warehouse_inventory', col: 'branch_code' },
    { table: 'restock_recommendations', col: 'branch_code' },
  ];

  try {
    const results = await Promise.all(
      checks.map(async ({ table, col }) => {
        try {
          const { error } = await client.from(table).select(col).limit(1);
          return { table, error };
        } catch (err) {
          return { table, error: err as { code?: string; message?: string } };
        }
      })
    );

    let nonPermissionError: { code?: string; message?: string } | null = null;
    for (const { table, error } of results) {
      if (!error) continue;
      if (isNetworkFetchError(error)) {
        recordNetworkBackoff(`${table} select`);
        return;
      }
      if (error.code === '42501') {
        if (table === 'telemetry_packets') telemetryTickHalted = true;
        if (table === 'shipments') shipmentTickHalted = true;
        handleTableError(table, 'select', error);
      } else {
        nonPermissionError = error;
        console.error(`[Supabase ${table} Connection Check Error]`, error);
      }
    }

    if (nonPermissionError) {
      updateSyncInfo({
        status: 'error',
        lastError: `${nonPermissionError.code ?? 'ERR'}: ${nonPermissionError.message ?? 'Connection check failed'}`,
        lastSyncedAt: currentSyncInfo.lastSyncedAt,
      });
      return;
    }

    recordSyncedIfHealthy();
  } catch (err) {
    if (isNetworkFetchError(err)) {
      recordNetworkBackoff('connection check');
      return;
    }
    console.error('[Supabase Connection Check Error]', err);
  }
}

function formatTelemetryRow(p: TelemetryPacket): Record<string, unknown> {
  return {
    shipment_id: p.shipmentId,
    packet_seq: p.packet_seq,
    network_status: p.network_status,
    lat: p.lat,
    lng: p.lng,
    speed: p.speed,
    cargo_temp: p.cargo_temp,
    geofence_status: p.geofence_status ?? 'SAFE',
    risk_score: p.risk_score ?? 0,
    recorded_at: p.timestamp,
  };
}

/**
 * Inserts one or more TelemetryPackets into Supabase `telemetry_packets` table.
 */
export async function persistTelemetryToSupabase(
  packetOrBatch: TelemetryPacket | TelemetryPacket[]
): Promise<void> {
  const client = getSupabaseClient();
  if (!client || telemetryTickHalted || telemetrySyncInFlight || isInNetworkBackoff(true)) return;

  const packets = Array.isArray(packetOrBatch) ? packetOrBatch : [packetOrBatch];
  if (packets.length === 0) return;

  telemetrySyncInFlight = true;
  try {
    const rows = packets.map(formatTelemetryRow);
    const { error } = await client.from('telemetry_packets').insert(rows);

    if (!error) {
      recordSyncedIfHealthy();
      return;
    }

    if (error.code === '42501') {
      telemetryTickHalted = true;
    }
    handleTableError('telemetry_packets', 'insert', error);
  } catch (err) {
    handleTableError('telemetry_packets', 'insert', err);
  } finally {
    telemetrySyncInFlight = false;
  }
}

/**
 * Inserts an Agentic AI decision into Supabase `agent_actions` table.
 */
export async function persistAgentActionToSupabase(action: AgentAction): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;

  try {
    const { error } = await client.from('agent_actions').insert({
      shipment_id: action.shipmentId,
      trigger_reason: action.trigger_reason,
      reasoning_trace: action.reasoning_trace,
      tool_called: action.tool_called,
      action_payload: action.action_payload,
      status: 'EXECUTED',
    });

    if (!error) {
      recordSyncedIfHealthy();
      return;
    }

    handleTableError('agent_actions', 'insert', error);
  } catch (err) {
    handleTableError('agent_actions', 'insert', err);
  }
}

/**
 * Upserts rows into a Supabase table, falling back cleanly if the conflict column
 * doesn't have an explicit UNIQUE constraint (`42P10`: manual select -> update / insert).
 */
async function upsertOrSyncByKey(
  client: SupabaseClient,
  table: string,
  conflictCol: string,
  rows: Record<string, unknown>[]
): Promise<{ ok: boolean; error: unknown | null }> {
  const { error } = await client.from(table).upsert(rows, { onConflict: conflictCol });
  if (!error) {
    return { ok: true, error: null };
  }

  // Handle missing UNIQUE/PK constraint on conflictCol cleanly
  if (error.code === '42P10') {
    const { data: existing, error: selErr } = await client
      .from(table)
      .select(conflictCol);

    if (selErr) {
      return { ok: false, error: selErr };
    }

    const existingKeys = new Set(
      ((existing ?? []) as unknown as Record<string, unknown>[]).map((r) =>
        String(r[conflictCol] ?? '')
      )
    );

    const toInsert = rows.filter((r) => !existingKeys.has(String(r[conflictCol] ?? '')));
    const toUpdate = rows.filter((r) => existingKeys.has(String(r[conflictCol] ?? '')));

    if (toInsert.length > 0) {
      const { error: insErr } = await client.from(table).insert(toInsert);
      if (insErr) return { ok: false, error: insErr };
    }

    for (const row of toUpdate) {
      const keyVal = row[conflictCol];
      const { error: updErr } = await client
        .from(table)
        .update(row)
        .eq(conflictCol, keyVal);
      if (updErr) return { ok: false, error: updErr };
    }

    return { ok: true, error: null };
  }

  return { ok: false, error };
}

let lastBranchesSnapshot: Branch[] = [];
let lastInventorySnapshot: WarehouseInventoryRecord[] = [];

/**
 * Upserts all 5 regional hubs into `public.branches`:
 * code, name, lat, lng, paper_inventory, daily_burn_rate, reorder_point, standby_trucks
 */
export async function upsertBranchesToSupabase(
  branches: Branch[],
  inventoryRecords: WarehouseInventoryRecord[] = []
): Promise<boolean> {
  if (branches.length > 0) {
    lastBranchesSnapshot = branches;
  }
  if (inventoryRecords.length > 0) {
    lastInventorySnapshot = inventoryRecords;
  }

  const client = getSupabaseClient();
  if (!client || branches.length === 0 || branchSyncInFlight) return false;
  branchSyncInFlight = true;

  try {
    const rows = branches.map((b) => {
      const inv = inventoryRecords.find((r) => r.branch_id === b.id);
      return {
        code: b.id,
        name: b.name,
        lat: b.lat,
        lng: b.lng,
        paper_inventory: b.inventoryReams,
        daily_burn_rate: inv?.daily_burn_rate ?? 2800,
        reorder_point: inv?.reorder_point_reams ?? 15000,
        standby_trucks: b.backupTrucksAvailable,
      };
    });

    const { ok, error } = await upsertOrSyncByKey(client, 'branches', 'code', rows);
    if (!ok && error) {
      handleTableError('branches', 'upsert', error);
      return false;
    }
    missingAnonGrants.delete('branches');
    recordSyncedIfHealthy();
    return true;
  } catch (err) {
    handleTableError('branches', 'upsert', err);
    return false;
  } finally {
    branchSyncInFlight = false;
  }
}

/**
 * Upserts all active shipments into `public.shipments`:
 * id, truck_code, driver_name, origin_branch, dest_branch, sku, cargo_reams, status,
 * current_lat, current_lng, speed, cargo_temp, eta_minutes, risk_score, packet_seq
 */
export async function upsertShipmentsToSupabase(
  shipments: Shipment[],
  options: { isBackgroundTick?: boolean; branches?: Branch[] } = {}
): Promise<boolean> {
  if (options.branches && options.branches.length > 0) {
    lastBranchesSnapshot = options.branches;
  }

  const client = getSupabaseClient();
  if (!client || shipments.length === 0) return false;
  if (
    options.isBackgroundTick &&
    (shipmentTickHalted || shipmentSyncInFlight || isInNetworkBackoff(true))
  ) {
    return false;
  }

  if (!options.isBackgroundTick) {
    shipmentTickHalted = false;
    resetNetworkBackoff();
  }

  shipmentSyncInFlight = true;

  try {
    const rows = shipments.map((s) => ({
      id: s.id,
      truck_code: s.truckUnit,
      driver_name: s.driver,
      origin_branch: s.originBranchId,
      dest_branch: s.destinationBranchId,
      sku: s.cargo,
      cargo_reams: s.reamsCount,
      status: s.status,
      current_lat: s.lat,
      current_lng: s.lng,
      speed: s.speed,
      cargo_temp: s.cargo_temp,
      eta_minutes: s.riskBreakdown.predictedEtaMinutes,
      risk_score: s.delayRiskScore,
      packet_seq: s.packet_seq,
    }));

    let { ok, error } = await upsertOrSyncByKey(client, 'shipments', 'id', rows);

    // Recover automatically if parent branches (BLR/MUM/DEL/HYD/CCU) were not seeded yet (23503 FK)
    const errCode = (error as { code?: string } | null)?.code;
    if (!ok && errCode === '23503' && lastBranchesSnapshot.length > 0) {
      await upsertBranchesToSupabase(lastBranchesSnapshot, lastInventorySnapshot);
      const retry = await upsertOrSyncByKey(client, 'shipments', 'id', rows);
      ok = retry.ok;
      error = retry.error;
    }

    if (!ok && error) {
      if (isPermissionDeniedError(error)) {
        shipmentTickHalted = true;
      }
      handleTableError('shipments', 'upsert', error);
      return false;
    }

    shipmentTickHalted = false;
    missingAnonGrants.delete('shipments');
    recordSyncedIfHealthy();
    return true;
  } catch (err) {
    handleTableError('shipments', 'upsert', err);
    return false;
  } finally {
    shipmentSyncInFlight = false;
  }
}

export interface InventorySyncResult {
  records: WarehouseInventoryRecord[];
  source: 'supabase' | 'local';
  note?: string;
}

function buildWarehouseInventoryRow(rec: WarehouseInventoryRecord): Record<string, unknown> {
  return {
    branch_code: rec.branch_id,
    sku: BRANCH_DEFAULT_SKU[rec.branch_id] ?? 'JK Copier A4 75gsm',
    current_reams: rec.current_reams,
    daily_burn_rate: rec.daily_burn_rate,
    reorder_point: rec.reorder_point_reams,
    unit_cost: Number((rec.unit_holding_cost * 65).toFixed(2)),
  };
}

/**
 * Upserts all 5 rows into `public.warehouse_inventory`:
 * branch_code, sku, current_reams, daily_burn_rate, reorder_point, unit_cost
 */
export async function syncWarehouseInventoryToSupabase(
  records: WarehouseInventoryRecord[]
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || records.length === 0) return false;

  try {
    const rows = records.map(buildWarehouseInventoryRow);
    const { ok, error } = await upsertOrSyncByKey(
      client,
      'warehouse_inventory',
      'branch_code',
      rows
    );
    if (!ok && error) {
      handleTableError('warehouse_inventory', 'upsert', error);
      return false;
    }
    missingAnonGrants.delete('warehouse_inventory');
    recordSyncedIfHealthy();
    return true;
  } catch (err) {
    handleTableError('warehouse_inventory', 'upsert', err);
    return false;
  }
}

/**
 * Syncs `public.warehouse_inventory`. On load/Sync, populates all 5 warehouse rows into
 * Supabase if empty (or upserts when forceUpsert=true), and returns synced stock values.
 */
export async function fetchWarehouseInventoryFromSupabase(
  fallbackRecords: WarehouseInventoryRecord[],
  options: { forceUpsert?: boolean } = {}
): Promise<InventorySyncResult> {
  const client = getSupabaseClient();
  if (!client) {
    return { records: fallbackRecords, source: 'local', note: 'Local mode' };
  }

  try {
    if (options.forceUpsert) {
      const synced = await syncWarehouseInventoryToSupabase(fallbackRecords);
      return synced
        ? { records: fallbackRecords, source: 'supabase' }
        : { records: fallbackRecords, source: 'local', note: 'Local fallback (sync error)' };
    }

    const { data, error } = await client
      .from('warehouse_inventory')
      .select('branch_code, sku, current_reams, daily_burn_rate, reorder_point, unit_cost')
      .order('branch_code', { ascending: true });

    if (error) {
      handleTableError('warehouse_inventory', 'select', error);
      return {
        records: fallbackRecords,
        source: 'local',
        note: isNetworkFetchError(error)
          ? 'Local fallback (network offline)'
          : error.code === '42501'
            ? 'Local fallback (42501: grant anon access)'
            : `Local fallback (${error.code ?? 'error'})`,
      };
    }
    missingAnonGrants.delete('warehouse_inventory');

    // Populate empty or incomplete table automatically with all 5 active hub inventory rows
    const existingCodes = new Set(
      ((data ?? []) as Record<string, unknown>[]).map((r) =>
        String(r.branch_code ?? '').toUpperCase()
      )
    );
    const missingAnyBranch = fallbackRecords.some((fb) => !existingCodes.has(fb.branch_id));

    if (!data || data.length === 0 || missingAnyBranch) {
      const missingRows = fallbackRecords.filter((fb) => !existingCodes.has(fb.branch_id));
      const synced = await syncWarehouseInventoryToSupabase(
        missingRows.length > 0 ? missingRows : fallbackRecords
      );
      if (!data || data.length === 0) {
        return synced
          ? { records: fallbackRecords, source: 'supabase' }
          : { records: fallbackRecords, source: 'local', note: 'Local fallback (seed error)' };
      }
    }

    const mapped: WarehouseInventoryRecord[] = fallbackRecords.map((fb) => {
      const row = (data as Record<string, unknown>[]).find(
        (r) => String(r.branch_code ?? '').toUpperCase() === fb.branch_id
      );
      if (!row) return fb;
      const unitCost = Number(row.unit_cost ?? fb.unit_holding_cost * 65);
      return {
        ...fb,
        current_reams: Number(row.current_reams ?? fb.current_reams),
        daily_burn_rate: Number(row.daily_burn_rate ?? fb.daily_burn_rate),
        reorder_point_reams: Number(row.reorder_point ?? fb.reorder_point_reams),
        unit_holding_cost: unitCost > 0 ? Number((unitCost / 65).toFixed(2)) : fb.unit_holding_cost,
        last_synced_at: new Date().toISOString(),
      };
    });

    return { records: mapped, source: 'supabase' };
  } catch (err) {
    handleTableError('warehouse_inventory', 'select', err);
    return { records: fallbackRecords, source: 'local', note: 'Local fallback' };
  }
}

/**
 * Fetches recent restock recommendations from Supabase `restock_recommendations`.
 */
export async function fetchRestockRecommendationsFromSupabase(): Promise<RestockRecommendation[]> {
  const client = getSupabaseClient();
  if (!client) return [];

  try {
    const { data, error } = await client
      .from('restock_recommendations')
      .select('branch_code, sku, predicted_days_left, recommended_qty, status, reasoning, created_at')
      .order('created_at', { ascending: false })
      .limit(12);

    if (error || !data) {
      if (error) handleTableError('restock_recommendations', 'select', error);
      return [];
    }
    missingAnonGrants.delete('restock_recommendations');

    return (data as Record<string, unknown>[]).map((row, idx) => ({
      id: `RST-${idx}-${String(row.branch_code ?? 'BLR')}`,
      branch_id: String(row.branch_code ?? 'BLR'),
      branch_name: String(row.sku ?? ''),
      current_reams: 0,
      days_of_supply: Number(row.predicted_days_left ?? 0),
      stockout_risk_pct: 0,
      recommended_reams: Number(row.recommended_qty ?? 0),
      eoq_reams: Number(row.recommended_qty ?? 0),
      source_branch_id: 'SUP',
      trigger_reason: String(row.reasoning ?? ''),
      status: row.status === 'PENDING' ? 'PENDING' : 'DISPATCHED',
      created_at: String(row.created_at ?? new Date().toISOString()),
    }));
  } catch (err) {
    handleTableError('restock_recommendations', 'select', err);
    return [];
  }
}

/**
 * Inserts an Auto-Restock recommendation into `public.restock_recommendations`:
 * branch_code, sku, predicted_days_left, recommended_qty, status, reasoning
 */
export async function persistRestockRecommendationToSupabase(
  rec: RestockRecommendation
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    const { error } = await client.from('restock_recommendations').insert({
      branch_code: rec.branch_id,
      sku: BRANCH_DEFAULT_SKU[rec.branch_id] ?? 'JK Copier A4 75gsm',
      predicted_days_left: rec.days_of_supply,
      recommended_qty: rec.recommended_reams,
      status: rec.status,
      reasoning: rec.trigger_reason,
    });

    if (error) {
      handleTableError('restock_recommendations', 'insert', error);
      return false;
    }
    missingAnonGrants.delete('restock_recommendations');
    recordSyncedIfHealthy();
    return true;
  } catch (err) {
    handleTableError('restock_recommendations', 'insert', err);
    return false;
  }
}

/**
 * Optional Gemini API Reasoning Hook for server-side `@google/genai` integration.
 */
export async function fetchGeminiMitigationAdvice(promptContext: {
  shipmentId: string;
  anomaly: string;
  riskScore: number;
}): Promise<string | null> {
  const env = getEnv();
  const endpoint = env.VITE_GEMINI_ENDPOINT;
  if (!endpoint) {
    return null;
  }

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(promptContext),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { reasoning?: string };
    return data.reasoning ?? null;
  } catch {
    return null;
  }
}
