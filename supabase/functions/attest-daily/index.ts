// Daily ledger attestation: snapshot all wallets for yesterday, build Merkle root, sign with HMAC-SHA256.
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { createClient } from 'npm:@supabase/supabase-js@2';

const SIGNER_KID = 'attest-v1';

function hmacHex(key: string, msg: string): Promise<string> {
  const enc = new TextEncoder();
  return crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    .then((k) => crypto.subtle.sign('HMAC', k, enc.encode(msg)))
    .then((sig) => Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join(''));
}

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
  const SIGNING_KEY = Deno.env.get('ATTESTATION_SIGNING_KEY');
  if (!SIGNING_KEY) {
    return new Response(JSON.stringify({ error: 'ATTESTATION_SIGNING_KEY not configured' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

  try {
    // Optional override: { date: 'YYYY-MM-DD' }; default = yesterday UTC
    let targetDate: string;
    try {
      const body = await req.json();
      targetDate = body?.date ?? new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    } catch {
      targetDate = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    }

    // 1. Snapshot all wallets for the target date (idempotent)
    const { data: snapCount, error: snapErr } = await supabase.rpc('rpc_snapshot_all_daily', { p_date: targetDate });
    if (snapErr) throw new Error(`snapshot failed: ${snapErr.message}`);

    // 2. Build Merkle root
    const { data: built, error: buildErr } = await supabase.rpc('rpc_build_daily_attestation', { p_date: targetDate });
    if (buildErr) throw new Error(`build failed: ${buildErr.message}`);
    const att = Array.isArray(built) ? built[0] : built;
    if (!att?.merkle_root) throw new Error('no merkle root');

    // 3. Sign: HMAC over `date|root|user_count|total_balance`
    const payload = `${att.attestation_date}|${att.merkle_root}|${att.user_count}|${att.total_balance}`;
    const sig = await hmacHex(SIGNING_KEY, payload);

    // 4. Persist signature
    const { data: finalized, error: finErr } = await supabase.rpc('rpc_finalize_attestation', {
      p_date: targetDate, p_signature: sig, p_kid: SIGNER_KID,
    });
    if (finErr) throw new Error(`finalize failed: ${finErr.message}`);

    return new Response(JSON.stringify({
      ok: true, date: targetDate, snapshots: snapCount,
      merkle_root: att.merkle_root, signature: sig, kid: SIGNER_KID,
      attestation: Array.isArray(finalized) ? finalized[0] : finalized,
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (e) {
    console.error('attest-daily error', e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'unknown' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
