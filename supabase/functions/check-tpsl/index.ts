import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

interface Position {
  id: string;
  user_id: string;
  symbol: string;
  position_type: 'long' | 'short';
  size: number;
  entry_price: number;
  leverage: number;
  margin: number;
  take_profit: number | null;
  stop_loss: number | null;
  status: string;
}

// Map trading symbols to CoinGecko IDs
const SYMBOL_TO_COINGECKO: Record<string, string> = {
  BTCUSD: 'bitcoin',
  ETHUSD: 'ethereum',
  BNBUSD: 'binancecoin',
  SOLUSD: 'solana',
  XRPUSD: 'ripple',
  ADAUSD: 'cardano',
  DOGEUSD: 'dogecoin',
  TRXUSD: 'tron',
  MATICUSD: 'matic-network',
  AVAXUSD: 'avalanche-2',
  LTCUSD: 'litecoin',
  DOTUSD: 'polkadot',
};

async function fetchServerSidePrices(symbols: string[]): Promise<Record<string, number>> {
  const ids = symbols
    .map((s) => SYMBOL_TO_COINGECKO[s])
    .filter(Boolean)
    .join(',');
  if (!ids) return {};
  const res = await fetch(
    `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd`,
    { headers: { Accept: 'application/json' } }
  );
  if (!res.ok) {
    throw new Error(`Price oracle failed: ${res.status}`);
  }
  const data = await res.json();
  const out: Record<string, number> = {};
  for (const sym of symbols) {
    const cgId = SYMBOL_TO_COINGECKO[sym];
    if (cgId && data[cgId]?.usd) {
      out[sym] = Number(data[cgId].usd);
    }
  }
  return out;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const token = authHeader.replace('Bearer ', '');
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const authClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    // Verify JWT signature via Supabase Auth — getClaims() decodes locally and can be forged.
    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    const { data: userData, error: userErr } = await supabase.auth.getUser(token);
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const userId = userData.user.id;

    const { data: positions, error: fetchError } = await supabase
      .from('trading_positions')
      .select('*')
      .eq('status', 'open')
      .eq('user_id', userId)
      .or('take_profit.not.is.null,stop_loss.not.is.null');

    if (fetchError) throw fetchError;

    // SECURITY: fetch prices server-side from a trusted oracle. Never accept client prices.
    const symbols = Array.from(new Set((positions || []).map((p) => p.symbol)));
    const prices = await fetchServerSidePrices(symbols);

    const closedPositions: string[] = [];

    for (const position of (positions || []) as Position[]) {
      const currentPrice = prices[position.symbol];
      if (!currentPrice) continue;

      let shouldClose = false;
      let closeReason = '';
      let closedPrice = currentPrice;

      if (position.take_profit) {
        if (position.position_type === 'long' && currentPrice >= position.take_profit) {
          shouldClose = true; closeReason = 'take_profit'; closedPrice = position.take_profit;
        } else if (position.position_type === 'short' && currentPrice <= position.take_profit) {
          shouldClose = true; closeReason = 'take_profit'; closedPrice = position.take_profit;
        }
      }
      if (!shouldClose && position.stop_loss) {
        if (position.position_type === 'long' && currentPrice <= position.stop_loss) {
          shouldClose = true; closeReason = 'stop_loss'; closedPrice = position.stop_loss;
        } else if (position.position_type === 'short' && currentPrice >= position.stop_loss) {
          shouldClose = true; closeReason = 'stop_loss'; closedPrice = position.stop_loss;
        }
      }

      if (shouldClose) {
        const priceChange = position.position_type === 'long'
          ? closedPrice - position.entry_price
          : position.entry_price - closedPrice;
        const realizedPnl = priceChange * position.size * position.leverage;

        const { error: updateError } = await supabase
          .from('trading_positions')
          .update({
            status: 'closed',
            closed_at: new Date().toISOString(),
            closed_price: closedPrice,
            realized_pnl: realizedPnl,
          })
          .eq('id', position.id);

        if (!updateError) {
          // Credit/debit casino wallet: return margin + realized pnl
          const settlement = Number(position.margin) + Number(realizedPnl);
          await supabase.rpc('update_casino_balance', {
            p_user_id: position.user_id,
            p_amount: settlement,
            p_type: realizedPnl >= 0 ? 'trade_win' : 'trade_loss',
            p_reference_id: position.id,
            p_description: `${closeReason} on ${position.symbol} @ ${closedPrice}`,
          });
          closedPositions.push(position.id);
        }
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        checked: positions?.length || 0,
        closed: closedPositions.length,
        closedPositions,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error in check-tpsl:', error);
    return new Response(JSON.stringify({ error: 'Internal error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
