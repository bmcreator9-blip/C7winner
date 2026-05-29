import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";

export type NotificationLevel = "info" | "success" | "warn" | "error";

export interface NotificationRow {
  id: string;
  user_id: string | null;
  title: string;
  body: string;
  level: NotificationLevel;
  link: string | null;
  created_at: string;
}

export function useNotifications(limit = 30) {
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: rows }, { data: reads }] = await Promise.all([
      supabase
        .from("notifications" as any)
        .select("*")
        .order("created_at", { ascending: false })
        .limit(limit),
      supabase.from("notification_reads" as any).select("notification_id"),
    ]);
    setItems(((rows ?? []) as unknown) as NotificationRow[]);
    setReadIds(new Set((((reads ?? []) as unknown) as { notification_id: string }[]).map((r) => r.notification_id)));
    setLoading(false);
  }, [limit]);

  useEffect(() => {
    load();
    // Notifications are no longer broadcast over Realtime (privacy: they're per-user).
    // Refresh on tab focus + a light interval poll so new items appear without leaking
    // other users' rows to every subscriber.
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    const t = window.setInterval(load, 60_000);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.clearInterval(t);
    };
  }, [load, limit]);

  const markRead = useCallback(async (id: string) => {
    if (readIds.has(id)) return;
    setReadIds((prev) => new Set(prev).add(id));
    await (supabase.rpc as any)("mark_notification_read", { p_notification_id: id });
  }, [readIds]);

  const markAllRead = useCallback(async () => {
    const unread = items.filter((i) => !readIds.has(i.id));
    if (!unread.length) return;
    setReadIds((prev) => {
      const next = new Set(prev);
      unread.forEach((i) => next.add(i.id));
      return next;
    });
    await Promise.all(
      unread.map((i) => (supabase.rpc as any)("mark_notification_read", { p_notification_id: i.id }))
    );
  }, [items, readIds]);

  const unreadCount = items.reduce((acc, i) => acc + (readIds.has(i.id) ? 0 : 1), 0);

  return { items, readIds, unreadCount, loading, markRead, markAllRead, refresh: load };
}
