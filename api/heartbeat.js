// Keep-alive: a private Vercel Schedule runs this every 3 days so the free Supabase project never pauses (see vercel.json).
// No public URL; only Vercel's scheduler can invoke it, so no CRON_SECRET needed.
import { handleSchedule } from '@vercel/schedules';
import { createClient } from '@supabase/supabase-js';

export const POST = handleSchedule(async ({ executionId }) => {
  const supabase = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data: id, error } = await supabase.rpc('record_heartbeat', { p_message: `heartbeat ${executionId}` });
  if (error) throw new Error(`Heartbeat failed: ${error.message}`); // shows as a 500 in the schedule's execution history
  console.log('Heartbeat', id === null ? 'skipped (one already in last 24h)' : `recorded #${id}`);
});
