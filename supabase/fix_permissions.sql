-- Run this in Supabase Dashboard -> SQL Editor to fix error 42501 (permission denied)
GRANT USAGE ON SCHEMA public TO anon, authenticated;

GRANT SELECT, INSERT ON TABLE public.telemetry_packets TO anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.agent_actions TO anon, authenticated;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

-- Ensure open RLS policies for demo / hackathon telemetry ingestion
ALTER TABLE public.telemetry_packets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_actions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow anon insert telemetry_packets" ON public.telemetry_packets;
CREATE POLICY "Allow anon insert telemetry_packets"
  ON public.telemetry_packets FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow anon insert agent_actions" ON public.agent_actions;
CREATE POLICY "Allow anon insert agent_actions"
  ON public.agent_actions FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

-- Checkpoint 2: The Inventory Predictor tables
CREATE TABLE IF NOT EXISTS public.warehouse_inventory (
  branch_id TEXT PRIMARY KEY,
  branch_name TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  current_reams INTEGER NOT NULL,
  daily_burn_rate INTEGER NOT NULL,
  reorder_point_reams INTEGER NOT NULL,
  safety_stock_reams INTEGER NOT NULL,
  unit_holding_cost NUMERIC NOT NULL DEFAULT 0.42,
  order_setup_cost NUMERIC NOT NULL DEFAULT 300,
  lead_time_days NUMERIC NOT NULL DEFAULT 2,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.restock_recommendations (
  id TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  branch_name TEXT NOT NULL,
  current_reams INTEGER NOT NULL,
  days_of_supply NUMERIC NOT NULL,
  stockout_risk_pct INTEGER NOT NULL,
  recommended_reams INTEGER NOT NULL,
  eoq_reams INTEGER NOT NULL,
  source_branch_id TEXT NOT NULL,
  trigger_reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DISPATCHED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE ON TABLE public.warehouse_inventory TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.restock_recommendations TO anon, authenticated;

ALTER TABLE public.warehouse_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restock_recommendations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow anon all warehouse_inventory" ON public.warehouse_inventory;
CREATE POLICY "Allow anon all warehouse_inventory"
  ON public.warehouse_inventory FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow anon all restock_recommendations" ON public.restock_recommendations;
CREATE POLICY "Allow anon all restock_recommendations"
  ON public.restock_recommendations FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

-- Full Entity Sync tables: branches & shipments
CREATE TABLE IF NOT EXISTS public.branches (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  manager TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  inventory_reams INTEGER NOT NULL,
  backup_trucks_available INTEGER NOT NULL DEFAULT 2,
  status TEXT NOT NULL DEFAULT 'OPERATIONAL',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.shipments (
  id TEXT PRIMARY KEY,
  cargo TEXT NOT NULL,
  reams_count INTEGER NOT NULL DEFAULT 0,
  driver TEXT NOT NULL DEFAULT '',
  truck_unit TEXT NOT NULL DEFAULT '',
  origin_branch_id TEXT NOT NULL,
  destination_branch_id TEXT NOT NULL,
  origin_name TEXT NOT NULL DEFAULT '',
  destination_name TEXT NOT NULL DEFAULT '',
  current_lat DOUBLE PRECISION NOT NULL,
  current_lng DOUBLE PRECISION NOT NULL,
  speed DOUBLE PRECISION NOT NULL DEFAULT 0,
  cargo_temp DOUBLE PRECISION NOT NULL DEFAULT 64,
  eta_minutes INTEGER NOT NULL DEFAULT 60,
  risk_score INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'IN_TRANSIT',
  anomaly TEXT NOT NULL DEFAULT 'NORMAL',
  packet_seq INTEGER NOT NULL DEFAULT 1000,
  expected_seq INTEGER NOT NULL DEFAULT 1000,
  network_status TEXT NOT NULL DEFAULT 'CONNECTED',
  rerouted_by_agent BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.branches TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.shipments TO anon, authenticated;

ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow anon all branches" ON public.branches;
CREATE POLICY "Allow anon all branches"
  ON public.branches FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow anon all shipments" ON public.shipments;
CREATE POLICY "Allow anon all shipments"
  ON public.shipments FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);


