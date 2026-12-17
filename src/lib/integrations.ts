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
 * Reads VITE_SUPABASE_URL + VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY).
 * Logs all Supabase responses/errors directly to the browser console and emits
 * live Cloud Sync status updates for the command header badge.
 */

export type CloudSyncStatus = 'local' | 'syncing' | 'synced' | 'error';

export interface CloudSyncInfo {
  status: CloudSyncStatus;
  lastError: string | null;
  lastSyncedAt: string | null;
}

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

// Halts background tick flooding when Postgres returns 42501 (permission denied) until user retries or triggers manual action
let writesHaltedDueToPermission = false;
let entityTickWritesHaltedDueToPermission = false;

/**
 * Verifies Supabase connectivity on mount or manual retry so the header badge reflects live status.
 */
export async function verifySupabaseConnection(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    writesHaltedDueToPermission = false;
    entityTickWritesHaltedDueToPermission = false;
    updateSyncInfo({
      status: 'local',
      lastError: null,
      lastSyncedAt: null,
    });
    return;
  }

  writesHaltedDueToPermission = false;
  entityTickWritesHaltedDueToPermission = false;
  updateSyncInfo({ ...currentSyncInfo, status: 'syncing' });

  const { error } = await client
    .from('telemetry_packets')
    .select('packet_seq')
    .limit(1);

  if (error) {
    if (error.code === '42501') {
      writesHaltedDueToPermission = true;
    }
    console.error('[Supabase Connection Check Error]', error);
    updateSyncInfo({
      status: 'error',
      lastError:
        error.code === '42501'
          ? '42501: Run GRANT SELECT, INSERT ON public.telemetry_packets, public.agent_actions TO anon; in Supabase SQL Editor, then click to retry.'
          : `${error.code ?? 'ERR'}: ${error.message}`,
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

// Remembers which column naming style the user's Supabase table uses
let telemetryRowStyle: 'rich_snake' | 'snake' | 'camel' | 'minimal_snake' = 'rich_snake';
let agentRowStyle: 'snake' | 'camel' | 'minimal_snake' = 'snake';

function formatTelemetryRow(
  p: TelemetryPacket,
  style: 'rich_snake' | 'snake' | 'camel' | 'minimal_snake'
): Record<string, unknown> {
  if (style === 'camel') {
    return {
      shipmentId: p.shipmentId,
      packet_seq: p.packet_seq,
      network_status: p.network_status,
      lat: p.lat,
      lng: p.lng,
      speed: p.speed,
      cargo_temp: p.cargo_temp,
    };
  }
  if (style === 'minimal_snake') {
    return {
      shipment_id: p.shipmentId,
      packet_seq: p.packet_seq,
      network_status: p.network_status,
      lat: p.lat,
      lng: p.lng,
      speed: p.speed,
      cargo_temp: p.cargo_temp,
    };
  }
  if (style === 'snake') {
    return {
      shipment_id: p.shipmentId,
      packet_seq: p.packet_seq,
      network_status: p.network_status,
      lat: p.lat,
      lng: p.lng,
      speed: p.speed,
      cargo_temp: p.cargo_temp,
      timestamp: p.timestamp,
    };
  }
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
  if (!client || writesHaltedDueToPermission) return;

  const packets = Array.isArray(packetOrBatch) ? packetOrBatch : [packetOrBatch];
  if (packets.length === 0) return;

  const rows = packets.map((p) => formatTelemetryRow(p, telemetryRowStyle));
  const { error } = await client.from('telemetry_packets').insert(rows);

  if (!error) {
    updateSyncInfo({
      status: 'synced',
      lastError: null,
      lastSyncedAt: new Date().toISOString(),
    });
    return;
  }

  // If schema differs slightly, adapt once and retry
  if (error.code === 'PGRST204') {
    const nextStyle =
      error.message.includes('shipment_id') ? 'camel' : 'minimal_snake';
    const retryRows = packets.map((p) => formatTelemetryRow(p, nextStyle));
    const retry = await client.from('telemetry_packets').insert(retryRows);
    if (!retry.error) {
      telemetryRowStyle = nextStyle;
      updateSyncInfo({
        status: 'synced',
        lastError: null,
        lastSyncedAt: new Date().toISOString(),
      });
      return;
    }
    console.error('[Supabase telemetry_packets insert error]', retry.error);
    updateSyncInfo({
      status: 'error',
      lastError: `${retry.error.code ?? 'ERR'}: ${retry.error.message}`,
      lastSyncedAt: currentSyncInfo.lastSyncedAt,
    });
    return;
  }

  if (error.code === '42501') {
    writesHaltedDueToPermission = true;
  }
  console.error('[Supabase telemetry_packets insert error]', error);
  updateSyncInfo({
    status: 'error',
    lastError:
      error.code === '42501'
        ? '42501: Run GRANT SELECT, INSERT ON public.telemetry_packets, public.agent_actions TO anon; in Supabase SQL Editor, then click to retry.'
        : `${error.code ?? 'ERR'}: ${error.message}`,
    lastSyncedAt: currentSyncInfo.lastSyncedAt,
  });
}

function formatAgentRow(
  action: AgentAction,
  style: 'snake' | 'camel' | 'minimal_snake'
): Record<string, unknown> {
  if (style === 'camel') {
    return {
      shipmentId: action.shipmentId,
      trigger_reason: action.trigger_reason,
      reasoning_trace: action.reasoning_trace,
      tool_called: action.tool_called,
      action_payload: action.action_payload,
      timestamp: action.timestamp,
    };
  }
  if (style === 'minimal_snake') {
    return {
      shipment_id: action.shipmentId,
      trigger_reason: action.trigger_reason,
      reasoning_trace: action.reasoning_trace,
      tool_called: action.tool_called,
      action_payload: action.action_payload,
    };
  }
  return {
    shipment_id: action.shipmentId,
    trigger_reason: action.trigger_reason,
    reasoning_trace: action.reasoning_trace,
    tool_called: action.tool_called,
    action_payload: action.action_payload,
    timestamp: action.timestamp,
  };
}

/**
 * Inserts an Agentic AI decision into Supabase `agent_actions` table.
 */
export async function persistAgentActionToSupabase(action: AgentAction): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;

  const { error } = await client
    .from('agent_actions')
    .insert(formatAgentRow(action, agentRowStyle));

  if (!error) {
    updateSyncInfo({
      status: 'synced',
      lastError: null,
      lastSyncedAt: new Date().toISOString(),
    });
    return;
  }

  if (error.code === 'PGRST204') {
    const nextStyle =
      error.message.includes('shipment_id') ? 'camel' : 'minimal_snake';
    const retry = await client
      .from('agent_actions')
      .insert(formatAgentRow(action, nextStyle));
    if (!retry.error) {
      agentRowStyle = nextStyle;
      updateSyncInfo({
        status: 'synced',
        lastError: null,
        lastSyncedAt: new Date().toISOString(),
      });
      return;
    }
    console.error('[Supabase agent_actions insert error]', retry.error);
    updateSyncInfo({
      status: 'error',
      lastError: `${retry.error.code ?? 'ERR'}: ${retry.error.message}`,
      lastSyncedAt: currentSyncInfo.lastSyncedAt,
    });
    return;
  }

  console.error('[Supabase agent_actions insert error]', error);
  updateSyncInfo({
    status: 'error',
    lastError: `${error.code ?? 'ERR'}: ${error.message}`,
    lastSyncedAt: currentSyncInfo.lastSyncedAt,
  });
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

export interface InventorySyncResult {
  records: WarehouseInventoryRecord[];
  source: 'supabase' | 'local';
  note?: string;
}

/**
 * Loads live branch stock from Supabase `warehouse_inventory`.
 * Seeds the table if empty, and seamlessly falls back to local branch state if
 * the CP2 table is not yet provisioned or RLS-restricted.
 */
export async function fetchWarehouseInventoryFromSupabase(
  fallbackRecords: WarehouseInventoryRecord[]
): Promise<InventorySyncResult> {
  const client = getSupabaseClient();
  if (!client) {
    return { records: fallbackRecords, source: 'local', note: 'Local mode' };
  }

  try {
    const { data, error } = await client
      .from('warehouse_inventory')
      .select('*')
      .order('branch_id', { ascending: true });

    if (error) {
      console.error('[Supabase warehouse_inventory select error]', error);
      return {
        records: fallbackRecords,
        source: 'local',
        note: `Local fallback (${error.code ?? 'table pending'})`,
      };
    }

    if (!data || data.length === 0) {
      // Seed initial 5 Dunder Mifflin branches into warehouse_inventory
      const { error: seedError } = await client
        .from('warehouse_inventory')
        .upsert(fallbackRecords, { onConflict: 'branch_id' });

      if (seedError) {
        console.error('[Supabase warehouse_inventory seed error]', seedError);
        return {
          records: fallbackRecords,
          source: 'local',
          note: `Local fallback (${seedError.code ?? 'seed pending'})`,
        };
      }
      return { records: fallbackRecords, source: 'supabase' };
    }

    const mapped: WarehouseInventoryRecord[] = fallbackRecords.map((fb) => {
      const row = (data as Record<string, unknown>[]).find(
        (r) => String(r.branch_id ?? '').toUpperCase() === fb.branch_id
      );
      if (!row) return fb;
      return {
        branch_id: fb.branch_id,
        branch_name: String(row.branch_name ?? fb.branch_name),
        city: String(row.city ?? fb.city),
        state: String(row.state ?? fb.state),
        current_reams: Number(row.current_reams ?? fb.current_reams),
        daily_burn_rate: Number(row.daily_burn_rate ?? fb.daily_burn_rate),
        reorder_point_reams: Number(row.reorder_point_reams ?? fb.reorder_point_reams),
        safety_stock_reams: Number(row.safety_stock_reams ?? fb.safety_stock_reams),
        unit_holding_cost: Number(row.unit_holding_cost ?? fb.unit_holding_cost),
        order_setup_cost: Number(row.order_setup_cost ?? fb.order_setup_cost),
        lead_time_days: Number(row.lead_time_days ?? fb.lead_time_days),
        last_synced_at: String(row.last_synced_at ?? fb.last_synced_at),
      };
    });

    return { records: mapped, source: 'supabase' };
  } catch (err) {
    console.error('[Supabase warehouse_inventory fetch error]', err);
    return { records: fallbackRecords, source: 'local', note: 'Local fallback' };
  }
}

/**
 * Upserts updated warehouse_inventory rows to Supabase (logs errors and preserves local fallback).
 */
export async function syncWarehouseInventoryToSupabase(
  records: WarehouseInventoryRecord[]
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || records.length === 0) return false;

  try {
    const { error } = await client
      .from('warehouse_inventory')
      .upsert(records, { onConflict: 'branch_id' });
    if (error) {
      console.error('[Supabase warehouse_inventory upsert error]', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Supabase warehouse_inventory upsert error]', err);
    return false;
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
      .select('*')
      .order('created_at', { ascending: false })
      .limit(12);

    if (error || !data) {
      if (error) console.error('[Supabase restock_recommendations select error]', error);
      return [];
    }

    return (data as Record<string, unknown>[]).map((row) => ({
      id: String(row.id ?? `RST-${Date.now()}`),
      branch_id: String(row.branch_id ?? 'SCR'),
      branch_name: String(row.branch_name ?? ''),
      current_reams: Number(row.current_reams ?? 0),
      days_of_supply: Number(row.days_of_supply ?? 0),
      stockout_risk_pct: Number(row.stockout_risk_pct ?? 0),
      recommended_reams: Number(row.recommended_reams ?? 0),
      eoq_reams: Number(row.eoq_reams ?? 0),
      source_branch_id: String(row.source_branch_id ?? 'SCR'),
      trigger_reason: String(row.trigger_reason ?? ''),
      status: row.status === 'PENDING' ? 'PENDING' : 'DISPATCHED',
      created_at: String(row.created_at ?? new Date().toISOString()),
    }));
  } catch (err) {
    console.error('[Supabase restock_recommendations fetch error]', err);
    return [];
  }
}

/**
 * Persists a one-click Auto-Restock / Dispatch recommendation to Supabase `restock_recommendations`.
 */
export async function persistRestockRecommendationToSupabase(
  rec: RestockRecommendation
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    const { error } = await client.from('restock_recommendations').insert({
      id: rec.id,
      branch_id: rec.branch_id,
      branch_name: rec.branch_name,
      current_reams: rec.current_reams,
      days_of_supply: rec.days_of_supply,
      stockout_risk_pct: rec.stockout_risk_pct,
      recommended_reams: rec.recommended_reams,
      eoq_reams: rec.eoq_reams,
      source_branch_id: rec.source_branch_id,
      trigger_reason: rec.trigger_reason,
      status: rec.status,
      created_at: rec.created_at,
    });
    if (error) {
      console.warn('[Supabase restock_recommendations fallback]', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Supabase restock_recommendations insert error]', err);
    return false;
  }
}

// Tracks any columns absent from user's Supabase schema so PGRST204 self-heals automatically
const unsupportedBranchColumns = new Set<string>();
const unsupportedShipmentColumns = new Set<string>();

function stripUnsupportedColumns(
  rows: Record<string, unknown>[],
  unsupported: Set<string>
): Record<string, unknown>[] {
  if (unsupported.size === 0) return rows;
  return rows.map((row) => {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      if (!unsupported.has(k)) {
        cleaned[k] = v;
      }
    }
    return cleaned;
  });
}

function extractMissingColumnName(message: string): string | null {
  const match = message.match(/Could not find the '([^']+)' column/);
  return match?.[1] ?? null;
}

/**
 * Upserts all 5 Dunder Mifflin branches/warehouses into `public.branches`.
 */
export async function upsertBranchesToSupabase(branches: Branch[]): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || branches.length === 0) return false;

  const baseRows = branches.map((b) => ({
    id: b.id,
    name: b.name,
    city: b.city,
    state: b.state,
    manager: b.manager,
    lat: b.lat,
    lng: b.lng,
    inventory_reams: b.inventoryReams,
    backup_trucks_available: b.backupTrucksAvailable,
    status: b.status,
    updated_at: new Date().toISOString(),
  }));

  try {
    for (let attempt = 0; attempt < 8; attempt++) {
      const payload = stripUnsupportedColumns(baseRows, unsupportedBranchColumns);
      const { error } = await client.from('branches').upsert(payload, { onConflict: 'id' });

      if (!error) {
        return true;
      }

      if (error.code === 'PGRST204') {
        const missingCol = extractMissingColumnName(error.message);
        if (missingCol && !unsupportedBranchColumns.has(missingCol)) {
          unsupportedBranchColumns.add(missingCol);
          continue;
        }
      }

      console.error('[Supabase branches upsert error]', error);
      return false;
    }
    return false;
  } catch (err) {
    console.error('[Supabase branches upsert error]', err);
    return false;
  }
}

