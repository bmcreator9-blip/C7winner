import { useEffect, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { Sparkles, Send, Loader2, Bot, User as UserIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

const PRIMARY = "#ff8d2a";
const MINT = "#3dd9a6";
const CARD = "#1a1a1a";
const SURFACE = "#141414";
const BORDER = "rgba(255,141,42,0.18)";
const DIM = "#9aa0a6";

const RZP_SDK_URL = "https://checkout.razorpay.com/v1/checkout.js";
function loadRazorpay(): Promise<boolean> {
  return new Promise((resolve) => {
    if ((window as any).Razorpay) return resolve(true);
    const s = document.createElement("script");
    s.src = RZP_SDK_URL;
    s.async = true;
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
}

type Hint = { currency?: string; amount?: number };

export default function PaymentConcierge({ hint }: { hint?: Hint }) {
  const [token, setToken] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const launchedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setToken(data.session?.access_token ?? null));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setToken(s?.access_token ?? null));
    return () => sub.subscription.unsubscribe();
  }, []);

  const transport = useRef<DefaultChatTransport<any> | null>(null);
  if (token && !transport.current) {
    transport.current = new DefaultChatTransport({
      api: `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/payment-agent`,
      headers: () => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" }),
      body: { hint },
    });
  }

  const { messages, sendMessage, status, error } = useChat({
    transport: transport.current ?? new DefaultChatTransport({ api: "/noop" }),
    onError: (e) => toast.error(e.message || "Concierge unavailable"),
  });

  // Detect create_order tool results and auto-launch Razorpay
  useEffect(() => {
    for (const m of messages) {
      if (m.role !== "assistant") continue;
      for (const part of m.parts || []) {
        const p: any = part;
        if (p.type === "tool-create_order" && p.state === "output-available" && p.output?.ok) {
          const key = `${m.id}:${p.toolCallId}`;
          if (launchedRef.current.has(key)) continue;
          launchedRef.current.add(key);
          openRazorpay(p.output);
        }
      }
    }
  }, [messages]);

  async function openRazorpay(out: any) {
    const ok = await loadRazorpay();
    if (!ok) return toast.error("Failed to load Razorpay");
    const opts: any = {
      key: out.key_id,
      amount: out.amount_minor,
      currency: out.charge_currency,
      name: "DreamX Casino",
      description: `Add $${Number(out.usdt_credit).toFixed(2)} USDT`,
      image: "https://dreamcoin74.com/icon-512.png",
      order_id: out.order_id,
      theme: { color: PRIMARY },
      notes: { display_currency: out.display_currency, display_amount: String(out.display_amount) },
      handler: async (resp: any) => {
        try {
          const { data, error } = await supabase.functions.invoke("verify-razorpay-payment", {
            body: {
              razorpay_order_id: resp.razorpay_order_id,
              razorpay_payment_id: resp.razorpay_payment_id,
              razorpay_signature: resp.razorpay_signature,
            },
          });
          if (error || !data?.ok) toast.error(data?.error || "Verification pending — wallet credits in 30s");
          else toast.success(`Credited $${Number(data.amount_usdt).toFixed(2)} USDT`);
        } catch { toast.error("Verification failed — contact support"); }
      },
    };
    if (out.preferred_method && out.preferred_method !== "any") {
      const m: any = { upi: false, card: false, wallet: false, netbanking: false, emi: false, paylater: false };
      m[out.preferred_method] = true;
      opts.method = m;
    }
    const rzp = new (window as any).Razorpay(opts);
    rzp.on("payment.failed", (r: any) => {
      toast.error(r?.error?.description || "Payment failed");
      sendMessage({ text: `Payment failed: ${r?.error?.description || "unknown"} (code ${r?.error?.code || "n/a"}). Diagnose please.` });
    });
    rzp.open();
  }

  const busy = status === "submitted" || status === "streaming";
  const showStarters = messages.length === 0;

  function quick(t: string) { sendMessage({ text: t }); }
  function submit() {
    const t = input.trim(); if (!t) return;
    setInput(""); sendMessage({ text: t });
  }

  return (
    <div className="rounded-2xl overflow-hidden" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
      <div className="px-4 py-3 flex items-center gap-2" style={{ background: `linear-gradient(135deg, ${PRIMARY}1f, ${MINT}10)`, borderBottom: `1px solid ${BORDER}` }}>
        <div className="rounded-full p-1.5" style={{ background: `${PRIMARY}22` }}>
          <Sparkles className="h-3.5 w-3.5" style={{ color: PRIMARY }} />
        </div>
        <div>
          <div className="text-xs font-extrabold" style={{ fontFamily: "Syne, sans-serif" }}>AI Payment Concierge</div>
          <div className="text-[10px]" style={{ color: DIM }}>Owns Razorpay end-to-end · any currency · any method</div>
        </div>
      </div>

      <div className="max-h-72 overflow-y-auto px-3 py-3 space-y-2.5">
        {showStarters && (
          <div className="space-y-2">
            <div className="text-[11px] leading-relaxed" style={{ color: DIM }}>
              Hi! Tell me how much you want to add and in which currency. I’ll handle the rest — including
              UAE/USD/EUR auto-conversion to INR so payment always goes through.
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                "Add ₹500 via UPI",
                "Add $25 with card",
                "Add AED 100",
                "Which methods are available?",
              ].map(q => (
                <button key={q} onClick={() => quick(q)} disabled={busy}
                  className="text-[10px] px-2.5 py-1.5 rounded-full font-bold"
                  style={{ background: SURFACE, border: `1px solid ${BORDER}`, color: PRIMARY }}>
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map(m => {
          const text = (m.parts || []).map((p: any) => p.type === "text" ? p.text : "").join("");
          const toolParts = (m.parts || []).filter((p: any) => typeof p.type === "string" && p.type.startsWith("tool-"));
          return (
            <div key={m.id} className="flex gap-2">
              <div className="mt-0.5">
                {m.role === "assistant"
                  ? <Bot className="h-3.5 w-3.5" style={{ color: PRIMARY }} />
                  : <UserIcon className="h-3.5 w-3.5" style={{ color: MINT }} />}
              </div>
              <div className="flex-1 min-w-0">
                {text && <div className="text-[12px] leading-relaxed whitespace-pre-wrap" style={{ color: m.role === "assistant" ? "#f5f5f5" : MINT }}>{text}</div>}
                {toolParts.map((p: any, i: number) => {
                  const name = p.type.replace("tool-", "");
                  const state = p.state;
                  return (
                    <div key={i} className="mt-1.5 rounded-md px-2 py-1 text-[10px] inline-flex items-center gap-1.5"
                      style={{ background: SURFACE, border: `1px solid ${BORDER}`, color: DIM }}>
                      {state !== "output-available" && state !== "output-error"
                        ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <span style={{ color: state === "output-error" ? "#ef4444" : MINT }}>●</span>}
                      <span className="font-bold" style={{ color: PRIMARY }}>{name}</span>
                      {name === "create_order" && p.output?.ok && (
                        <span>· opening Razorpay…</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        {busy && (
          <div className="flex items-center gap-2 text-[11px]" style={{ color: DIM }}>
            <Loader2 className="h-3 w-3 animate-spin" /> thinking…
          </div>
        )}
        {error && <div className="text-[11px]" style={{ color: "#ef4444" }}>{error.message}</div>}
      </div>

      <div className="px-3 py-2 flex items-center gap-2" style={{ borderTop: `1px solid ${BORDER}`, background: SURFACE }}>
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") submit(); }}
          placeholder="Add $50 with card…"
          disabled={busy || !token}
          className="flex-1 bg-transparent text-[12px] outline-none"
          style={{ color: "#f5f5f5" }}
        />
        <button onClick={submit} disabled={busy || !input.trim() || !token}
          className="rounded-full h-7 w-7 flex items-center justify-center disabled:opacity-40"
          style={{ background: PRIMARY, color: "#0a0a0a" }}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
}
