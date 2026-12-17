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
