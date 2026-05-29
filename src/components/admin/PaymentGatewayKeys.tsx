import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Save, Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";

type Row = { key: string; value: string };
const KEYS = [
  { key: "razorpay_key_id", label: "Key ID", placeholder: "rzp_live_xxxxxxxx", reveal: true },
  { key: "razorpay_key_secret", label: "Key Secret", placeholder: "•••••••••••••••", reveal: false },
  { key: "razorpay_webhook_secret", label: "Webhook Secret", placeholder: "•••••••••••••••", reveal: false },
];

export default function PaymentGatewayKeys() {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [show, setShow] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("payment_gateway_keys")
      .select("key, value")
      .in("key", KEYS.map((k) => k.key));
    if (error) {
      toast.error(error.message);
    } else {
      const map: Record<string, string> = {};
      (data as Row[] | null)?.forEach((r) => (map[r.key] = r.value || ""));
      setVals(map);
    }
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const save = async () => {
    setSaving(true);
    try {
      const rows = KEYS.map(({ key }) => ({ key, value: (vals[key] ?? "").trim() }));
      const { error } = await supabase
        .from("payment_gateway_keys")
        .upsert(rows, { onConflict: "key" });
      if (error) throw error;
      toast.success("Razorpay keys saved");
    } catch (e: any) {
      toast.error(e.message ?? "Failed to save keys");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl ring-1 ring-white/10 bg-white/[0.02] p-5 mt-6">
      <h2 className="text-sm font-semibold mb-1">Payment Gateway Keys</h2>
      <p className="text-xs text-white/50 mb-4">
        Razorpay API credentials. Stored in the database (admin-only RLS) and read by the deposit edge functions.
      </p>

      {loading ? (
        <div className="flex items-center justify-center py-8 text-white/40">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : (
        <div className="space-y-3">
          {KEYS.map(({ key, label, placeholder, reveal }) => {
            const isShown = show[key] ?? reveal;
            return (
              <div key={key}>
                <label className="text-[11px] uppercase tracking-wider text-white/40">{label}</label>
                <div className="flex gap-2 mt-1">
                  <Input
                    type={isShown ? "text" : "password"}
                    value={vals[key] ?? ""}
                    onChange={(e) => setVals((v) => ({ ...v, [key]: e.target.value }))}
                    placeholder={placeholder}
                    className="bg-black/40 border-white/10 text-white font-mono text-sm"
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={() => setShow((s) => ({ ...s, [key]: !isShown }))}
                  >
                    {isShown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
            );
          })}

          <div className="flex justify-end pt-2">
            <Button onClick={save} disabled={saving} className="gap-2">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save Keys
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
