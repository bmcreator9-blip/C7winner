// Phase 3 V2 — atomic bet pipeline using apply_ledger_entry (zero-race + idempotent).
// Game math mirrors legacy place-bet but money ops go through the ledger engine.
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createHmac } from "https://deno.land/std@0.177.0/node/crypto.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, idempotency-key, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const ALIAS_MAP: Record<string, string> = {
  // crash family (handled by crash-cashout-v2 separately, but legacy alias kept for compat)
  "crash": "crash", "aviator": "crash", "aviator-2": "crash", "aviator_2": "crash",
  "jetx": "crash", "jet-x": "crash", "aviatrix": "crash",
  "canado": "crash", "zeppelin": "crash", "cricket-x": "crash", "cricket_x": "crash",
  // instant
  "mines": "mines", "dice": "dice", "plinko": "plinko", "wheel": "wheel",
  "limbo": "limbo", "hilo": "hilo", "keno": "keno", "coinflip": "coinflip",
  "jhandi-munda": "dice",
  // slots
  "gates-olympus": "slots", "gates_of_olympus": "slots", "sweet-bonanza": "slots",
  "fruit-party": "slots", "big-bass": "slots", "starlight": "slots", "wolf-gold": "slots",
  "wild-ape": "slots", "book-of-dead": "slots", "starburst": "slots", "buffalo-king": "slots",
  // card table
  "teen-patti": "teen_patti", "andar-bahar": "andar_bahar", "dragon-tiger": "dragon_tiger",
  "ludo": "coinflip", "rummy": "rummy",
  "call-break": "rummy",
  "blackjack": "blackjack", "baccarat": "baccarat",
  // fishing
  "happy-fishing": "fishing", "ocean-king": "fishing", "fish-hunter": "fishing",
  "deep-sea": "fishing", "bomb-fishing": "fishing", "dragon-king": "fishing",
  // wheel game
  "wheel-game": "wheel",
  "uono": "uono_reels",
};

function generateResult(serverSeed: string, clientSeed: string, nonce: number): number {
  const h = createHmac("sha256", serverSeed); h.update(`${clientSeed}:${nonce}`);
  return parseInt(h.digest("hex").substring(0, 8), 16) / 0xFFFFFFFF;
}
function rngStream(serverSeed: string, clientSeed: string, nonce: number): () => number {
  let i = 0;
  return () => {
    const h = createHmac("sha256", serverSeed); h.update(`${clientSeed}:${nonce}:${i++}`);
    return parseInt(h.digest("hex").substring(0, 8), 16) / 0xFFFFFFFF;
  };
}

