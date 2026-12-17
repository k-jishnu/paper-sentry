-- Run this in Supabase Dashboard -> SQL Editor to ensure all 6 tables exist with open anon privileges
GRANT USAGE ON SCHEMA public TO anon, authenticated;

CREATE TABLE IF NOT EXISTS public.branches (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  paper_inventory INTEGER NOT NULL,
  daily_burn_rate INTEGER NOT NULL DEFAULT 2800,
  reorder_point INTEGER NOT NULL DEFAULT 15000,
  standby_trucks INTEGER NOT NULL DEFAULT 2
);

CREATE TABLE IF NOT EXISTS public.shipments (
  id TEXT PRIMARY KEY,
  truck_code TEXT NOT NULL,
  driver_name TEXT NOT NULL,
  origin_branch TEXT NOT NULL,
  dest_branch TEXT NOT NULL,
  sku TEXT NOT NULL,
  cargo_reams INTEGER NOT NULL,
  status TEXT NOT NULL,
  current_lat DOUBLE PRECISION NOT NULL,
  current_lng DOUBLE PRECISION NOT NULL,
  speed DOUBLE PRECISION NOT NULL,
  cargo_temp DOUBLE PRECISION NOT NULL,
  eta_minutes INTEGER NOT NULL,
  risk_score INTEGER NOT NULL,
  packet_seq INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS public.warehouse_inventory (
  branch_code TEXT PRIMARY KEY,
  sku TEXT NOT NULL,
  current_reams INTEGER NOT NULL,
  daily_burn_rate INTEGER NOT NULL,
  reorder_point INTEGER NOT NULL,
  unit_cost NUMERIC NOT NULL DEFAULT 4.20
);

CREATE TABLE IF NOT EXISTS public.restock_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_code TEXT NOT NULL,
  sku TEXT NOT NULL,
  predicted_days_left NUMERIC NOT NULL,
  recommended_qty INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'DISPATCHED',
  reasoning TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

ALTER TABLE public.telemetry_packets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restock_recommendations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow anon insert telemetry_packets" ON public.telemetry_packets;
CREATE POLICY "Allow anon insert telemetry_packets"
  ON public.telemetry_packets FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow anon insert agent_actions" ON public.agent_actions;
CREATE POLICY "Allow anon insert agent_actions"
  ON public.agent_actions FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow anon all branches" ON public.branches;
CREATE POLICY "Allow anon all branches"
  ON public.branches FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow anon all shipments" ON public.shipments;
CREATE POLICY "Allow anon all shipments"
  ON public.shipments FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow anon all warehouse_inventory" ON public.warehouse_inventory;
CREATE POLICY "Allow anon all warehouse_inventory"
  ON public.warehouse_inventory FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow anon all restock_recommendations" ON public.restock_recommendations;
CREATE POLICY "Allow anon all restock_recommendations"
  ON public.restock_recommendations FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);
