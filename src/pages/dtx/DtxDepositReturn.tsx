import { useEffect, useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { CheckCircle2, XCircle, Loader2, ArrowRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export default function DtxDepositReturn() {
  const [params] = useSearchParams();
  const status = params.get("status") || "pending";
  const order = params.get("order") || "";
  const msg = params.get("msg") || "";
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);

  // On successful payment, try to qualify any pending referral.
  // qualify_referral is idempotent and only credits when total_deposited >= $10.
  useEffect(() => {
    if (status !== "success") return;
    (async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        await supabase.rpc("qualify_referral", { p_referee_id: user.id });
      } catch {/* ignore */}
    })();
  }, [status]);

  const ok = status === "success";
  const aborted = status === "aborted";
  const failed = status === "failed" || status === "error";

  return (
    <div className="min-h-screen bg-dtx-bg flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-dtx-border bg-dtx-panel p-8 text-center space-y-5">
        {ok ? (
          <CheckCircle2 className="h-16 w-16 mx-auto text-dtx-mint" />
        ) : failed || aborted ? (
          <XCircle className="h-16 w-16 mx-auto text-red-400" />
        ) : (
          <Loader2 className="h-16 w-16 mx-auto text-dtx-mint animate-spin" />
        )}

        <h1 className="font-display text-2xl font-bold text-dtx-text">
          {ok ? "Payment Successful" : aborted ? "Payment Cancelled" : failed ? "Payment Failed" : "Processing…"}
        </h1>
        <p className="text-sm text-dtx-muted">
          {ok && "Your casino balance has been credited. You can start playing now."}
          {aborted && "You cancelled the payment. No charge was made."}
          {failed && (msg || "We could not complete your payment. Please try again or use another method.")}
          {!ok && !failed && !aborted && "Confirming with the payment gateway…"}
        </p>

        {order && (
          <div className="text-[11px] text-dtx-muted font-mono break-all">
            Order: {order}
          </div>
        )}

        <Link
          to="/dtx"
          className="inline-flex items-center justify-center gap-2 w-full h-12 rounded-xl bg-dtx-mint text-dtx-bg font-bold text-sm hover:bg-dtx-mint-bright transition"
        >
          Back to Casino <ArrowRight className="h-4 w-4" />
        </Link>
        <span className="hidden">{tick}</span>
      </div>
    </div>
  );
}