// ---- game maths (lifted from legacy place-bet) ----
const SLOT_SYMBOLS = ["🍒","🍋","🍊","🔔","⭐","💎","7️⃣"];
const SLOT_PAYOUTS: Record<string,number> = {"🍒":5,"🍋":8,"🍊":10,"🔔":15,"⭐":25,"💎":50,"7️⃣":100};
function calcSlots(rng:()=>number){const r=[0,1,2].map(()=>SLOT_SYMBOLS[Math.floor(rng()*SLOT_SYMBOLS.length)]);const all=r[0]===r[1]&&r[1]===r[2];const two=!all&&(r[0]===r[1]||r[1]===r[2]||r[0]===r[2]);const m=all?SLOT_PAYOUTS[r[0]]:two?1.5:0;return{reels:r,multiplier:m,isWin:m>0};}
function calcDice(raw:number,target:number,isOver:boolean){const v=Math.floor(raw*10001)/100;const w=isOver?v>target:v<target;const c=isOver?(100-target)/100:target/100;return{value:v,target,isOver,isWin:w,multiplier:w?Math.floor((0.96/c)*100)/100:0};}
function calcCoinflip(raw:number,choice:string){const r=raw<0.5?"heads":"tails";const w=r===choice;return{result:r,choice,isWin:w,multiplier:w?1.92:0};}
function calcPlinko(raw:number,risk:string){const t:Record<string,number[]>={low:[1.2,1.1,1,0.8,0.5,0.3,0.5,0.8,1,1.1,1.2],medium:[3,1.5,1.2,0.8,0.5,0.2,0.5,0.8,1.2,1.5,3],high:[10,3,1.5,0.8,0.3,0.1,0.3,0.8,1.5,3,10]};const mults=t[risk]||t.medium;let p=0,s=raw;for(let i=0;i<12;i++){s=(s*16807+0.5)%1;p+=s<0.5?-1:1}const slot=Math.min(mults.length-1,Math.floor(((p+12)/24)*mults.length));return{slot,risk,multiplier:mults[slot],isWin:mults[slot]>1};}
function calcLimbo(raw:number,target:number){const houseEdge=0.04;const res=Math.max(1,Math.floor((1/(1-raw*(1-houseEdge)))*100)/100);const w=res>=target;return{result_multiplier:res,target_multiplier:target,isWin:w,multiplier:w?target:0};}
const WHEEL_M=[0,1.2,0,1.5,0,2,0,3,0,5,0,1.2,0,1.5,0,2,0,10,0,1.5];
function calcWheel(raw:number){const idx=Math.floor(raw*WHEEL_M.length);return{segment:idx,multiplier:WHEEL_M[idx],isWin:WHEEL_M[idx]>0};}
const KENO_T:Record<number,Record<number,number>>={1:{1:3.75},2:{1:1,2:8.5},3:{1:0,2:2.5,3:25},4:{1:0,2:1.5,3:8,4:75},5:{1:0,2:1,3:3.5,4:18,5:200},6:{1:0,2:0,3:2.5,4:8,5:50,6:500},7:{1:0,2:0,3:1.5,4:5,5:20,6:100,7:1000},8:{1:0,2:0,3:1,4:3,5:12,6:50,7:250,8:2000},9:{1:0,2:0,3:0,4:2,5:6,6:25,7:100,8:500,9:5000},10:{1:0,2:0,3:0,4:1.5,5:4,6:15,7:50,8:250,9:1000,10:10000}};
function calcKeno(raw:number,picks:number[]){let s=raw;const drawn:number[]=[];while(drawn.length<10){s=(s*16807+0.5)%1;const n=Math.floor(s*40)+1;if(!drawn.includes(n))drawn.push(n)}const hits=picks.filter(p=>drawn.includes(p)).length;const m=KENO_T[picks.length]?.[hits]??0;return{drawn,picks,hits,multiplier:m,isWin:m>0};}

