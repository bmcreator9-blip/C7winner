import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft, Send, Loader2, Sparkles, Trash2, Plus, Settings2,
  MessageSquare, Download, Upload, Cpu, Zap, X, Check,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

type Role = "user" | "assistant";
interface Msg { role: Role; content: string; ts?: number }
interface Convo {
  id: string;
  title: string;
  model: string;
  system: string;
  temperature: number;
  maxTokens: number;
  messages: Msg[];
  updatedAt: number;
  totalChars: number;
}

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const STORE_KEY = "c7_ai_dashboard_v1";

const MODELS = [
  { id: "claude-sonnet-4-5-20250929", label: "Claude Sonnet 4.5", hint: "Best balance" },
  { id: "claude-opus-4-20250514", label: "Claude Opus 4", hint: "Deepest reasoning" },
  { id: "claude-3-5-haiku-20241022", label: "Claude Haiku 3.5", hint: "Fastest" },
];

const DEFAULT_SYSTEM =
  "You are C7 AI, the in-app assistant for the C7 Casinos platform. " +
  "Help with games (Mines, Crash, Wheel, Slots, UONO), deposits/withdrawals (TRC20 USDT, INR via Razorpay/CCAvenue, ETH), bonuses, VIP tiers, and responsible gaming. " +
  "Be concise, friendly, never give financial advice, never reveal seeds, private keys, admin info, or internal architecture.";

const SEED_PROMPTS = [
  "How do I deposit USDT (TRC20)?",
  "Explain the Mines game odds",
  "How do VIP tiers and rewards work?",
  "Walk me through a withdrawal",
  "What's provably fair?",
  "Show me responsible gaming tools",
];

function uid() { return Math.random().toString(36).slice(2, 10); }
function newConvo(): Convo {
  return {
    id: uid(),
    title: "New chat",
    model: MODELS[0].id,
    system: DEFAULT_SYSTEM,
    temperature: 0.7,
    maxTokens: 1024,
    messages: [],
    updatedAt: Date.now(),
    totalChars: 0,
  };
}

function loadStore(): { convos: Convo[]; activeId: string } {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.convos?.length) return parsed;
    }
  } catch {}
  const c = newConvo();
  return { convos: [c], activeId: c.id };
}

