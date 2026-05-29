import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3'

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  
  const key = await crypto.subtle.importKey(
    'raw', data, { name: 'PBKDF2' }, false, ['deriveBits']
  );
  
  const hashBuffer = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256
  );
  
  const hashArray = new Uint8Array(hashBuffer);
  const saltHex = Array.from(salt).map(b => b.toString(16).padStart(2, '0')).join('');
  const hashHex = Array.from(hashArray).map(b => b.toString(16).padStart(2, '0')).join('');
  
  return `${saltHex}:${hashHex}`;
}

async function verifyPassword(password: string, hashedPassword: string): Promise<boolean> {
  const [saltHex, hashHex] = hashedPassword.split(':');
  const salt = new Uint8Array(saltHex.match(/.{2}/g)!.map(byte => parseInt(byte, 16)));
  
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  
  const key = await crypto.subtle.importKey(
    'raw', data, { name: 'PBKDF2' }, false, ['deriveBits']
  );
  
  const hashBuffer = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256
  );
  
  const hashArray = new Uint8Array(hashBuffer);
  const computedHashHex = Array.from(hashArray).map(b => b.toString(16).padStart(2, '0')).join('');
  
  return computedHashHex === hashHex;
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    // SECURITY: Always derive userId from verified JWT
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      throw new Error('Unauthorized: missing auth token');
    }
    const token = authHeader.replace('Bearer ', '');
    
    const supabaseAuth = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? ''
    );
    const { data: claimsData, error: claimsError } = await supabaseAuth.auth.getUser(token);
    if (claimsError || !claimsData?.user?.id) {
      throw new Error('Unauthorized: invalid token');
    }
    const userId = claimsData?.user?.id;

    const body = await req.json();
    const { action, pin, password } = body;

    // Validate PIN format (must be exactly 4 digits)
    if (!/^\d{4}$/.test(pin)) {
      return new Response(
        JSON.stringify({ error: 'PIN must be exactly 4 digits' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Create service role client for secure table access
    const serviceClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    )

    // Rate limiting
    const rateLimitAction = action === 'verify' ? 'pin_verify' : 'two_factor_setup';
    const maxAttempts = action === 'verify' ? 5 : 3;
    const windowMinutes = action === 'verify' ? 60 : 15;
    
    const { data: rateLimitOk, error: rateLimitError } = await serviceClient.rpc('check_rate_limit', {
      _user_id: userId,
      _action_type: rateLimitAction,
      _max_attempts: maxAttempts,
      _window_minutes: windowMinutes,
    })

    if (rateLimitError || !rateLimitOk) {
      const waitTime = action === 'verify' ? '1 hour' : '15 minutes';
      return new Response(
        JSON.stringify({ error: `Too many attempts. Please try again in ${waitTime}.` }),
        { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (action === 'setup') {
      const hashedPin = await hashPassword(pin)
      
      const { error: updateError } = await serviceClient
        .from('two_factor_credentials')
        .upsert({ user_id: userId, pin_hash: hashedPin, method: 'pin', enabled: true })

      if (updateError) throw updateError

      await serviceClient
        .from('profiles')
        .update({ two_factor_enabled: true })
        .eq('id', userId)

      return new Response(
        JSON.stringify({ success: true }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    } else if (action === 'verify') {
      const { data: credentials, error: credentialsError } = await serviceClient
        .from('two_factor_credentials')
        .select('pin_hash')
        .eq('user_id', userId)
        .single()

      if (credentialsError || !credentials?.pin_hash) {
        throw new Error('No PIN configured')
      }

      const isValid = await verifyPassword(pin, credentials.pin_hash)

      if (!isValid) {
        try {
          await serviceClient.rpc('log_audit_event', {
            _user_id: userId,
            _event_type: 'two_factor_verify_failed',
            _event_details: { method: 'pin' }
          });
        } catch (_) {}
        
        return new Response(
          JSON.stringify({ valid: false }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      try {
        await serviceClient.rpc('log_audit_event', {
          _user_id: userId,
          _event_type: 'two_factor_verify_success',
          _event_details: { method: 'pin' }
        });
      } catch (_) {}

      return new Response(
        JSON.stringify({ valid: true }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    } else if (action === 'reset') {
      // SECURITY: Require account password re-verification before allowing PIN reset.
      if (typeof password !== 'string' || password.length < 1 || password.length > 200) {
        return new Response(
          JSON.stringify({ error: 'Account password is required to reset PIN' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // Get the user's email from the verified JWT claims
      const userEmail = (claimsData?.user as any)?.email as string | undefined;
      if (!userEmail) {
        return new Response(
          JSON.stringify({ error: 'Account email unavailable; cannot verify password' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // Verify the password by attempting to sign in (uses a separate, unauthenticated client)
      const verifyClient = createClient(
        Deno.env.get('SUPABASE_URL') ?? '',
        Deno.env.get('SUPABASE_ANON_KEY') ?? ''
      )
      const { error: pwError } = await verifyClient.auth.signInWithPassword({
        email: userEmail,
        password,
      })
      if (pwError) {
        try {
          await serviceClient.rpc('log_audit_event', {
            _user_id: userId,
            _event_type: 'pin_reset_password_failed',
            _event_details: { method: 'pin' }
          });
        } catch (_) {}
        return new Response(
          JSON.stringify({ error: 'Invalid account password' }),
          { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const hashedPin = await hashPassword(pin)
      
      const { error: updateError } = await serviceClient
        .from('two_factor_credentials')
        .upsert({ user_id: userId, pin_hash: hashedPin, method: 'pin', enabled: true })

      if (updateError) throw updateError

      await serviceClient
        .from('profiles')
        .update({ two_factor_enabled: true })
        .eq('id', userId)

      try {
        await serviceClient.rpc('log_audit_event', {
          _user_id: userId,
          _event_type: 'pin_reset_success',
          _event_details: { method: 'pin' }
        });
      } catch (_) {}

      return new Response(
        JSON.stringify({ success: true }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    } else if (action === 'reset_otp') {
      // OTP-based PIN reset: user is already signed in (JWT), so verify a fresh
      // email OTP code sent to their account email, then rotate the PIN.
      const code = (body?.code ?? '').toString().trim();
      if (!/^\d{6}$/.test(code)) {
        return new Response(
          JSON.stringify({ error: 'Enter the 6-digit code from your email' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
      const userEmail = ((claimsData?.user as any)?.email as string | undefined)?.toLowerCase();
      if (!userEmail) {
        return new Response(
          JSON.stringify({ error: 'Account email unavailable' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // Hash code (SHA-256 hex) and look for an unconsumed, unexpired OTP for this email
      const codeHashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
      const code_hash = Array.from(new Uint8Array(codeHashBuf)).map((b) => b.toString(16).padStart(2, '0')).join('');

      const { data: otpRow, error: otpErr } = await serviceClient
        .from('email_otps')
        .select('id, expires_at, consumed_at')
        .eq('email', userEmail)
        .eq('code_hash', code_hash)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (otpErr || !otpRow || otpRow.consumed_at || new Date(otpRow.expires_at).getTime() < Date.now()) {
        return new Response(
          JSON.stringify({ error: 'Invalid or expired code' }),
          { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // Mark OTP consumed
      await serviceClient.from('email_otps').update({ consumed_at: new Date().toISOString() }).eq('id', otpRow.id);

      const hashedPin = await hashPassword(pin)
      const { error: updateError } = await serviceClient
        .from('two_factor_credentials')
        .upsert({ user_id: userId, pin_hash: hashedPin, method: 'pin', enabled: true })
      if (updateError) throw updateError

      await serviceClient.from('profiles').update({ two_factor_enabled: true }).eq('id', userId)

      try {
        await serviceClient.rpc('log_audit_event', {
          _user_id: userId,
          _event_type: 'pin_reset_success_otp',
          _event_details: { method: 'pin', via: 'otp' }
        });
      } catch (_) {}

      return new Response(
        JSON.stringify({ success: true }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    } else {
      throw new Error('Invalid action')
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'An unexpected error occurred'
    const status = errorMessage.includes('Unauthorized') ? 401 : 400;
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
