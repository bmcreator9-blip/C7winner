/**
 * RazorpayDepositModal — minimal INR deposit dialog.
 *
 * Flow:
 *  1. User picks/enters INR amount
 *  2. Calls `razorpay-create-order` edge fn (JWT auto-attached by supabase-js)
 *  3. Loads Razorpay Checkout JS, opens `new window.Razorpay(...)`
 *  4. On success: closes modal, shows "Processing — balance updates shortly"
 *  5. Crediting happens server-side via `razorpay-webhook` → `rpc_credit_fiat_deposit`
 *  6. `casino_wallets` realtime change fires `onCredited` so parent can refresh
 */
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

const RZP_SDK_URL = "https://checkout.razorpay.com/v1/checkout.js";
const PRESETS = [500, 1000, 2500, 5000, 10000];

declare global {
  interface Window { Razorpay?: any }
}

function loadRazorpay(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const s = document.createElement("script");
    s.src = RZP_SDK_URL;
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCredited?: (amountInr: number) => void;
  userEmail?: string;
  userName?: string;
}

export function RazorpayDepositModal({ open, onOpenChange, onCredited, userEmail, userName }: Props) {
  const [amount, setAmount] = useState<number>(1000);
  const [loading, setLoading] = useState(false);
  const [awaitingWebhook, setAwaitingWebhook] = useState(false);
  const pendingOrderRef = useRef<string | null>(null);

  // Listen on casino_wallets for balance bumps — server credits via webhook
  useEffect(() => {
    if (!awaitingWebhook) return;
    let userId: string | null = null;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      userId = user.id;
      channel = supabase
        .channel(`rzp-credit-${userId}`)
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "casino_wallets", filter: `user_id=eq.${userId}` },
          () => {
            toast.success(`₹${amount} credited to your wallet`);
            setAwaitingWebhook(false);
            onCredited?.(amount);
            onOpenChange(false);
          },
        )
        .subscribe();
    })();
    // Safety timeout — webhook should arrive within ~10s
    const t = setTimeout(() => {
      if (awaitingWebhook) {
        toast.info("Still processing — your balance will update once Razorpay confirms.");
      }
    }, 15000);
    return () => {
      clearTimeout(t);
      if (channel) supabase.removeChannel(channel);
    };
  }, [awaitingWebhook, amount, onCredited, onOpenChange]);

  async function startCheckout() {
    if (amount < 100 || amount > 500000) {
      toast.error("Enter an amount between ₹100 and ₹5,00,000");
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("razorpay-create-order", {
        body: { amount_inr: amount },
      });
      if (error || !data?.order_id) {
        throw new Error(error?.message || data?.error || "Could not create order");
      }
      pendingOrderRef.current = data.order_id;

      const sdkReady = await loadRazorpay();
      if (!sdkReady) throw new Error("Failed to load Razorpay");

      const rzp = new window.Razorpay({
        key: data.key_id,
        order_id: data.order_id,
        amount: data.amount,
        currency: data.currency || "INR",
        name: "C7 Casinos",
        description: `Deposit ₹${amount}`,
        prefill: { email: userEmail, name: userName },
        theme: { color: "#3DD9A6" },
        modal: {
          ondismiss: () => {
            setLoading(false);
            toast.info("Payment cancelled");
          },
        },
        handler: () => {
          // Client cannot be trusted to credit — webhook does that.
          setLoading(false);
          setAwaitingWebhook(true);
          toast.success("Payment received — crediting your wallet…");
        },
      });
      rzp.on("payment.failed", (r: any) => {
        setLoading(false);
        toast.error(r?.error?.description || "Payment failed");
      });
      rzp.open();
    } catch (e: any) {
      setLoading(false);
      toast.error(e?.message || "Could not start payment");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-dtx-surface border-dtx-border max-w-md">
        <DialogHeader>
          <DialogTitle className="font-syne text-dtx-text">Deposit INR</DialogTitle>
          <DialogDescription className="text-dtx-text-dim">
            Add funds via Razorpay — UPI, cards, netbanking, wallets.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="grid grid-cols-5 gap-2">
            {PRESETS.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setAmount(v)}
                className={`rounded-md border py-2 text-xs font-mono transition-colors ${
                  amount === v
                    ? "border-dtx-primary bg-dtx-primary/10 text-dtx-primary"
                    : "border-dtx-border text-dtx-text-dim hover:border-dtx-primary/50"
                }`}
              >
                ₹{v.toLocaleString("en-IN")}
              </button>
            ))}
          </div>

          <div className="space-y-1">
            <label className="text-xs text-dtx-text-dim">Custom amount (₹)</label>
            <Input
              type="number"
              min={100}
              max={500000}
              step={100}
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value) || 0)}
              className="bg-dtx-bg border-dtx-border text-dtx-text font-mono"
              disabled={loading || awaitingWebhook}
            />
            <p className="text-[10px] text-dtx-text-dim">Min ₹100 · Max ₹5,00,000 per transaction</p>
          </div>

          <Button
            onClick={startCheckout}
            disabled={loading || awaitingWebhook}
            className="w-full bg-dtx-primary text-dtx-bg hover:bg-dtx-primary/90"
          >
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {awaitingWebhook ? "Waiting for confirmation…" : loading ? "Opening Razorpay…" : `Pay ₹${amount.toLocaleString("en-IN")}`}
          </Button>

          <p className="text-[10px] text-dtx-text-dim text-center">
            Secured by Razorpay · 256-bit TLS · Webhook-verified crediting
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