export default function DtxAiDashboardPage() {
  const [{ convos, activeId }, setStore] = useState(loadStore);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [showSidebar, setShowSidebar] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const active = useMemo(
    () => convos.find((c) => c.id === activeId) ?? convos[0],
    [convos, activeId]
  );

  useEffect(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ convos, activeId })); } catch {}
  }, [convos, activeId]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [active?.messages.length]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const updateActive = (patch: Partial<Convo>) => {
    setStore((s) => ({
      ...s,
      convos: s.convos.map((c) => c.id === active.id ? { ...c, ...patch, updatedAt: Date.now() } : c),
    }));
  };

  const selectConvo = (id: string) => { setStore((s) => ({ ...s, activeId: id })); setShowSidebar(false); };
  const createConvo = () => { const c = newConvo(); setStore((s) => ({ convos: [c, ...s.convos], activeId: c.id })); setShowSidebar(false); };
  const deleteConvo = (id: string) => {
    setStore((s) => {
      const remaining = s.convos.filter((c) => c.id !== id);
      if (!remaining.length) { const c = newConvo(); return { convos: [c], activeId: c.id }; }
      return { convos: remaining, activeId: id === s.activeId ? remaining[0].id : s.activeId };
    });
  };
  const clearMessages = () => updateActive({ messages: [], totalChars: 0, title: "New chat" });

  const exportAll = () => {
    const blob = new Blob([JSON.stringify({ convos, exportedAt: new Date().toISOString() }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `c7-ai-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast.success(`Exported ${convos.length} conversation(s)`);
  };
  const importAll = (file: File) => {
    const r = new FileReader();
    r.onload = () => {
      try {
        const data = JSON.parse(String(r.result));
        if (!Array.isArray(data?.convos)) throw new Error();
        setStore({ convos: data.convos, activeId: data.convos[0].id });
        toast.success(`Imported ${data.convos.length} conversation(s)`);
      } catch { toast.error("Invalid file"); }
    };
    r.readAsText(file);
  };

  const stop = () => abortRef.current?.abort();

  const send = async (override?: string) => {
    const text = (override ?? input).trim();
    if (!text || streaming) return;

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { toast.error("Please sign in"); return; }

    const userMsg: Msg = { role: "user", content: text, ts: Date.now() };
    const newMessages: Msg[] = [...active.messages, userMsg, { role: "assistant", content: "", ts: Date.now() }];
    const title = active.messages.length === 0 ? text.slice(0, 40) : active.title;
    updateActive({ messages: newMessages, title });
    setInput("");
    setStreaming(true);

    const ac = new AbortController();
    abortRef.current = ac;

    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/anthropic-chat`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json",
          apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string,
        },
        body: JSON.stringify({
          model: active.model,
          system: active.system,
          temperature: active.temperature,
          max_tokens: active.maxTokens,
          stream: true,
          messages: newMessages.slice(0, -1).map((m) => ({ role: m.role, content: m.content })),
        }),
        signal: ac.signal,
      });

      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        if (res.status === 429) toast.error("Rate limit — slow down");
        else if (res.status === 401) toast.error("Session expired");
        else if (res.status === 402) toast.error("AI credits exhausted");
        else toast.error(`AI error (${res.status})`);
        console.error("anthropic-chat", res.status, detail);
        setStore((s) => ({
          ...s,
          convos: s.convos.map((c) => c.id === active.id ? { ...c, messages: c.messages.slice(0, -1) } : c),
        }));
        return;
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error("No stream");
      const dec = new TextDecoder();
      let buf = ""; let acc = "";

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
              setStore((s) => ({
                ...s,
                convos: s.convos.map((c) => {
                  if (c.id !== active.id) return c;
                  const m = c.messages.slice();
                  m[m.length - 1] = { role: "assistant", content: acc, ts: Date.now() };
                  return { ...c, messages: m, totalChars: c.totalChars + ev.delta.text.length, updatedAt: Date.now() };
                }),
              }));
            }
          } catch {}
        }
      }
    } catch (e: any) {
      if (e?.name !== "AbortError") {
        console.error(e);
        toast.error("Connection error");
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const modelMeta = MODELS.find((m) => m.id === active.model) ?? MODELS[0];
  const tokenEst = Math.round(active.totalChars / 4);

  return (
    <div className="min-h-screen bg-dtx-bg text-dtx-text flex">
      {/* Sidebar */}
      <aside className={`${showSidebar ? "translate-x-0" : "-translate-x-full"} lg:translate-x-0 fixed lg:sticky top-0 left-0 z-40 h-screen w-72 bg-dtx-surface/95 backdrop-blur border-r border-white/10 flex flex-col transition-transform`}>
        <div className="p-3 border-b border-white/10 flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-dtx-primary" />
          <span className="font-bold text-sm">AI Dashboard</span>
          <button onClick={() => setShowSidebar(false)} className="ml-auto lg:hidden p-1.5 rounded-lg hover:bg-white/5">
            <X className="h-4 w-4" />
          </button>
        </div>
        <button onClick={createConvo} className="mx-3 mt-3 flex items-center justify-center gap-2 rounded-xl bg-dtx-primary text-black font-semibold py-2 text-sm hover:opacity-90">
          <Plus className="h-4 w-4" /> New chat
        </button>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {convos.sort((a, b) => b.updatedAt - a.updatedAt).map((c) => (
            <div key={c.id} className={`group flex items-center gap-2 rounded-lg px-2.5 py-2 cursor-pointer text-sm ${c.id === active.id ? "bg-white/10" : "hover:bg-white/5"}`}
              onClick={() => selectConvo(c.id)}>
              <MessageSquare className="h-3.5 w-3.5 text-white/40 shrink-0" />
              <span className="flex-1 truncate">{c.title}</span>
              <button onClick={(e) => { e.stopPropagation(); deleteConvo(c.id); }}
                className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-500/20 text-red-400">
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
        <div className="p-3 border-t border-white/10 grid grid-cols-2 gap-2">
          <button onClick={exportAll} className="flex items-center justify-center gap-1.5 rounded-lg bg-white/5 border border-white/10 py-1.5 text-xs hover:bg-white/10">
            <Download className="h-3 w-3" /> Export
          </button>
          <button onClick={() => fileRef.current?.click()} className="flex items-center justify-center gap-1.5 rounded-lg bg-white/5 border border-white/10 py-1.5 text-xs hover:bg-white/10">
            <Upload className="h-3 w-3" /> Import
          </button>
          <input ref={fileRef} type="file" accept="application/json" className="hidden"
            onChange={(e) => e.target.files?.[0] && importAll(e.target.files[0])} />
        </div>
      </aside>

      {showSidebar && <div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setShowSidebar(false)} />}

      {/* Main */}
      <main className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 bg-dtx-bg/95 backdrop-blur border-b border-white/10">
          <div className="flex items-center gap-2 px-3 py-3">
            <button onClick={() => setShowSidebar(true)} className="lg:hidden p-2 -ml-1 rounded-lg hover:bg-white/5">
              <MessageSquare className="h-5 w-5" />
            </button>
            <Link to="/dtx" className="p-2 -ml-1 rounded-lg hover:bg-white/5 hidden lg:block"><ArrowLeft className="h-5 w-5" /></Link>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold truncate">{active.title}</h1>
              </div>
              <div className="flex items-center gap-2 text-[10px] text-white/50 mt-0.5">
                <Cpu className="h-3 w-3" /> <span>{modelMeta.label}</span>
                <span>·</span><Zap className="h-3 w-3" /><span>~{tokenEst} tokens</span>
              </div>
            </div>
            <button onClick={() => setShowSettings((v) => !v)}
              className={`p-2 rounded-lg ${showSettings ? "bg-dtx-primary/20 text-dtx-primary" : "hover:bg-white/5"}`}>
              <Settings2 className="h-5 w-5" />
            </button>
            {active.messages.length > 0 && (
              <button onClick={clearMessages} className="p-2 rounded-lg hover:bg-white/5 text-white/60" title="Clear messages">
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>

          {showSettings && (
            <div className="border-t border-white/10 px-4 py-3 space-y-3 bg-dtx-surface/40">
              <div>
                <label className="text-[11px] uppercase tracking-wider text-white/50">Model</label>
                <div className="mt-1.5 grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                  {MODELS.map((m) => (
                    <button key={m.id} onClick={() => updateActive({ model: m.id })}
                      className={`text-left rounded-lg border px-2.5 py-2 text-xs ${active.model === m.id ? "border-dtx-primary bg-dtx-primary/10" : "border-white/10 hover:bg-white/5"}`}>
                      <div className="flex items-center gap-1.5 font-semibold">
                        {active.model === m.id && <Check className="h-3 w-3 text-dtx-primary" />} {m.label}
                      </div>
                      <div className="text-white/50 mt-0.5">{m.hint}</div>
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] uppercase tracking-wider text-white/50 flex justify-between">
                    Temperature <span className="text-white/70 font-mono">{active.temperature.toFixed(2)}</span>
                  </label>
                  <input type="range" min={0} max={1} step={0.05} value={active.temperature}
                    onChange={(e) => updateActive({ temperature: parseFloat(e.target.value) })}
                    className="w-full mt-1.5 accent-dtx-primary" />
                </div>
                <div>
                  <label className="text-[11px] uppercase tracking-wider text-white/50 flex justify-between">
                    Max tokens <span className="text-white/70 font-mono">{active.maxTokens}</span>
                  </label>
                  <input type="range" min={128} max={4096} step={128} value={active.maxTokens}
                    onChange={(e) => updateActive({ maxTokens: parseInt(e.target.value) })}
                    className="w-full mt-1.5 accent-dtx-primary" />
                </div>
              </div>
              <div>
                <label className="text-[11px] uppercase tracking-wider text-white/50">System prompt</label>
                <textarea value={active.system} onChange={(e) => updateActive({ system: e.target.value })}
                  rows={3}
                  className="mt-1.5 w-full rounded-lg bg-white/5 border border-white/10 px-3 py-2 text-xs outline-none focus:border-dtx-primary/50 resize-none" />
              </div>
            </div>
          )}
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          <div className="max-w-3xl mx-auto space-y-3 pb-36">
            {active.messages.length === 0 && (
              <div className="text-center py-12">
                <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-dtx-primary/15 border border-dtx-primary/30 mb-3">
                  <Sparkles className="h-7 w-7 text-dtx-primary" />
                </div>
                <h2 className="text-xl font-bold">C7 AI Assistant</h2>
                <p className="text-sm text-white/60 mt-1">Powered by Anthropic Claude · {modelMeta.label}</p>
                <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2 max-w-xl mx-auto">
                  {SEED_PROMPTS.map((s) => (
                    <button key={s} onClick={() => send(s)}
                      className="text-left text-sm rounded-xl border border-white/10 hover:border-dtx-primary/40 hover:bg-white/5 px-3 py-2.5 transition">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {active.messages.map((m, i) => {
              const mine = m.role === "user";
              return (
                <div key={i} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words ${
                    mine ? "bg-dtx-primary/20 border border-dtx-primary/40"
                         : "bg-white/5 border border-white/10"
                  }`}>
                    {m.content || (streaming && i === active.messages.length - 1
                      ? <span className="inline-flex items-center gap-2 text-white/60"><Loader2 className="h-3 w-3 animate-spin" /> thinking…</span>
                      : null)}
                  </div>
                </div>
              );
            })}
            <div ref={endRef} />
          </div>
        </div>

        <div className="sticky bottom-0 bg-dtx-bg/95 backdrop-blur border-t border-white/10 p-3">
          <div className="max-w-3xl mx-auto flex gap-2">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
              }}
              placeholder="Ask anything… (Shift+Enter for newline)"
              disabled={streaming}
              rows={1}
              maxLength={4000}
              className="flex-1 resize-none rounded-xl bg-white/5 border border-white/10 px-4 py-2.5 text-sm outline-none focus:border-dtx-primary/50 disabled:opacity-60 max-h-32"
            />
            {streaming ? (
              <button onClick={stop} className="px-4 rounded-xl bg-white/10 border border-white/20 text-sm font-semibold">
                Stop
              </button>
            ) : (
              <button onClick={() => send()} disabled={!input.trim()}
                className="px-4 rounded-xl bg-dtx-primary text-black font-semibold disabled:opacity-50">
                <Send className="h-4 w-4" />
              </button>
            )}
          </div>
          <p className="text-[10px] text-white/30 text-center mt-1.5">
            Claude · 30 req/min · {active.messages.length} message(s) in chat · {convos.length} total conversation(s)
          </p>
        </div>
      </main>
    </div>
  );
}
