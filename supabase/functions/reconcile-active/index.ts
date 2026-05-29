// Reconcile sweep: for every user with activity in last 24h, run rpc_reconcile_user.
// Diffs land in convergence_diffs with severity ok/low/warn/critical.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
  const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const bearer = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const cronSecret = Deno.env.get('CRON_SECRET');
  if (!bearer || (bearer !== cronSecret && bearer !== SERVICE_KEY)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

  try {
    // Active = any transaction in last 24h
    const since = new Date(Date.now() - 86400000).toISOString();
    const { data: users, error } = await supabase
      .from('casino_transactions')
      .select('user_id')
      .gte('created_at', since)
      .limit(5000);
    if (error) throw error;

    const unique = Array.from(new Set((users ?? []).map((r: any) => r.user_id).filter(Boolean)));
    let checked = 0; let critical = 0; let warn = 0;
    for (const uid of unique) {
      const { data, error: e2 } = await supabase.rpc('rpc_reconcile_user', { p_user_id: uid });
      if (e2) { console.error('reconcile fail', uid, e2.message); continue; }
      const row = Array.isArray(data) ? data[0] : data;
      if (row?.severity === 'critical') critical++;
      else if (row?.severity === 'warn') warn++;
      checked++;
    }

    return new Response(JSON.stringify({ ok: true, checked, warn, critical }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    console.error('reconcile-active error', e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'unknown' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