/**
 * Upserts active trucks/shipments into `public.shipments`.
 * When `isBackgroundTick` is true and Postgres previously returned 42501, waits until
 * user retries or performs a manual Chaos / Add / Agent action to avoid console flooding.
 */
export async function upsertShipmentsToSupabase(
  shipments: Shipment[],
  options: { isBackgroundTick?: boolean } = {}
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || shipments.length === 0) return false;
  if (options.isBackgroundTick && entityTickWritesHaltedDueToPermission) {
    return false;
  }

  if (!options.isBackgroundTick) {
    entityTickWritesHaltedDueToPermission = false;
  }

  const nowIso = new Date().toISOString();
  const baseRows = shipments.map((s) => ({
    id: s.id,
    cargo: s.cargo,
    reams_count: s.reamsCount,
    driver: s.driver,
    truck_unit: s.truckUnit,
    origin_branch_id: s.originBranchId,
    destination_branch_id: s.destinationBranchId,
    origin_name: s.originName,
    destination_name: s.destinationName,
    current_lat: s.lat,
    current_lng: s.lng,
    speed: s.speed,
    cargo_temp: s.cargo_temp,
    eta_minutes: s.riskBreakdown.predictedEtaMinutes,
    risk_score: s.delayRiskScore,
    status: s.status,
    anomaly: s.anomaly,
    packet_seq: s.packet_seq,
    expected_seq: s.expected_seq,
    network_status: s.network_status,
    rerouted_by_agent: s.reroutedByAgent,
    updated_at: nowIso,
  }));

  try {
    for (let attempt = 0; attempt < 12; attempt++) {
      const payload = stripUnsupportedColumns(baseRows, unsupportedShipmentColumns);
      const { error } = await client.from('shipments').upsert(payload, { onConflict: 'id' });

      if (!error) {
        entityTickWritesHaltedDueToPermission = false;
        return true;
      }

      if (error.code === 'PGRST204') {
        const missingCol = extractMissingColumnName(error.message);
        if (missingCol && !unsupportedShipmentColumns.has(missingCol)) {
          unsupportedShipmentColumns.add(missingCol);
          continue;
        }
      }

      if (error.code === '42501') {
        entityTickWritesHaltedDueToPermission = true;
      }
      console.error('[Supabase shipments sync error]', error);
      return false;
    }
    return false;
  } catch (err) {
    console.error('[Supabase shipments sync error]', err);
    return false;
  }
}


