import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";

const KEY = "dtx_welcome_bonus_dismissed_v1";

export default function WelcomeBonusBanner() {
  const navigate = useNavigate();
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (localStorage.getItem(KEY)) return;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from("casino_wallets")
        .select("total_deposited")
        .eq("user_id", user.id)
        .eq("currency", "USDT")
        .maybeSingle();
      if (!data || Number(data.total_deposited ?? 0) === 0) setShow(true);
    })();
  }, []);

  if (!show) return null;

  return (
    <div style={{
      margin: "14px 12px 0",
      background: "linear-gradient(135deg, #1a0a00, #ff880022)",
      border: "1px solid #ff880044",
      borderRadius: 16,
      padding: 16,
      position: "relative",
      boxShadow: "0 8px 24px rgba(255,136,0,0.18)",
    }}>
      <button
        onClick={() => { localStorage.setItem(KEY, "1"); setShow(false); }}
        aria-label="Dismiss"
        style={{
          position: "absolute", top: 6, right: 8,
          background: "transparent", border: "none",
          color: "rgba(255,255,255,0.55)", fontSize: 18, cursor: "pointer",
        }}
      >×</button>
      <div style={{ fontSize: 11, fontWeight: 900, letterSpacing: 2, color: "#ffb070" }}>🎁 WELCOME BONUS</div>
      <div style={{
        fontSize: 20, fontWeight: 900, color: "#fff", marginTop: 4,
        fontFamily: "'Space Mono',monospace", textShadow: "0 0 12px #ff880088",
      }}>
        Deposit $10 → Get $10 FREE
      </div>
      <div style={{ fontSize: 11, color: "rgba(255,255,255,0.7)", marginTop: 2 }}>
        100% match up to $500 USDT
      </div>
      <button
        onClick={() => navigate("/dtx/deposit")}
        style={{
          marginTop: 12,
          background: "linear-gradient(135deg, #3dd9a6, #ffcc00)",
          border: "none", borderRadius: 12,
          padding: "10px 18px", fontWeight: 900, letterSpacing: 1,
          color: "#000", cursor: "pointer", boxShadow: "0 6px 16px #3dd9a666",
        }}
      >
        CLAIM NOW →
      </button>
    </div>
  );
}
