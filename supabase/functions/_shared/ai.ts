// Shared AI helper — Lovable-runtime-free.
//
// Provider abstraction: OpenAI, Anthropic, Gemini (OpenAI-compatible endpoint).
//
// Features:
//  - Unified chat-completion shape (OpenAI schema in/out).
//  - Per-provider auth + endpoint.
//  - Retry on 429/5xx with jittered exponential backoff (max 2 retries).
//  - AbortController timeout (default 30s).
//  - Failover chain via opts.fallback.
//  - Audit logging to public.ai_audit_log (best-effort, never blocks the call).
//  - openAIClientConfig() helper for OpenAI-SDK consumers (e.g. vercel-ai-sdk).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";

export type Provider = "openai" | "anthropic" | "gemini";

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  name?: string;
  tool_call_id?: string;
  tool_calls?: unknown;
}

export interface InvokeAIOpts {
  provider?: Provider;
  model: string;
  messages: ChatMessage[];
  tools?: unknown[];
  temperature?: number;
  max_tokens?: number;
  timeoutMs?: number;
  fallback?: Provider[];
  callerFn?: string; // for audit log
  userId?: string;   // for audit log
}

const ENDPOINTS: Record<Provider, string> = {
  openai: "https://api.openai.com/v1/chat/completions",
  anthropic: "https://api.anthropic.com/v1/messages",
  // Gemini exposes an OpenAI-compatible endpoint — same schema as openai.
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
};

function pickProvider(opts: InvokeAIOpts): Provider {
  if (opts.provider) return opts.provider;
  const def = (Deno.env.get("AI_DEFAULT_PROVIDER") || "openai").toLowerCase() as Provider;
  return def in ENDPOINTS ? def : "openai";
}

function authHeader(p: Provider): Record<string, string> {
  if (p === "openai") {
    const k = Deno.env.get("OPENAI_API_KEY");
    if (!k) throw new Error("OPENAI_API_KEY not configured");
    return { Authorization: `Bearer ${k}` };
  }
  if (p === "anthropic") {
    const k = Deno.env.get("ANTHROPIC_API_KEY");
    if (!k) throw new Error("ANTHROPIC_API_KEY not configured");
    return { "x-api-key": k, "anthropic-version": "2023-06-01" };
  }
  if (p === "gemini") {
    const k = Deno.env.get("GEMINI_API_KEY");
    if (!k) throw new Error("GEMINI_API_KEY not configured");
    return { Authorization: `Bearer ${k}` };
  }
  return {};
}

function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }
function jitter(base: number) { return base + Math.floor(Math.random() * (base / 2)); }

// Best-effort audit log — never throw, never block.
async function logAudit(row: Record<string, unknown>): Promise<void> {
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return;
    const sb = createClient(url, key, { auth: { persistSession: false } });
    await sb.from("ai_audit_log").insert(row);
  } catch (e) {
    console.warn("[ai] audit log failed:", e);
  }
}

interface OpenAIShape {
  choices?: Array<{ message?: { content?: string; tool_calls?: unknown }; finish_reason?: string }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  [k: string]: unknown;
}

function anthropicToOpenAI(data: any): OpenAIShape {
  // Translate Anthropic /v1/messages response → OpenAI chat-completions shape.
  const content = Array.isArray(data?.content)
    ? data.content.filter((c: any) => c?.type === "text").map((c: any) => c.text).join("")
    : "";
  return {
    choices: [{ message: { content }, finish_reason: data?.stop_reason ?? "stop" }],
    usage: {
      prompt_tokens: data?.usage?.input_tokens,
      completion_tokens: data?.usage?.output_tokens,
      total_tokens: (data?.usage?.input_tokens ?? 0) + (data?.usage?.output_tokens ?? 0),
    },
  };
}

