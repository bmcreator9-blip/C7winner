import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Plus, Loader2, Edit2, Save, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Bonus {
  id: string; name: string; amount: number; wagering_req: number;
  expiry: string | null; max_users: number; claimed_count: number;
  total_given: number; is_active: boolean;
}

const EMPTY = { name: "", amount: 10, wagering_req: 1, expiry: "", max_users: 100, is_active: true };

export default function AdminBonusesPage() {
  const [list, setList] = useState<Bonus[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<any>(null);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc("admin_list_bonuses");
    if (error) toast.error(error.message);
    setList(((data as Bonus[]) ?? []));
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const save = async () => {
    const { error } = await supabase.rpc("admin_upsert_bonus", {
      p_id: editing.id ?? null,
      p_name: editing.name,
      p_amount: Number(editing.amount),
      p_wagering: Number(editing.wagering_req),
      p_expiry: editing.expiry || null,
      p_max_users: Number(editing.max_users),
      p_active: !!editing.is_active,
    });
    if (error) return toast.error(error.message);
    toast.success("Saved");
    setEditing(null);
    load();
  };

  return (
    <div className="min-h-screen bg-slate-950 text-white pb-20">
      <header className="sticky top-0 z-20 bg-slate-950/95 backdrop-blur border-b border-emerald-500/20">
        <div className="flex items-center gap-3 px-4 py-3 max-w-6xl mx-auto">
          <Link to="/admin" className="p-2 -ml-2 rounded-lg hover:bg-white/5"><ArrowLeft className="h-5 w-5" /></Link>
          <h1 className="text-lg font-bold">Bonus Campaigns</h1>
          <button onClick={() => setEditing(EMPTY)} className="ml-auto px-3 py-1.5 rounded-lg bg-emerald-500 text-black text-sm font-semibold flex items-center gap-1">
            <Plus className="h-4 w-4" /> New
          </button>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 py-4">
        {loading ? <Loader2 className="h-6 w-6 animate-spin mx-auto mt-12 text-white/40" /> : (
          <div className="overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full text-sm">
              <thead className="bg-white/5 text-left">
                <tr>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">Amount</th>
                  <th className="px-3 py-2">Wager</th>
                  <th className="px-3 py-2">Claimed</th>
                  <th className="px-3 py-2">Total Given</th>
                  <th className="px-3 py-2">Expiry</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2"></th>
                </tr>
              </thead>
              <tbody>
                {list.map((b) => (
                  <tr key={b.id} className="border-t border-white/5">
                    <td className="px-3 py-2 font-medium">{b.name}</td>
                    <td className="px-3 py-2 font-mono">${Number(b.amount).toFixed(2)}</td>
                    <td className="px-3 py-2">{b.wagering_req}x</td>
                    <td className="px-3 py-2">{b.claimed_count}/{b.max_users}</td>
                    <td className="px-3 py-2 font-mono">${Number(b.total_given).toFixed(2)}</td>
                    <td className="px-3 py-2 text-xs">{b.expiry ? new Date(b.expiry).toLocaleDateString() : "—"}</td>
                    <td className="px-3 py-2">
                      <span className={`text-xs px-2 py-0.5 rounded-full ${b.is_active ? "bg-emerald-500/20 text-emerald-300" : "bg-white/10 text-white/50"}`}>
                        {b.is_active ? "Active" : "Paused"}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <button onClick={() => setEditing({ ...b, expiry: b.expiry?.slice(0, 16) ?? "" })}
                        className="text-emerald-300 hover:underline flex items-center gap-1 text-xs">
                        <Edit2 className="h-3 w-3" /> Edit
                      </button>
                    </td>
                  </tr>
                ))}
                {list.length === 0 && <tr><td colSpan={8} className="text-center py-8 text-white/50">No campaigns yet</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={() => setEditing(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl bg-slate-900 border border-emerald-500/30 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold">{editing.id ? "Edit" : "New"} Campaign</h2>
              <button onClick={() => setEditing(null)}><X className="h-5 w-5" /></button>
            </div>
            <F label="Name" v={editing.name} on={(v) => setEditing({ ...editing, name: v })} />
            <F label="Amount (USD)" type="number" v={editing.amount} on={(v) => setEditing({ ...editing, amount: v })} />
            <F label="Wagering requirement (x)" type="number" v={editing.wagering_req} on={(v) => setEditing({ ...editing, wagering_req: v })} />
            <F label="Max users" type="number" v={editing.max_users} on={(v) => setEditing({ ...editing, max_users: v })} />
            <F label="Expiry (optional)" type="datetime-local" v={editing.expiry} on={(v) => setEditing({ ...editing, expiry: v })} />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={editing.is_active} onChange={(e) => setEditing({ ...editing, is_active: e.target.checked })} />
              Active
            </label>
            <button onClick={save} className="w-full py-2.5 rounded-xl bg-emerald-500 text-black font-semibold flex items-center justify-center gap-2">
              <Save className="h-4 w-4" /> Save
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function F({ label, v, on, type = "text" }: any) {
  return (
    <label className="block">
      <span className="text-xs text-white/60">{label}</span>
      <input type={type} value={v ?? ""} onChange={(e) => on(e.target.value)}
        className="mt-1 w-full rounded-lg bg-black/40 border border-white/10 px-3 py-2 text-sm outline-none focus:border-emerald-500/50" />
    </label>
  );
}
