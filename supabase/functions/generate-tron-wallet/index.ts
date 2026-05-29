import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { secp256k1 } from 'https://esm.sh/@noble/curves@1.4.0/secp256k1';
import { keccak_256 } from 'https://esm.sh/@noble/hashes@1.4.0/sha3';
import { sha256 } from 'https://esm.sh/@noble/hashes@1.4.0/sha256';

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58Encode(bytes: Uint8Array): string {
  let num = 0n;
  for (const b of bytes) num = (num << 8n) + BigInt(b);
  let out = '';
  while (num > 0n) { out = B58[Number(num % 58n)] + out; num /= 58n; }
  for (const b of bytes) { if (b === 0) out = '1' + out; else break; }
  return out;
}
function toHex(b: Uint8Array): string {
  return Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join('');
}
function generateTronWallet(): { address: string; privateKey: string } {
  const pk = secp256k1.utils.randomPrivateKey();
  const pub = secp256k1.getPublicKey(pk, false).slice(1);
  const hash = keccak_256(pub);
  const addr21 = new Uint8Array(21);
  addr21[0] = 0x41;
  addr21.set(hash.slice(-20), 1);
  const checksum = sha256(sha256(addr21)).slice(0, 4);
  const full = new Uint8Array(25);
  full.set(addr21, 0);
  full.set(checksum, 21);
  return { address: base58Encode(full), privateKey: toHex(pk) };
}
async function encryptKey(plain: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const rawKey = await crypto.subtle.digest('SHA-256', enc.encode(secret));
  const key = await crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plain));
  return `${toHex(iv)}:${toHex(new Uint8Array(ct))}`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) throw new Error('Missing auth');

    const sb = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    const { data: { user }, error: userErr } = await sb.auth.getUser(
      authHeader.replace('Bearer ', ''),
    );
    if (userErr || !user) throw new Error('Unauthorized');

    const { data: isAdmin } = await sb.rpc('has_role', { _user_id: user.id, _role: 'admin' });
    if (!isAdmin) throw new Error('Admin only');

    // Require admin PIN session (2FA)
    const pinToken = req.headers.get('x-admin-pin-session');
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!pinToken || !UUID_RE.test(pinToken)) {
      return new Response(JSON.stringify({ ok: false, error: 'Admin PIN session required' }), {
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
      return new Response(JSON.stringify({ ok: false, error: 'PIN session invalid' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const encSecret = Deno.env.get('PLATFORM_WALLET_ENCRYPTION_KEY');
    if (!encSecret || encSecret.length < 32) {
      throw new Error('PLATFORM_WALLET_ENCRYPTION_KEY not configured (>=32 chars required)');
    }

    const t = generateTronWallet();
    if (!/^[0-9a-fA-F]{64}$/.test(t.privateKey)) throw new Error('PK gen failed');
    if (!t.address.startsWith('T')) throw new Error('Address gen failed');

    const encrypted = await encryptKey(t.privateKey, encSecret);

    // Store encrypted key server-side; never return raw PK to the caller.
    const { error: keyErr } = await sb
      .from('platform_wallet_keys')
      .upsert(
        { chain: 'TRON', wallet_address: t.address, encrypted_private_key: encrypted },
        { onConflict: 'chain' },
      );
    if (keyErr) throw keyErr;

    // Save public address to config
    const { error: upErr } = await sb
      .from('admin_casino_config')
      .update({ platform_tron_address: t.address, updated_by: user.id })
      .eq('id', 'default');
    if (upErr) throw upErr;

    // Sync TRC20 hot wallet address
    await sb
      .from('platform_wallets')
      .update({ wallet_address: t.address, updated_at: new Date().toISOString() })
      .eq('wallet_type', 'hot')
      .eq('chain', 'TRC20');

    // Audit (best-effort)
    await sb.from('admin_audit_log').insert({
      admin_id: user.id,
      action: 'generate_tron_wallet',
      details: { address: t.address },
    }).then(() => {}, () => {});

    return new Response(
      JSON.stringify({
        ok: true,
        address: t.address,
        message: 'TRON wallet generated. Encrypted key stored server-side; raw private key is not exposed.',
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (e: any) {
    return new Response(JSON.stringify({ ok: false, error: e.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