// Cards
function buildDeck(rng:()=>number){const d:number[]=[];for(let i=0;i<52;i++)d.push(i);for(let i=d.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[d[i],d[j]]=[d[j],d[i]]}return d}
function bjV(c:number){const v=(c%13)+1;if(v===1)return 11;return v>=10?10:v}
function bjScore(cs:number[]){let t=cs.reduce((s,c)=>s+bjV(c),0);let a=cs.filter(c=>(c%13)+1===1).length;while(t>21&&a>0){t-=10;a--}return t}
function calcBlackjack(rng:()=>number){const d=buildDeck(rng);const p=[d[0],d[2]],de=[d[1],d[3]];let i=4;while(bjScore(p)<17)p.push(d[i++]);while(bjScore(de)<17)de.push(d[i++]);const ps=bjScore(p),ds=bjScore(de);const pbj=p.length===2&&ps===21,dbj=de.length===2&&ds===21;let m=0,o="lose";if(ps>21){m=0;o="bust"}else if(pbj&&!dbj){m=2.5;o="blackjack"}else if(ds>21||ps>ds){m=1.92;o="win"}else if(ps===ds){m=1;o="push"}return{player:p,dealer:de,player_score:ps,dealer_score:ds,multiplier:m,isWin:m>=1.92,outcome:o}}
function bcV(c:number){const v=(c%13)+1;return v>=10?0:v}
function calcBaccarat(rng:()=>number,side:string){const d=buildDeck(rng);const p=[d[0],d[2]],b=[d[1],d[3]];let i=4;let pt=(bcV(p[0])+bcV(p[1]))%10;let bt=(bcV(b[0])+bcV(b[1]))%10;if(pt<8&&bt<8){let pT:number|null=null;if(pt<=5){pT=d[i++];p.push(pT);pt=(pt+bcV(pT))%10}const bD=pT===null?bt<=5:bt<=2||(bt===3&&bcV(pT)!==8)||(bt===4&&bcV(pT)>=2&&bcV(pT)<=7)||(bt===5&&bcV(pT)>=4&&bcV(pT)<=7)||(bt===6&&bcV(pT)>=6&&bcV(pT)<=7);if(bD){const c=d[i++];b.push(c);bt=(bt+bcV(c))%10}}const w=pt>bt?"player":bt>pt?"banker":"tie";let m=0;if(side===w){m=w==="player"?2:w==="banker"?1.95:9}else if(w==="tie"&&side!=="tie")m=1;return{player:p,banker:b,player_total:pt,banker_total:bt,winner:w,side,multiplier:m,isWin:m>=1.95}}
function tpRank(cs:number[]){const v=cs.map(c=>(c%13)+1).sort((a,b)=>a-b);const su=cs.map(c=>Math.floor(c/13));const tr=v[0]===v[1]&&v[1]===v[2];const fl=su[0]===su[1]&&su[1]===su[2];const sq=(v[1]===v[0]+1&&v[2]===v[1]+1)||(v[0]===1&&v[1]===12&&v[2]===13);const pa=!tr&&(v[0]===v[1]||v[1]===v[2]);if(tr)return{r:5,h:v[2]};if(sq&&fl)return{r:4,h:v[2]};if(sq)return{r:3,h:v[2]};if(fl)return{r:2,h:v[2]};if(pa)return{r:1,h:v[1]===v[2]?v[1]:v[0]};return{r:0,h:v[2]}}
function calcTeenPatti(rng:()=>number){const d=buildDeck(rng);const p=[d[0],d[2],d[4]],de=[d[1],d[3],d[5]];const pr=tpRank(p),dr=tpRank(de);const w=pr.r>dr.r||(pr.r===dr.r&&pr.h>dr.h);const t=pr.r===dr.r&&pr.h===dr.h;const m=t?1:w?1.95:0;return{player:p,dealer:de,outcome:t?"tie":w?"win":"lose",multiplier:m,isWin:m>=1.95}}
function calcAndarBahar(rng:()=>number,side:string){const d=buildDeck(rng);const j=d[0];const jr=(j%13)+1;const a:number[]=[],b:number[]=[];let ws:"andar"|"bahar"="andar";let i=1;let t:"andar"|"bahar"="andar";while(i<52){const c=d[i++];if(t==="andar")a.push(c);else b.push(c);if((c%13)+1===jr){ws=t;break}t=t==="andar"?"bahar":"andar"}const w=side===ws;const m=w?(ws==="andar"?1.9:2):0;return{joker:j,andar:a,bahar:b,winning_side:ws,side,multiplier:m,isWin:w}}
function calcDragonTiger(rng:()=>number,side:string){const d=buildDeck(rng);const dr=d[0],ti=d[1];const drR=(dr%13)+1,tiR=(ti%13)+1;const w=drR>tiR?"dragon":tiR>drR?"tiger":"tie";let m=0;if(side===w)m=w==="tie"?8:1.95;else if(w==="tie")m=0.5;return{dragon:dr,tiger:ti,winner:w,side,multiplier:m,isWin:m>=1.95}}
function calcRummy(rng:()=>number){const d=buildDeck(rng);const p=d.slice(0,5),de=d.slice(5,10);const score=(cs:number[])=>{const v=cs.map(c=>(c%13)+1).sort((a,b)=>a-b);let s=v.reduce((a,b)=>a+b,0);const co:Record<number,number>={};for(const x of v)co[x]=(co[x]||0)+1;for(const c of Object.values(co)){if(c===2)s+=15;if(c===3)s+=40;if(c===4)s+=100}let r=1,mr=1;for(let i=1;i<v.length;i++){if(v[i]===v[i-1]+1){r++;mr=Math.max(mr,r)}else if(v[i]!==v[i-1])r=1}if(mr>=3)s+=mr*12;const su=cs.map(c=>Math.floor(c/13));if(su.every(x=>x===su[0]))s+=30;return s};const ps=score(p),ds=score(de);const w=ps>ds,t=ps===ds;const m=t?1:w?1.95:0;return{player:p,dealer:de,player_score:ps,dealer_score:ds,multiplier:m,isWin:m>=1.95}}
function calcFishing(raw:number,theme:string){const tbl=[{id:"minnow",icon:"🐟",mult:1.5,c:0.4},{id:"salmon",icon:"🐠",mult:3,c:0.3},{id:"swordfish",icon:"🗡️",mult:8,c:0.2},{id:"shark",icon:"🦈",mult:20,c:0.08},{id:"dragon",icon:"🐉",mult:50,c:0.02}];let cum=0,caught=tbl[0];for(const f of tbl){cum+=f.c;if(raw<cum){caught=f;break}}return{theme,fish:caught.id,fish_icon:caught.icon,multiplier:caught.mult,isWin:true}}

