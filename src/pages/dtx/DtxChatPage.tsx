import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Send, Loader2, MessageCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Msg { id: string; user_id: string; username: string; message: string; created_at: string; }

export default function DtxChatPage() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [me, setMe] = useState<{ id: string; username: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (auth.user) {
        const { data: prof } = await supabase.from("profiles").select("full_name, email").eq("id", auth.user.id).maybeSingle();
        const name = (prof as any)?.full_name || (prof as any)?.email?.split("@")[0] || "player";
        setMe({ id: auth.user.id, username: String(name).slice(0, 24) });
      }
      const { data } = await supabase.from("chat_messages").select("*").order("created_at", { ascending: false }).limit(50);
      setMsgs(((data as Msg[]) ?? []).reverse());
      setLoading(false);
    })();

    const ch = supabase.channel("chat_room")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages" },
        (p) => setMsgs((prev) => [...prev.slice(-99), p.new as Msg]))
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs]);

  const send = async () => {
    const text = input.trim();
    if (!text || !me || sending) return;
    setSending(true);
    const { error } = await supabase.from("chat_messages").insert({ user_id: me.id, username: me.username, message: text.slice(0, 500) });
    if (error) toast.error(error.message);
    else setInput("");
    setSending(false);
  };

  return (
    <div className="min-h-screen bg-dtx-bg text-dtx-text flex flex-col">
      <header className="sticky top-0 z-20 bg-dtx-bg/95 backdrop-blur border-b border-white/10">
        <div className="flex items-center gap-3 px-4 py-3">
          <Link to="/dtx" className="p-2 -ml-2 rounded-lg hover:bg-white/5"><ArrowLeft className="h-5 w-5" /></Link>
          <MessageCircle className="h-5 w-5 text-dtx-gold" />
          <h1 className="text-lg font-bold">Community Chat</h1>
          <span className="ml-auto text-xs text-white/40">{msgs.length} messages</span>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2 max-w-2xl mx-auto w-full pb-32">
        {loading ? <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-white/40" /></div> :
          msgs.map((m) => {
            const mine = m.user_id === me?.id;
            return (
              <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[80%] rounded-2xl px-3 py-2 ${mine ? "bg-dtx-gold/20 border border-dtx-gold/40" : "bg-white/5 border border-white/10"}`}>
                  <div className="text-xs font-semibold text-dtx-gold mb-0.5">{m.username}</div>
                  <div className="text-sm break-words">{m.message}</div>
                  <div className="text-[10px] text-white/40 mt-1">{new Date(m.created_at).toLocaleTimeString()}</div>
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
            onKeyDown={(e) => e.key === "Enter" && send()}
            placeholder={me ? "Say something… (max 500 chars)" : "Sign in to chat"}
            disabled={!me || sending}
            maxLength={500}
            className="flex-1 rounded-xl bg-white/5 border border-white/10 px-4 py-2.5 text-sm outline-none focus:border-dtx-gold/50"
          />
          <button onClick={send} disabled={!me || !input.trim() || sending}
            className="px-4 rounded-xl bg-dtx-gold text-black font-semibold disabled:opacity-50">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </div>
        <p className="text-[10px] text-white/30 text-center mt-1">Max 10 msgs/min · Be respectful</p>
      </div>
    </div>
  );
}
