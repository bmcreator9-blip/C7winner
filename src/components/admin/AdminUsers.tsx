import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Search, Eye, CreditCard, Ban, Gift, UserX, UserCheck, RotateCcw, UserPlus, Megaphone } from "lucide-react";
import AdminBroadcastDialog from "./AdminBroadcastDialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const PAGE_SIZE = 20;
const KYC_OPTIONS = ["pending", "verified", "rejected"];
const STATUS_COLORS: Record<string, string> = {
  active: "bg-green-500/20 text-green-400",
  suspended: "bg-yellow-500/20 text-yellow-400",
  banned: "bg-red-500/20 text-red-400",
};
const KYC_COLORS: Record<string, string> = {
  pending: "bg-yellow-500/20 text-yellow-400",
  verified: "bg-green-500/20 text-green-400",
  rejected: "bg-red-500/20 text-red-400",
};

export default function AdminUsers() {
  const [users, setUsers] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [userBets, setUserBets] = useState<any[]>([]);
  const [userTxs, setUserTxs] = useState<any[]>([]);
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [bonusAmount, setBonusAmount] = useState("");
  const [bonusReason, setBonusReason] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editReason, setEditReason] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [resetTarget, setResetTarget] = useState<any>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newFullName, setNewFullName] = useState("");
  const [newBalance, setNewBalance] = useState("");
  const [createLoading, setCreateLoading] = useState(false);
  const [broadcastOpen, setBroadcastOpen] = useState(false);

  const handleCreateUser = async () => {
    const email = newEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error("Enter a valid email address");
      return;
    }
    const startingBalance = newBalance ? parseFloat(newBalance) : 0;
    if (Number.isNaN(startingBalance) || startingBalance < 0) {
      toast.error("Starting balance must be a non-negative number");
      return;
    }
    setCreateLoading(true);
    try {
      const pin = sessionStorage.getItem("dtx_admin_auth");
      const { data, error } = await supabase.functions.invoke("admin-casino", {
        body: {
          action: "create_user",
          email,
          full_name: newFullName.trim() || null,
          starting_balance: startingBalance,
        },
        headers: pin ? { "x-admin-pin-session": pin } : undefined,
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast.success(`Created ${email}${startingBalance > 0 ? ` with $${startingBalance.toFixed(2)}` : ""}`);
      setCreateOpen(false);
      setNewEmail(""); setNewFullName(""); setNewBalance("");
      load();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to create user");
    }
    setCreateLoading(false);
  };

  const handleResetBalance = async () => {
    if (!resetTarget) return;
    setActionLoading(true);
    try {
      const { error } = await supabase.rpc("admin_reset_user_balance" as any, { target_user_id: resetTarget.id });
      if (error) throw error;
      toast.success(`Balance reset to $0 for ${resetTarget.email}`);
      setResetTarget(null);
      load();
    } catch (e: any) {
      toast.error(e.message ?? "Reset failed");
    }
    setActionLoading(false);
  };


  const load = useCallback(async () => {
    const [walletsRes, profilesRes, depositsRes] = await Promise.all([
      supabase.from("casino_wallets").select("*"),
      supabase.from("profiles").select("id, email, full_name, created_at, account_status, kyc_status"),
      supabase.from("user_deposit_addresses").select("user_id, address, chain"),
    ]);
    const wallets = walletsRes.data || [];
    const profiles = profilesRes.data || [];
    const depositAddrs = depositsRes.data || [];

    const { data: betsData } = await supabase.from("casino_bets").select("user_id");
    const betCounts: Record<string, number> = {};
    (betsData || []).forEach(b => { betCounts[b.user_id] = (betCounts[b.user_id] || 0) + 1; });

    const addrMap: Record<string, string> = {};
    (depositAddrs || []).forEach(d => { if (!addrMap[d.user_id]) addrMap[d.user_id] = d.address; });

    const merged = profiles.map(p => {
      const w = wallets.find(wl => wl.user_id === p.id);
      return {
        id: p.id,
        email: p.email || "—",
        username: p.full_name || "—",
        balance: Number(w?.balance || 0),
        total_wagered: Number(w?.total_wagered || 0),
        total_won: Number(w?.total_won || 0),
        total_bets: betCounts[p.id] || 0,
        joined: p.created_at,
        account_status: (p as any).account_status || "active",
        kyc_status: (p as any).kyc_status || "pending",
        wallet_address: addrMap[p.id] || "—",
      };
    });
    setUsers(merged);
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = users.filter(u =>
    u.email.toLowerCase().includes(search.toLowerCase()) ||
    u.username.toLowerCase().includes(search.toLowerCase()) ||
    u.wallet_address.toLowerCase().includes(search.toLowerCase())
  );
  const pageCount = Math.ceil(filtered.length / PAGE_SIZE);
  const pageUsers = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const viewUser = async (userId: string) => {
    const user = users.find(u => u.id === userId);
    setSelectedUser(user);
    const { data } = await supabase.from("casino_bets").select("*").eq("user_id", userId)
      .order("created_at", { ascending: false }).limit(30);
    setUserBets(data || []);
  };

  const viewTxHistory = async (userId: string) => {
    const user = users.find(u => u.id === userId);
    setSelectedUser(user);
    const { data } = await supabase.from("casino_transactions").select("*").eq("user_id", userId)
      .order("created_at", { ascending: false }).limit(50);
    setUserTxs(data || []);
    setTxModalOpen(true);
  };

  const updateAccountStatus = async (userId: string, status: string) => {
    setActionLoading(true);
    const { error } = await supabase.from("profiles").update({ account_status: status } as any).eq("id", userId);
    if (error) { toast.error("Failed to update status"); }
    else {
      toast.success(`User ${status}`);
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, account_status: status } : u));
      if (selectedUser?.id === userId) setSelectedUser((prev: any) => ({ ...prev, account_status: status }));
    }
    setActionLoading(false);
  };

  const updateKyc = async (userId: string, kyc: string) => {
    const { error } = await supabase.from("profiles").update({ kyc_status: kyc } as any).eq("id", userId);
    if (error) { toast.error("Failed to update KYC"); }
    else {
      toast.success(`KYC set to ${kyc}`);
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, kyc_status: kyc } : u));
    }
  };

  const handleEditBalance = async (type: "credit" | "debit") => {
    if (!selectedUser || !editAmount) return;
    setActionLoading(true);
    try {
      const amt = parseFloat(editAmount);
      const action = type === "credit" ? "credit_balance" : "debit_balance";
      const { data, error } = await supabase.functions.invoke("admin-casino", {
        body: { action, target_user_id: selectedUser.id, amount: amt, note: editReason },
        headers: sessionStorage.getItem("dtx_admin_auth") ? { "x-admin-pin-session": sessionStorage.getItem("dtx_admin_auth") as string } : undefined,
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast.success(`Balance ${type}ed: $${amt}`);
      setEditAmount(""); setEditReason("");
      load();
    } catch (e: any) { toast.error(e.message); }
    setActionLoading(false);
  };

  const handleBonus = async () => {
    if (!selectedUser || !bonusAmount) return;
    setActionLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-casino", {
        body: { action: "credit_balance", target_user_id: selectedUser.id, amount: parseFloat(bonusAmount), note: `Bonus: ${bonusReason}` },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast.success(`Bonus of $${bonusAmount} credited`);
      setBonusAmount(""); setBonusReason("");
      load();
    } catch (e: any) { toast.error(e.message); }
    setActionLoading(false);
  };

  return (
    <div className="space-y-4">
      {/* Search + New User */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-white/20" />
          <input value={search} onChange={e => { setSearch(e.target.value); setPage(0); }}
            placeholder="Search by email, username, or wallet..."
            className="w-full pl-9 pr-4 py-2.5 rounded-lg text-xs text-white placeholder:text-white/20 focus:outline-none"
            style={{ background: "#0f0f1a", border: "1px solid rgba(255,255,255,0.06)" }} />
        </div>
        <Button onClick={() => setBroadcastOpen(true)} size="sm" variant="outline"
          className="h-9 text-xs border-orange-500/40 text-orange-300 hover:bg-orange-500/10">
          <Megaphone className="h-3.5 w-3.5 mr-1.5" /> 📢 Broadcast
        </Button>
        <Button onClick={() => setCreateOpen(true)} size="sm" className="h-9 text-xs bg-gradient-to-r from-orange-500 to-amber-500 text-black font-bold hover:opacity-90">
          <UserPlus className="h-3.5 w-3.5 mr-1.5" /> New User
        </Button>
      </div>

      <AdminBroadcastDialog open={broadcastOpen} onOpenChange={setBroadcastOpen} />

      {/* Create user dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md" style={{ background: "#0f0f1a", borderColor: "rgba(255,255,255,0.08)" }}>
          <DialogHeader>
            <DialogTitle className="text-white text-sm">Create a new user</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-widest text-white/40">Email *</label>
              <Input value={newEmail} onChange={e => setNewEmail(e.target.value)} placeholder="player@example.com" type="email" className="h-9 text-xs" />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-widest text-white/40">Full name (optional)</label>
              <Input value={newFullName} onChange={e => setNewFullName(e.target.value)} placeholder="Jane Doe" className="h-9 text-xs" />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-widest text-white/40">Starting balance USDT (optional)</label>
              <Input value={newBalance} onChange={e => setNewBalance(e.target.value)} placeholder="0.00" type="number" min="0" step="0.01" className="h-9 text-xs" />
            </div>
            <p className="text-[10px] text-white/30 leading-relaxed">
              Account is created with email auto-confirmed. The user signs in by entering this
              email at the login screen and receives a one-time code. All DB triggers (profile,
              wallet, role) fire automatically.
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)} disabled={createLoading} className="text-xs h-8">Cancel</Button>
            <Button size="sm" onClick={handleCreateUser} disabled={createLoading || !newEmail} className="text-xs h-8 bg-gradient-to-r from-orange-500 to-amber-500 text-black font-bold">
              {createLoading ? "Creating..." : "Create user"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Table */}
      <div className="rounded-xl border overflow-hidden" style={{ background: "#0f0f1a", borderColor: "hsl(45,100%,60%,0.1)" }}>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-white/25 border-b border-white/[0.04]">
                <th className="text-left p-3">Email</th>
                <th className="text-left p-3">Wallet</th>
                <th className="text-right p-3">Balance</th>
                <th className="text-right p-3">Wagered</th>
                <th className="text-center p-3">KYC</th>
                <th className="text-center p-3">Status</th>
                <th className="text-right p-3">Joined</th>
                <th className="text-center p-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pageUsers.map((u, i) => (
                <tr key={u.id} className={`border-b border-white/[0.03] hover:bg-white/[0.02] ${i % 2 === 0 ? "" : "bg-white/[0.01]"}`}>
                  <td className="p-3 text-white/70">{u.email}</td>
                  <td className="p-3 text-white/30 font-mono text-[10px]">{u.wallet_address !== "—" ? `${u.wallet_address.slice(0, 8)}...` : "—"}</td>
                  <td className="p-3 text-right font-bold text-white">${u.balance.toFixed(2)}</td>
                  <td className="p-3 text-right text-white/50">${u.total_wagered.toFixed(2)}</td>
                  <td className="p-3 text-center">
                    <Select value={u.kyc_status} onValueChange={v => updateKyc(u.id, v)}>
                      <SelectTrigger className={`h-6 w-24 text-[10px] border-0 ${KYC_COLORS[u.kyc_status] || ""}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {KYC_OPTIONS.map(k => <SelectItem key={k} value={k} className="text-xs capitalize">{k}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="p-3 text-center">
                    <span className={`text-[10px] px-2 py-0.5 rounded-full ${STATUS_COLORS[u.account_status] || ""}`}>
                      {u.account_status}
                    </span>
                  </td>
                  <td className="p-3 text-right text-white/30">{u.joined ? new Date(u.joined).toLocaleDateString() : "—"}</td>
                  <td className="p-3 text-center">
                    <div className="flex items-center justify-center gap-1">
                      <button onClick={() => viewUser(u.id)} className="p-1.5 rounded hover:bg-white/[0.06] text-white/40 hover:text-white" title="View"><Eye className="h-3.5 w-3.5" /></button>
                      <button onClick={() => viewTxHistory(u.id)} className="p-1.5 rounded hover:bg-white/[0.06] text-blue-400/60 hover:text-blue-400" title="Transactions"><CreditCard className="h-3.5 w-3.5" /></button>
                      {u.account_status === "active" && (
                        <>
                          <button onClick={() => updateAccountStatus(u.id, "suspended")} className="p-1.5 rounded hover:bg-yellow-500/10 text-yellow-400/60 hover:text-yellow-400" title="Suspend"><UserX className="h-3.5 w-3.5" /></button>
                          <button onClick={() => updateAccountStatus(u.id, "banned")} className="p-1.5 rounded hover:bg-red-500/10 text-red-400/60 hover:text-red-400" title="Ban"><Ban className="h-3.5 w-3.5" /></button>
                        </>
                      )}
                      {(u.account_status === "suspended" || u.account_status === "banned") && (
                        <button onClick={() => updateAccountStatus(u.id, "active")} className="p-1.5 rounded hover:bg-green-500/10 text-green-400/60 hover:text-green-400" title="Unban"><UserCheck className="h-3.5 w-3.5" /></button>
                      )}
                      <button onClick={() => setResetTarget(u)} className="p-1.5 rounded hover:bg-orange-500/10 text-orange-400/60 hover:text-orange-400" title="Reset Balance"><RotateCcw className="h-3.5 w-3.5" /></button>
                    </div>
                  </td>
                </tr>
              ))}
              {pageUsers.length === 0 && (
                <tr><td colSpan={8} className="p-8 text-center text-white/20">No users found</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {pageCount > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-white/[0.04]">
            <span className="text-[10px] text-white/20">{filtered.length} users total</span>
            <div className="flex gap-1">
              {Array.from({ length: Math.min(pageCount, 10) }).map((_, i) => (
                <button key={i} onClick={() => setPage(i)}
                  className={`px-2.5 py-1 rounded text-[10px] font-bold transition-colors ${page === i ? "casino-gold-gradient text-black" : "text-white/30 hover:text-white/60"}`}>
                  {i + 1}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* User detail panel */}
      {selectedUser && !txModalOpen && (
        <div className="rounded-xl border p-5 space-y-4" style={{ background: "#0f0f1a", borderColor: "hsl(45,100%,60%,0.15)" }}>
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-white">{selectedUser.email}</h3>
              <p className="text-[10px] text-white/20 font-mono">{selectedUser.id}</p>
              <div className="flex gap-2 mt-1">
                <span className={`text-[10px] px-2 py-0.5 rounded-full ${STATUS_COLORS[selectedUser.account_status]}`}>{selectedUser.account_status}</span>
                <span className={`text-[10px] px-2 py-0.5 rounded-full ${KYC_COLORS[selectedUser.kyc_status]}`}>KYC: {selectedUser.kyc_status}</span>
              </div>
            </div>
            <div className="flex gap-2">
              {selectedUser.account_status === "active" ? (
                <>
                  <Button size="sm" variant="outline" onClick={() => updateAccountStatus(selectedUser.id, "suspended")} className="text-[10px] h-7 border-yellow-500/20 text-yellow-400"><UserX className="h-3 w-3 mr-1" />Suspend</Button>
                  <Button size="sm" variant="outline" onClick={() => updateAccountStatus(selectedUser.id, "banned")} className="text-[10px] h-7 border-red-500/20 text-red-400"><Ban className="h-3 w-3 mr-1" />Ban</Button>
                </>
              ) : (
                <Button size="sm" onClick={() => updateAccountStatus(selectedUser.id, "active")} className="text-[10px] h-7 bg-green-600 text-white"><UserCheck className="h-3 w-3 mr-1" />Unban</Button>
              )}
              <button onClick={() => setSelectedUser(null)} className="text-white/20 hover:text-white text-xs">✕ Close</button>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2">
            {[
              { label: "Balance", value: `$${selectedUser.balance.toFixed(2)}`, cls: "text-white" },
              { label: "Wagered", value: `$${selectedUser.total_wagered.toFixed(2)}`, cls: "casino-gold-text" },
              { label: "Won", value: `$${selectedUser.total_won.toFixed(2)}`, cls: "casino-neon-text" },
              { label: "Bets", value: selectedUser.total_bets, cls: "text-white/60" },
            ].map(s => (
              <div key={s.label} className="rounded-lg p-3 text-center border border-white/[0.06]" style={{ background: "#050510" }}>
                <div className="text-[9px] text-white/20 uppercase tracking-widest">{s.label}</div>
                <div className={`text-sm font-bold ${s.cls}`}>{s.value}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <h4 className="text-[10px] text-white/30 uppercase tracking-widest flex items-center gap-1"><CreditCard className="h-3 w-3" /> Edit Balance</h4>
              <Input type="number" value={editAmount} onChange={e => setEditAmount(e.target.value)} placeholder="Amount"
                className="text-xs h-8" style={{ background: "#050510", borderColor: "rgba(255,255,255,0.06)" }} />
              <Input value={editReason} onChange={e => setEditReason(e.target.value)} placeholder="Reason"
                className="text-xs h-8" style={{ background: "#050510", borderColor: "rgba(255,255,255,0.06)" }} />
              <div className="flex gap-2">
                <Button size="sm" onClick={() => handleEditBalance("credit")} disabled={actionLoading}
                  className="text-[10px] h-7 casino-neon-gradient text-black">+ Credit</Button>
                <Button size="sm" onClick={() => handleEditBalance("debit")} disabled={actionLoading}
                  variant="outline" className="text-[10px] h-7 border-red-500/20 text-red-400">- Debit</Button>
              </div>
            </div>
            <div className="space-y-2">
              <h4 className="text-[10px] text-white/30 uppercase tracking-widest flex items-center gap-1"><Gift className="h-3 w-3" /> Credit Bonus</h4>
              <Input type="number" value={bonusAmount} onChange={e => setBonusAmount(e.target.value)} placeholder="Bonus amount"
                className="text-xs h-8" style={{ background: "#050510", borderColor: "rgba(255,255,255,0.06)" }} />
              <Input value={bonusReason} onChange={e => setBonusReason(e.target.value)} placeholder="Bonus reason"
                className="text-xs h-8" style={{ background: "#050510", borderColor: "rgba(255,255,255,0.06)" }} />
              <Button size="sm" onClick={handleBonus} disabled={actionLoading}
                className="text-[10px] h-7 casino-gold-gradient text-black w-full">💰 Send Bonus</Button>
            </div>
          </div>

          <div>
            <h4 className="text-[10px] text-white/30 uppercase tracking-widest mb-2">Recent Bet History</h4>
            <div className="max-h-48 overflow-y-auto overflow-x-auto">
              <table className="w-full text-[10px]">
                <thead><tr className="text-white/20">
                  <th className="text-left p-2">Game</th><th className="text-right p-2">Bet</th>
                  <th className="text-right p-2">Multi</th><th className="text-right p-2">Payout</th>
                  <th className="text-center p-2">Result</th><th className="text-right p-2">Time</th>
                </tr></thead>
                <tbody>
                  {userBets.map((b: any) => (
                    <tr key={b.id} className="border-t border-white/[0.03]">
                      <td className="p-2 text-white capitalize">{b.game_type}</td>
                      <td className="p-2 text-right text-white">{Number(b.bet_amount).toFixed(2)}</td>
                      <td className="p-2 text-right casino-gold-text">{b.multiplier ? `${Number(b.multiplier).toFixed(2)}x` : "—"}</td>
                      <td className="p-2 text-right text-white">{Number(b.payout || 0).toFixed(2)}</td>
                      <td className="p-2 text-center"><span className={b.is_win ? "text-emerald-400" : "text-red-400"}>{b.is_win ? "WIN" : "LOSS"}</span></td>
                      <td className="p-2 text-right text-white/30">{b.created_at ? new Date(b.created_at).toLocaleString() : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Transaction History Modal */}
      <Dialog open={txModalOpen} onOpenChange={setTxModalOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto" style={{ background: "#0f0f1a", borderColor: "rgba(255,255,255,0.1)" }}>
          <DialogHeader>
            <DialogTitle className="text-white text-sm">Transaction History — {selectedUser?.email}</DialogTitle>
          </DialogHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-[10px]">
              <thead><tr className="text-white/20">
                <th className="text-left p-2">Type</th><th className="text-right p-2">Amount</th>
                <th className="text-right p-2">Before</th><th className="text-right p-2">After</th>
                <th className="text-left p-2">Description</th><th className="text-right p-2">Date</th>
              </tr></thead>
              <tbody>
                {userTxs.map((tx: any) => (
                  <tr key={tx.id} className="border-t border-white/[0.03]">
                    <td className="p-2"><span className={`px-1.5 py-0.5 rounded-full text-[9px] ${
                      tx.type === "win" ? "bg-emerald-500/10 text-emerald-400" :
                      tx.type === "bet" ? "bg-blue-500/10 text-blue-400" :
                      tx.type === "deposit" ? "bg-cyan-500/10 text-cyan-400" :
                      "bg-white/5 text-white/40"
                    }`}>{tx.type}</span></td>
                    <td className={`p-2 text-right font-mono ${Number(tx.amount) > 0 ? "text-green-400" : "text-red-400"}`}>{Number(tx.amount) > 0 ? "+" : ""}{Number(tx.amount).toFixed(2)}</td>
                    <td className="p-2 text-right text-white/30">{tx.balance_before != null ? Number(tx.balance_before).toFixed(2) : "—"}</td>
                    <td className="p-2 text-right text-white/50">{tx.balance_after != null ? Number(tx.balance_after).toFixed(2) : "—"}</td>
                    <td className="p-2 text-white/30">{tx.description || "—"}</td>
                    <td className="p-2 text-right text-white/20">{new Date(tx.created_at).toLocaleString()}</td>
                  </tr>
                ))}
                {userTxs.length === 0 && <tr><td colSpan={6} className="text-center text-white/20 py-6">No transactions</td></tr>}
              </tbody>
            </table>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!resetTarget} onOpenChange={(o) => !o && setResetTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset balance to $0?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="block">User: <b>{resetTarget?.email}</b></span>
              <span className="block mt-1">Current balance: <b className="text-orange-400">${Number(resetTarget?.balance ?? 0).toFixed(2)}</b></span>
              <span className="block mt-2 text-xs text-white/50">This will set balance, total_deposited and total_won to 0. Action is logged in audit_logs.</span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleResetBalance} disabled={actionLoading} className="bg-orange-600 hover:bg-orange-700">
              {actionLoading ? "Resetting…" : "Reset balance"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
