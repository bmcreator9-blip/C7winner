// Shared Telegram helper — Lovable-runtime-free.
//
// Transport: direct Telegram Bot API using TELEGRAM_BOT_TOKEN.
//
// Features:
//   - exponential backoff with jitter
//   - Telegram 429 retry_after handling
//   - fire-and-forget delivery audit log
//   - dead-letter persistence after final failure
//
// Never throws. Callers receive a structured TgSendResult.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";

const BOT_API_BASE = "https://api.telegram.org";

export type TgSendExtra = Record<string, unknown>;
export interface TgSendResult {
  ok: boolean;
  status: number;
  body?: unknown;
  error?: string;
  via: "bot-api" | "skipped";
  attempts: number;
}

const MAX_ATTEMPTS = 4;

function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }
function jitter(base: number) { return base + Math.floor(Math.random() * Math.min(500, base)); }

function withTimeout<T>(p: Promise<T>, ms = 15000): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`telegram timeout ${ms}ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}


async function audit(row: Record<string, unknown>) {
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return;
    const s = createClient(url, key, { auth: { persistSession: false } });
    await s.from("telegram_delivery_log").insert(row);
  } catch (e) {
    console.warn("[telegram] audit insert failed", e);
  }
}

async function deadLetter(row: Record<string, unknown>) {
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return;
    const s = createClient(url, key, { auth: { persistSession: false } });
    await s.from("telegram_dead_letter").insert(row);
  } catch (e) {
    console.warn("[telegram] dead-letter insert failed", e);
  }
}

async function sendOnce(url: string, headers: Record<string, string>, body: string) {
  const r = await withTimeout(fetch(url, { method: "POST", headers, body }));
  let json: any = null;
  try { json = await r.json(); } catch { /* */ }
  return { status: r.status, json };
}

async function callBotApi(method: string, payload: string) {
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN not set");
  return await sendOnce(
    `${BOT_API_BASE}/bot${token}/${method}`,
    { "Content-Type": "application/json" },
    payload,
  );
}


/**
 * Core resilient sender. Used by sendTelegramMessage and telegramApi.
 */
async function resilientCall(method: string, payloadObj: Record<string, unknown>, source?: string): Promise<TgSendResult> {
  const payload = JSON.stringify(payloadObj);
  const transport: TgSendResult["via"] = "bot-api";
  const hasBotToken = !!Deno.env.get("TELEGRAM_BOT_TOKEN");

  if (!hasBotToken) {
    const res: TgSendResult = { ok: false, status: 0, error: "TELEGRAM_BOT_TOKEN not configured", via: "skipped", attempts: 0 };
    audit({ chat_id: payloadObj.chat_id ?? null, method, ok: false, status: 0, attempt: 0, transport: "skipped", source, error: res.error });
    return res;
  }

  let lastStatus = 0;
  let lastBody: any = null;
  let lastErr: string | undefined;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const started = Date.now();
    try {
      const { status, json } = await callBotApi(method, payload);
      lastStatus = status; lastBody = json;
      const latency = Date.now() - started;

      if (status >= 200 && status < 300) {
        audit({ chat_id: payloadObj.chat_id ?? null, method, ok: true, status, attempt, transport, source, latency_ms: latency });
        return { ok: true, status, body: json, via: transport, attempts: attempt };
      }

      // 429 → honour retry_after
      if (status === 429) {
        const retryAfter = Number(json?.parameters?.retry_after ?? 1);
        lastErr = `429 retry_after=${retryAfter}`;
        audit({ chat_id: payloadObj.chat_id ?? null, method, ok: false, status, attempt, transport, source, error: lastErr, latency_ms: latency });
        if (attempt < MAX_ATTEMPTS) { await sleep(jitter(retryAfter * 1000)); continue; }
      } else if (status >= 500 || status === 0) {
        lastErr = `${transport} ${status}`;
        audit({ chat_id: payloadObj.chat_id ?? null, method, ok: false, status, attempt, transport, source, error: lastErr, latency_ms: latency });
        if (attempt < MAX_ATTEMPTS) { await sleep(jitter(2 ** attempt * 500)); continue; }
      } else {
        // 4xx non-429 → non-retryable
        lastErr = `${transport} ${status}`;
        audit({ chat_id: payloadObj.chat_id ?? null, method, ok: false, status, attempt, transport, source, error: lastErr, latency_ms: latency });
        break;
      }
    } catch (e) {
      lastErr = String(e?.message ?? e);
      audit({ chat_id: payloadObj.chat_id ?? null, method, ok: false, status: 0, attempt, transport, source, error: lastErr, latency_ms: Date.now() - started });
      if (attempt < MAX_ATTEMPTS) await sleep(jitter(2 ** attempt * 500));
    }
  }

  await deadLetter({
    chat_id: payloadObj.chat_id ?? null,
    method,
    payload: payloadObj,
    source: source ?? null,
    last_error: lastErr ?? "unknown",
    attempts: MAX_ATTEMPTS,
    last_status: lastStatus,
  });

  return { ok: false, status: lastStatus, body: lastBody, error: lastErr, via: transport, attempts: MAX_ATTEMPTS };
}

export async function sendTelegramMessage(
  chatId: string | number,
  text: string,
  extra: TgSendExtra = {},
  source?: string,
): Promise<TgSendResult> {
  return await resilientCall("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...extra,
  }, source);
}

export async function sendTelegramIfConfigured(chatId: string | number | null | undefined, text: string, extra: TgSendExtra = {}, source?: string): Promise<TgSendResult | null> {
  if (!chatId) return null;
  return await sendTelegramMessage(chatId, text, extra, source);
}

export async function telegramApi(method: string, body: Record<string, unknown> = {}, source?: string): Promise<{ ok: boolean; status: number; data: unknown; via: TgSendResult["via"]; attempts: number }> {
  const r = await resilientCall(method, body, source);
  return { ok: r.ok, status: r.status, data: r.body, via: r.via, attempts: r.attempts };
}

/**
 * Derive the inbound webhook secret from TELEGRAM_BOT_TOKEN.
 */
export async function deriveTelegramWebhookSecret(): Promise<string | null> {
  const key = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!key) return null;
  const data = new TextEncoder().encode(`telegram-webhook:${key}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function safeEqual(a: string | null, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function telegramConfigured(): boolean {
  return !!Deno.env.get("TELEGRAM_BOT_TOKEN");
}
