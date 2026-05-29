import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { privateKeyToAccount } from 'npm:viem@2.21.7/accounts';
import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    // ---- AuthN: require admin JWT + PIN session ----
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const userClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: { user }, error: authErr } = await userClient.auth.getUser();
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const { data: isAdmin } = await sb.rpc('has_role', { _user_id: user.id, _role: 'admin' });
    if (!isAdmin) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const pinToken = req.headers.get('x-admin-pin-session');
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!pinToken || !UUID_RE.test(pinToken)) {
      return new Response(JSON.stringify({ error: 'Admin PIN session required' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const { data: pinSession } = await sb
      .from('admin_pin_sessions')
      .select('user_id, expires_at')
      .eq('token', pinToken)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle();
    if (!pinSession || pinSession.user_id !== user.id) {
      return new Response(JSON.stringify({ error: 'PIN session invalid' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    let pk = Deno.env.get('PLATFORM_WALLET_PRIVATE_KEY') || '';

    if (!pk) throw new Error('PLATFORM_WALLET_PRIVATE_KEY not set');
    if (!pk.startsWith('0x')) pk = '0x' + pk;
    if (!/^0x[0-9a-fA-F]{64}$/.test(pk)) throw new Error('Invalid private key format (need 64 hex chars)');

    const account = privateKeyToAccount(pk as `0x${string}`);
    const derivedAddress = account.address;

    // Sign test message
    const sig = await account.signMessage({ message: 'verify-hot-wallet' });

    // Fetch config address (reuse sb from auth block)

    const { data: cfg } = await sb.from('admin_casino_config').select('platform_wallet_address').eq('id', 'default').single();
    const configAddress = cfg?.platform_wallet_address || null;
    const addressMatch = configAddress?.toLowerCase() === derivedAddress.toLowerCase();

    // eth_getBalance on ETH + BSC
    const rpcs = [
      { chain: 'ETH', url: Deno.env.get('ALCHEMY_ETH_RPC') },
      { chain: 'BSC', url: Deno.env.get('ALCHEMY_BSC_RPC') },
    ];
    const balances: Record<string, string> = {};
    for (const r of rpcs) {
      if (!r.url) { balances[r.chain] = 'rpc-not-set'; continue; }
      try {
        const res = await fetch(r.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getBalance', params: [derivedAddress, 'latest'] }),
        });
        const j = await res.json();
        if (j.error) { balances[r.chain] = `error: ${j.error.message}`; continue; }
        const wei = BigInt(j.result);
        balances[r.chain] = (Number(wei) / 1e18).toFixed(6);
      } catch (e: any) {
        balances[r.chain] = `fail: ${e.message}`;
      }
    }

    return new Response(JSON.stringify({
      ok: true,
      derivedAddress,
      configAddress,
      addressMatch,
      signatureSample: sig.slice(0, 20) + '…',
      balances,
    }, null, 2), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (e: any) {
    return new Response(JSON.stringify({ ok: false, error: e.message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});