async function callOnce(p: Provider, opts: InvokeAIOpts): Promise<{ data: OpenAIShape; status: number }> {
  const url = ENDPOINTS[p];
  const headers: Record<string, string> = { "Content-Type": "application/json", ...authHeader(p) };
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), opts.timeoutMs ?? 30000);
  try {
    if (p === "anthropic") {
      // Split system messages out per Anthropic schema.
      const system = opts.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
      const messages = opts.messages
        .filter((m) => m.role !== "system")
        .map((m) => ({ role: m.role === "tool" ? "user" : m.role, content: m.content }));
      const body = {
        model: opts.model,
        system: system || undefined,
        messages,
        max_tokens: opts.max_tokens ?? 1024,
        temperature: opts.temperature,
      };
      const r = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: controller.signal });
      const raw = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`${p} ${r.status}: ${JSON.stringify(raw)}`);
      return { data: anthropicToOpenAI(raw), status: r.status };
    }
    const body: Record<string, unknown> = { model: opts.model, messages: opts.messages };
    if (opts.tools) body.tools = opts.tools;
    if (typeof opts.temperature === "number") body.temperature = opts.temperature;
    if (typeof opts.max_tokens === "number") body.max_tokens = opts.max_tokens;
    const r = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: controller.signal });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${p} ${r.status}: ${JSON.stringify(data)}`);
    return { data, status: r.status };
  } finally {
    clearTimeout(t);
  }
}

async function callWithRetry(p: Provider, opts: InvokeAIOpts): Promise<{ data: OpenAIShape; status: number; attempts: number }> {
  let attempts = 0;
  let lastErr: unknown = null;
  for (let i = 0; i < 3; i++) {
    attempts++;
    try {
      const r = await callOnce(p, opts);
      return { ...r, attempts };
    } catch (e: any) {
      lastErr = e;
      const msg = String(e?.message || "");
      const retriable = / (429|500|502|503|504)/.test(msg) || msg.includes("aborted") || msg.includes("ETIMEDOUT");
      if (!retriable || i === 2) break;
      await sleep(jitter(250 * (i + 1) * 4));
    }
  }
  throw lastErr;
}

/** Invoke a chat completion with optional failover + audit log. Returns OpenAI-shaped data. */
export async function invokeAI(opts: InvokeAIOpts): Promise<OpenAIShape> {
  const primary = pickProvider(opts);
  const chain: Provider[] = [primary, ...(opts.fallback ?? [])];
  let lastErr: unknown = null;
  const start = Date.now();
  for (let idx = 0; idx < chain.length; idx++) {
    const p = chain[idx];
    try {
      const { data, status } = await callWithRetry(p, opts);
      void logAudit({
        caller_fn: opts.callerFn || "unknown",
        provider: p,
        model: opts.model,
        status,
        latency_ms: Date.now() - start,
        prompt_tokens: data?.usage?.prompt_tokens ?? null,
        completion_tokens: data?.usage?.completion_tokens ?? null,
        total_tokens: data?.usage?.total_tokens ?? null,
        user_id: opts.userId ?? null,
        fallback_used: idx > 0,
      });
      return data;
    } catch (e) {
      console.warn(`[ai] provider ${p} failed:`, e);
      lastErr = e;
    }
  }
  void logAudit({
    caller_fn: opts.callerFn || "unknown",
    provider: chain[chain.length - 1],
    model: opts.model,
    status: 0,
    latency_ms: Date.now() - start,
    user_id: opts.userId ?? null,
    fallback_used: chain.length > 1,
    error: String((lastErr as any)?.message || lastErr || "unknown"),
  });
  throw lastErr ?? new Error("invokeAI: all providers failed");
}

/**
 * Build base URL + auth header set for OpenAI-SDK consumers (e.g. vercel-ai-sdk).
 */
export function openAIClientConfig(): { baseURL: string; apiKey: string; headers: Record<string, string>; provider: Provider } {
  const provider = (Deno.env.get("AI_DEFAULT_PROVIDER") || "openai").toLowerCase();
  if (provider === "gemini") {
    const k = Deno.env.get("GEMINI_API_KEY");
    if (!k) throw new Error("GEMINI_API_KEY not configured");
    return { baseURL: "https://generativelanguage.googleapis.com/v1beta/openai", apiKey: k, headers: {}, provider: "gemini" };
  }
  const k = Deno.env.get("OPENAI_API_KEY");
  if (!k) throw new Error("OPENAI_API_KEY not configured");
  return { baseURL: "https://api.openai.com/v1", apiKey: k, headers: {}, provider: "openai" };
}

/** Fire-and-forget audit hook for SDK consumers (e.g. streaming agents) that bypass invokeAI. */
export function logAiCall(row: { caller_fn: string; provider: Provider; model: string; status: number; latency_ms: number; user_id?: string; error?: string; fallback_used?: boolean; prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }) {
  void logAudit(row);
}
