import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Bell, Loader2, CheckCheck, Info, CheckCircle2, AlertTriangle, XCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

interface Notif {
  id: string; title: string; body: string; level: string;
  link: string | null; created_at: string; user_id: string | null;
}

const ICON: Record<string, any> = { info: Info, success: CheckCircle2, warn: AlertTriangle, error: XCircle };
const COLOR: Record<string, { fg: string; bg: string }> = {
  info:    { fg: "#3dd9a6", bg: "rgba(0,212,255,0.12)" },
  success: { fg: "#3dd9a6", bg: "rgba(61,217,166,0.12)" },
  warn:    { fg: "#ffcc00", bg: "rgba(255,204,0,0.12)" },
  error:   { fg: "#ff5577", bg: "rgba(255,85,119,0.12)" },
};

export default function DtxNotificationsPage() {
  const [items, setItems] = useState<Notif[]>([]);
  const [reads, setReads] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [uid, setUid] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      setUid(auth.user?.id ?? null);
      const [{ data: ns }, { data: rs }] = await Promise.all([
        supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(100),
        supabase.from("notification_reads").select("notification_id"),
      ]);
      setItems((ns as Notif[]) ?? []);
      setReads(new Set(((rs as any[]) ?? []).map((r) => r.notification_id)));
      setLoading(false);
    })();
  }, []);

  // Realtime: prepend new notifications
  useEffect(() => {
    const ch = supabase
      .channel("notif-feed")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, (payload) => {
        const n = payload.new as Notif;
        if (n.user_id && uid && n.user_id !== uid) return;
        setItems((prev) => [n, ...prev].slice(0, 100));
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [uid]);

  const markRead = async (id: string) => {
    await supabase.rpc("mark_notification_read", { p_notification_id: id });
    setReads((s) => new Set(s).add(id));
  };

  const markAll = async () => {
    const ids = items.map((i) => i.id).filter((id) => !reads.has(id));
    await Promise.all(ids.map((id) => supabase.rpc("mark_notification_read", { p_notification_id: id })));
    setReads(new Set([...reads, ...ids]));
  };

  const unread = items.filter((i) => !reads.has(i.id)).length;

  return (
    <div className="min-h-screen text-white pb-24" style={{ background: "var(--uono-bg, #04100B)" }}>
      <header className="sticky top-0 z-20 backdrop-blur border-b" style={{ background: "color-mix(in srgb, var(--uono-bg, #04100B) 88%, transparent)", borderColor: "rgba(255,255,255,0.08)" }}>
        <div className="flex items-center gap-3 px-4 py-3 max-w-2xl mx-auto">
          <Link to="/dtx" className="p-2 -ml-2 rounded-lg hover:bg-white/5"><ArrowLeft className="h-5 w-5" style={{ color: "#3dd9a6" }} /></Link>
          <h1 className="text-lg font-bold flex items-center gap-2">
            <Bell className="h-5 w-5" style={{ color: "#ffcc00" }} /> Notifications
            {unread > 0 && (
              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full"
                style={{ background: "#3dd9a6", color: "#04100B" }}>{unread}</span>
            )}
          </h1>
          {unread > 0 && (
            <button onClick={markAll} className="ml-auto text-xs flex items-center gap-1" style={{ color: "#ffcc00" }}>
              <CheckCheck className="h-4 w-4" /> Mark all read
            </button>
          )}
        </div>
      </header>

      <div className="px-4 py-3 space-y-2 max-w-2xl mx-auto">
        {loading ? <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-white/40" /></div> :
          items.length === 0 ? (
            <div className="text-center py-20 text-white/50">
              <Bell className="h-12 w-12 mx-auto mb-3 opacity-40" />
              <p>No notifications yet.</p>
              <p className="text-[11px] text-white/30 mt-1">Live updates will appear here.</p>
            </div>
          ) : items.map((n) => {
            const Icon = ICON[n.level] ?? Info;
            const isRead = reads.has(n.id);
            const c = COLOR[n.level] ?? COLOR.info;
            return (
              <button key={n.id}
                onClick={() => { markRead(n.id); if (n.link) window.location.href = n.link; }}
                className="w-full text-left rounded-xl p-3 flex gap-3 transition animate-fade-in"
                style={{
                  background: isRead ? "rgba(255,255,255,0.02)" : "rgba(255,107,53,0.06)",
                  border: `1px solid ${isRead ? "rgba(255,255,255,0.06)" : "rgba(255,107,53,0.25)"}`,
                  opacity: isRead ? 0.7 : 1,
                }}>
                <div className="shrink-0 h-9 w-9 rounded-full flex items-center justify-center" style={{ background: c.bg, color: c.fg }}>
                  <Icon className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-sm truncate">{n.title}</h3>
                    {!isRead && <span className="h-2 w-2 rounded-full shrink-0" style={{ background: "#ffcc00" }} />}
                  </div>
                  <p className="text-xs text-white/60 mt-0.5 line-clamp-2">{n.body}</p>
                  <p className="text-[10px] text-white/40 mt-1">{new Date(n.created_at).toLocaleString()}</p>
                </div>
              </button>
            );
          })}
      </div>
    </div>
  );
}
