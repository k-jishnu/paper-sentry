import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AgentAction, IntegrationConfig, TelemetryPacket } from './types';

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

// Halts background tick flooding when Postgres returns 42501 (permission denied) until user retries
let writesHaltedDueToPermission = false;

/**
 * Verifies Supabase connectivity on mount or manual retry so the header badge reflects live status.
 */
export async function verifySupabaseConnection(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    writesHaltedDueToPermission = false;
    updateSyncInfo({
      status: 'local',
      lastError: null,
      lastSyncedAt: null,
    });
    return;
  }

  writesHaltedDueToPermission = false;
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