// UONO Slot Winner
const UONO_SYMBOLS = ["♥","♦","♣","♠","★","◆","✦"];
const UONO_PAYOUTS:Record<string,number> = {"♥":4,"♦":5,"♣":8,"♠":12,"★":20,"◆":40,"✦":100};
function calcUonoReels(rng:()=>number){
  const reels = [0,1,2].map(()=>UONO_SYMBOLS[Math.floor(rng()*UONO_SYMBOLS.length)]);
  const all = reels[0]===reels[1]&&reels[1]===reels[2];
  const two = !all&&(reels[0]===reels[1]||reels[1]===reels[2]||reels[0]===reels[2]);
  const m = all? UONO_PAYOUTS[reels[0]] : two? 1.4 : 0;
  return {reels, multiplier:m, isWin:m>0};
}
function calcUonoCards(rng:()=>number, pick:number){
  // 4 cards face down, 2 winning. Pick wins on a winning card.
  const winSet = new Set<number>();
  while (winSet.size<2) winSet.add(Math.floor(rng()*4));
  const wins = winSet.has(pick);
  // ~95% RTP on 50% true win-rate → 1.9x
  return {cards:Array.from(winSet).sort(), pick, isWin:wins, multiplier: wins? 1.9 : 0};
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) throw new Error("Unauthorized");
    const token = authHeader.replace("Bearer ", "");
    const { data: ud } = await supabase.auth.getUser(token);
    const userId = ud?.user?.id;
    if (!userId) throw new Error("Unauthorized");

    const body = await req.json();
    const idemKey = body.idempotency_key || req.headers.get("idempotency-key");
    if (!idemKey) throw new Error("idempotency_key required");

    const rawType = String(body.game_type || "").toLowerCase();
    const game_type = ALIAS_MAP[rawType] || rawType;
    const bet_amount = Number(body.bet_amount);
    const game_params = body.game_params || {};

    if (!Number.isFinite(bet_amount) || bet_amount <= 0) throw new Error("Invalid bet amount");

    // Config / rate limit
    const { data: cfg } = await supabase.from("admin_casino_config").select("*").eq("id","default").maybeSingle();
    const minBet = Number(cfg?.min_bet ?? 0.1);
    const maxBet = Number(cfg?.max_bet ?? 10000);
    if (bet_amount < minBet) throw new Error(`Minimum bet is ${minBet} USDT`);
    if (bet_amount > maxBet) throw new Error(`Maximum bet is ${maxBet} USDT`);
    if (cfg?.maintenance_mode) throw new Error("Maintenance mode");
    const { data: rlOk } = await supabase.rpc("check_bet_rate_limit", { p_user_id: userId });
    if (rlOk === false) {
      return new Response(JSON.stringify({ success:false, error:"Rate limited: max 10 bets/minute" }),
        { status: 429, headers: { ...corsHeaders, "Content-Type":"application/json" }});
    }

    // Reserve nonce
    let { data: seedRows } = await supabase.rpc("reserve_fair_seed_nonce", { p_user_id: userId });
    let seed = Array.isArray(seedRows) ? seedRows[0] : seedRows;
    if (!seed) {
      const serverSeed = crypto.randomUUID() + crypto.randomUUID();
      const hash = createHmac("sha256", serverSeed).digest("hex");
      await supabase.from("fair_seeds").insert({ user_id: userId, server_seed: serverSeed, server_seed_hash: hash, client_seed: "default", nonce: 0 });
      ({ data: seedRows } = await supabase.rpc("reserve_fair_seed_nonce", { p_user_id: userId }));
      seed = Array.isArray(seedRows) ? seedRows[0] : seedRows;
      if (!seed) throw new Error("Failed to reserve fair seed");
    }
    const raw = generateResult(seed.server_seed, seed.client_seed, seed.reserved_nonce);
    const rng = rngStream(seed.server_seed, seed.client_seed, seed.reserved_nonce);

    let multiplier = 0, isWin = false, gameResult: Record<string, unknown> = {};
    switch (game_type) {
      case "crash": {
        // Crash is settled separately via crash-settle-v2 (manual OR auto cashout).
        // Here we only generate the crash point + debit the bet. No win credit.
        const houseEdge = 0.04;
        const crashPoint = Math.max(1.0, Math.floor((1/(1 - raw*(1 - houseEdge)))*100)/100);
        const cashoutAt = Number(game_params?.auto_cashout) || null;
        isWin = false;
        multiplier = 0;
        gameResult = { crash_point: crashPoint, cashout_at: cashoutAt, pending_settle: true };
        break;
      }
      case "dice": { const r=calcDice(raw,Number(game_params.target??50),game_params.is_over!==false); multiplier=r.multiplier;isWin=r.isWin;gameResult=r; break; }
      case "coinflip": { const r=calcCoinflip(raw,String(game_params.choice??"heads")); multiplier=r.multiplier;isWin=r.isWin;gameResult=r; break; }
      case "plinko": { const r=calcPlinko(raw,String(game_params.risk??"medium")); multiplier=r.multiplier;isWin=r.isWin;gameResult=r; break; }
      case "limbo": { const r=calcLimbo(raw,Number(game_params.target_multiplier??2)); multiplier=r.multiplier;isWin=r.isWin;gameResult=r; break; }
      case "wheel": { const r=calcWheel(raw); multiplier=r.multiplier;isWin=r.isWin;gameResult=r; break; }
      case "keno": {
        const picks=(game_params.picks||[]).map((n:any)=>Number(n));
        if (picks.length<1||picks.length>10) throw new Error("Pick 1-10 numbers");
        const r=calcKeno(raw,picks); multiplier=r.multiplier;isWin=r.isWin;gameResult=r; break;
      }
      case "mines": throw new Error("Use mines-start-v2 for Mines");
      case "hilo": throw new Error("Use legacy place-bet for Hi-Lo sessions");
      case "slots": { const r=calcSlots(rng); multiplier=r.multiplier;isWin=r.isWin;gameResult={reels:r.reels}; break; }
      case "blackjack": { const r=calcBlackjack(rng); multiplier=r.multiplier;isWin=r.isWin;gameResult=r; break; }
      case "baccarat": { const r=calcBaccarat(rng,String(game_params.side??"player")); multiplier=r.multiplier;isWin=r.isWin;gameResult=r; break; }
      case "teen_patti": { const r=calcTeenPatti(rng); multiplier=r.multiplier;isWin=r.isWin;gameResult=r; break; }
      case "andar_bahar": { const r=calcAndarBahar(rng,String(game_params.side??"andar")); multiplier=r.multiplier;isWin=r.isWin;gameResult=r; break; }
      case "dragon_tiger": { const r=calcDragonTiger(rng,String(game_params.side??"dragon")); multiplier=r.multiplier;isWin=r.isWin;gameResult=r; break; }
      case "rummy": { const r=calcRummy(rng); multiplier=r.multiplier;isWin=r.isWin;gameResult=r; break; }
      case "fishing": { const r=calcFishing(raw,String(game_params.theme??"ocean")); multiplier=r.multiplier;isWin=r.isWin;gameResult=r; break; }
      case "uono_reels": { const r=calcUonoReels(rng); multiplier=r.multiplier;isWin=r.isWin;gameResult={reels:r.reels}; break; }
      case "uono_cards": { const r=calcUonoCards(rng,Number(game_params.pick??0)); multiplier=r.multiplier;isWin=r.isWin;gameResult=r; break; }
      default: throw new Error(`Game type '${game_type}' not supported on v2`);
    }

    const payout = multiplier > 0 ? Number((bet_amount * multiplier).toFixed(8)) : 0;

    // Persist session (completed since all v2-routed games are instant)
    const { data: session, error: sessErr } = await supabase
      .from("game_sessions")
      .insert({
        user_id: userId, game_type, status: "completed",
        server_seed: seed.server_seed, server_seed_hash: seed.server_seed_hash,
        client_seed: seed.client_seed, nonce: seed.reserved_nonce,
        bet_amount, multiplier, payout, profit: payout - bet_amount,
        game_data: gameResult, completed_at: new Date().toISOString(),
      })
      .select().single();
    if (sessErr) throw new Error(sessErr.message);

    // Atomic bet debit via ledger (uses idemKey + ":bet")
    try {
      await supabase.rpc("apply_ledger_entry", {
        p_user_id: userId,
        p_amount: -bet_amount,
        p_type: "bet",
        p_reference_id: session.id,
        p_idempotency_key: `${idemKey}:bet`,
        p_description: `${game_type} bet`,
        p_game_type: game_type,
      });
    } catch (e: any) {
      const m = String(e.message || "");
      if (/INSUFFICIENT_BALANCE/.test(m)) {
        const { data: w } = await supabase.from("casino_wallets").select("balance").eq("user_id",userId).eq("currency","USDT").maybeSingle();
        return new Response(JSON.stringify({ success:false, code:"INSUFFICIENT_BALANCE", have:Number(w?.balance??0), need:bet_amount, error:m }),
          { status: 400, headers: { ...corsHeaders, "Content-Type":"application/json" }});
      }
      throw e;
    }

    // Credit win
    let newBalance: number | null = null;
    if (payout > 0) {
      const { data: nb } = await supabase.rpc("apply_ledger_entry", {
        p_user_id: userId,
        p_amount: payout,
        p_type: "win",
        p_reference_id: session.id,
        p_idempotency_key: `${idemKey}:win`,
        p_description: `${game_type} win @ ${multiplier}x`,
        p_game_type: game_type,
      });
      newBalance = Number(nb);
    } else {
      const { data: w } = await supabase.from("casino_wallets").select("balance").eq("user_id",userId).eq("currency","USDT").maybeSingle();
      newBalance = Number(w?.balance ?? 0);
    }

    return new Response(JSON.stringify({
      success: true,
      session_id: session.id,
      game_type,
      multiplier,
      payout,
      is_win: isWin,
      new_balance: newBalance,
      result: gameResult,
    }), { headers: { ...corsHeaders, "Content-Type":"application/json" }});

  } catch (e: any) {
    const msg = String(e?.message || "Unknown error");
    const status = /Unauthorized/i.test(msg) ? 401
                 : /Invalid|Minimum|Maximum|required|not supported|Rate limited/i.test(msg) ? 400
                 : 500;
    return new Response(JSON.stringify({ success: false, error: msg }),
      { status, headers: { ...corsHeaders, "Content-Type":"application/json" }});
  }
});
