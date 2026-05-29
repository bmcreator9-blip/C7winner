import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    // --- Auth: require a valid Supabase JWT ---
    const auth = req.headers.get('Authorization');
    if (!auth?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: auth } },
    });
    const { data: userRes, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userRes?.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const userId = userRes.user.id;

    // --- Per-user rate limit (correct param names matching the SQL signature) ---
    {
      const { data: allowed, error: rlErr } = await supabase.rpc('check_rate_limit', {
        _user_id: userId,
        _action_type: 'anthropic_chat',
        _max_attempts: 30,
        _window_minutes: 1,
      });
      if (rlErr) {
        console.error('rate_limit_rpc_failed', rlErr);
        return new Response(JSON.stringify({ error: 'Rate limiter unavailable' }), {
          status: 429,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (allowed === false) {
        return new Response(JSON.stringify({ error: 'Rate limit exceeded' }), {
          status: 429,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    const ANTHROPIC_API_KEY = Deno.env.get('ANTHROPIC_API_KEY');
    if (!ANTHROPIC_API_KEY) {
      return new Response(JSON.stringify({ error: 'ANTHROPIC_API_KEY not configured' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const {
      messages = [],
      system,
      model = 'claude-sonnet-4-5-20250929',
      max_tokens = 1024,
      stream = true,
      temperature,
    } = body ?? {};

    if (!Array.isArray(messages) || messages.length === 0) {
      return new Response(JSON.stringify({ error: 'messages array is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Allowlist models to prevent attackers from selecting arbitrarily expensive ones.
    const MODEL_ALLOWLIST = new Set([
      'claude-haiku-3-5',
      'claude-3-5-haiku-20241022',
      'claude-sonnet-4-5-20250929',
      'claude-opus-4-5-20250929',
    ]);
    if (!MODEL_ALLOWLIST.has(model)) {
      return new Response(JSON.stringify({ error: `Model not allowed: ${model}` }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Clamp max_tokens to prevent cost runaways
    const safeMaxTokens = Math.min(Math.max(1, Number(max_tokens) || 1024), 4096);

    const payload: Record<string, unknown> = { model, max_tokens: safeMaxTokens, messages, stream };
    if (system) payload.system = system;
    if (typeof temperature === 'number') payload.temperature = temperature;

    const upstream = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!upstream.ok) {
      const text = await upstream.text();
      console.error('Anthropic error', upstream.status, text);
      return new Response(JSON.stringify({ error: 'Upstream service error', status: upstream.status }), {
        status: upstream.status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!stream) {
      const json = await upstream.text();
      return new Response(json, {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(upstream.body, {
      headers: { ...corsHeaders, 'Content-Type': 'text/event-stream' },
    });
  } catch (e) {
    console.error('anthropic-chat error', e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'Unknown error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
