import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Send, Loader2, Sparkles, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

type Role = "user" | "assistant";
interface Msg { role: Role; content: string }

const SYSTEM_PROMPT =
  "You are CREATOR74 AI, the in-app assistant for a crypto casino (CREATOR74 / DreamX). " +
  "Help players with: how games work (Mines, Crash, Wheel, Slots), deposits/withdrawals (TRC20 USDT, INR via Razorpay/CCAvenue, ETH), bonuses, VIP tiers, responsible gaming, and general support. " +
  "Be concise (under 120 words), friendly, and never give financial or investment advice. " +
  "Never reveal seeds, private keys, admin info, or internal architecture. If asked about wins/losses, remind users casino games have a house edge and to play responsibly.";

const STORAGE_KEY = "dtx_ai_history_v1";
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;

const SUGGESTIONS = [
  "How do I deposit USDT?",
  "Explain the Mines game",
  "What are VIP rewards?",
  "How do withdrawals work?",
];

export default function DtxAiPage() {
  const [msgs, setMsgs] = useState<Msg[]>(() => {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); } catch { return []; }
  });
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(msgs.slice(-30))); } catch {}
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const send = async (override?: string) => {
    const text = (override ?? input).trim();
    if (!text || streaming) return;

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { toast.error("Please sign in"); return; }

    const next: Msg[] = [...msgs, { role: "user", content: text }, { role: "assistant", content: "" }];
    setMsgs(next);
    setInput("");
    setStreaming(true);

    const ac = new AbortController();
    abortRef.current = ac;

    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/anthropic-chat`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${session.access_token}`,
          "Content-Type": "application/json",
          "apikey": import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string,
        },
        body: JSON.stringify({
          system: SYSTEM_PROMPT,
          messages: next.slice(0, -1).map((m) => ({ role: m.role, content: m.content })),
          stream: true,
          max_tokens: 800,
        }),
        signal: ac.signal,
      });

      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        if (res.status === 429) toast.error("Slow down — rate limit reached");
        else if (res.status === 401) toast.error("Session expired, please sign in again");
        else toast.error(`AI error (${res.status})`);
        console.error("anthropic-chat", res.status, detail);
        setMsgs((m) => m.slice(0, -1));
        return;
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error("No response stream");
      const dec = new TextDecoder();
      let buf = "";
      let acc = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() || "";
        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (!data || data === "[DONE]") continue;
          try {
            const ev = JSON.parse(data);
            if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") {
              acc += ev.delta.text;
              setMsgs((cur) => {
                const copy = cur.slice();
                copy[copy.length - 1] = { role: "assistant", content: acc };
                return copy;
              });
            }
          } catch { /* keepalive / unknown event */ }
        }
      }
    } catch (e: any) {
      if (e?.name !== "AbortError") {
        console.error(e);
        toast.error("Connection error");
        setMsgs((m) => m.slice(0, -1));
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const stop = () => abortRef.current?.abort();
  const clear = () => { setMsgs([]); localStorage.removeItem(STORAGE_KEY); };

  return (
    <div className="min-h-screen bg-dtx-bg text-dtx-text flex flex-col">
      <header className="sticky top-0 z-20 bg-dtx-bg/95 backdrop-blur border-b border-white/10">
        <div className="flex items-center gap-3 px-4 py-3 max-w-2xl mx-auto w-full">
          <Link to="/dtx" className="p-2 -ml-2 rounded-lg hover:bg-white/5"><ArrowLeft className="h-5 w-5" /></Link>
          <Sparkles className="h-5 w-5 text-dtx-gold" />
          <h1 className="text-lg font-bold">AI Assistant</h1>
          {msgs.length > 0 && (
            <button onClick={clear} className="ml-auto p-2 rounded-lg hover:bg-white/5 text-white/60" title="Clear conversation">
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-4 max-w-2xl mx-auto w-full pb-36 space-y-3">
        {msgs.length === 0 && (
          <div className="text-center py-10">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-dtx-gold/15 border border-dtx-gold/30 mb-3">
              <Sparkles className="h-6 w-6 text-dtx-gold" />
            </div>
            <h2 className="text-xl font-bold">Hi, I'm CREATOR74 AI</h2>
            <p className="text-sm text-white/60 mt-1">Ask me anything about the platform.</p>
            <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => send(s)}
                  className="text-left text-sm rounded-xl border border-white/10 hover:border-dtx-gold/40 hover:bg-white/5 px-3 py-2.5 transition">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {msgs.map((m, i) => {
          const mine = m.role === "user";
          return (
            <div key={i} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words ${
                mine ? "bg-dtx-gold/20 border border-dtx-gold/40"
                     : "bg-white/5 border border-white/10"
              }`}>
                {m.content || (streaming && i === msgs.length - 1
                  ? <span className="inline-flex items-center gap-2 text-white/60"><Loader2 className="h-3 w-3 animate-spin" /> thinking…</span>
                  : null)}
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      <div className="fixed bottom-0 inset-x-0 bg-dtx-bg/95 backdrop-blur border-t border-white/10 p-3">
        <div className="max-w-2xl mx-auto flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), send())}
            placeholder="Ask me anything…"
            disabled={streaming}
            maxLength={2000}
            className="flex-1 rounded-xl bg-white/5 border border-white/10 px-4 py-2.5 text-sm outline-none focus:border-dtx-gold/50 disabled:opacity-60"
          />
          {streaming ? (
            <button onClick={stop} className="px-4 rounded-xl bg-white/10 border border-white/20 text-sm font-semibold">
              Stop
            </button>
          ) : (
            <button onClick={() => send()} disabled={!input.trim()}
              className="px-4 rounded-xl bg-dtx-gold text-black font-semibold disabled:opacity-50">
              <Send className="h-4 w-4" />
            </button>
          )}
        </div>
        <p className="text-[10px] text-white/30 text-center mt-1">AI can make mistakes · 30 messages/min</p>
      </div>
    </div>
  );
}
