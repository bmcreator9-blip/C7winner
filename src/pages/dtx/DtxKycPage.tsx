import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ShieldCheck, Loader2, Upload, CheckCircle2, Clock, XCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export default function DtxKycPage() {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [existing, setExisting] = useState<any>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [form, setForm] = useState({ full_name: "", date_of_birth: "", country: "", document_type: "passport", document_number: "" });
  const [files, setFiles] = useState<{ front?: File; back?: File; selfie?: File }>({});

  useEffect(() => {
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) { setLoading(false); return; }
      setUserId(auth.user.id);
      const { data } = await supabase.from("kyc_submissions").select("*").eq("user_id", auth.user.id).maybeSingle();
      setExisting(data);
      setLoading(false);
    })();
  }, []);

  const upload = async (file: File, kind: string) => {
    const path = `${userId}/${kind}-${Date.now()}-${file.name.slice(0, 40)}`;
    const { error } = await supabase.storage.from("kyc-documents").upload(path, file, { upsert: false });
    if (error) throw error;
    return path;
  };

  const submit = async () => {
    if (!userId) return;
    if (!form.full_name || !form.date_of_birth || !form.country || !form.document_number) return toast.error("Fill all fields");
    if (!files.front || !files.selfie) return toast.error("Upload document front and selfie");
    setSubmitting(true);
    try {
      const [front, back, selfie] = await Promise.all([
        upload(files.front, "front"),
        files.back ? upload(files.back, "back") : Promise.resolve(null),
        upload(files.selfie, "selfie"),
      ]);
      const { error } = await supabase.from("kyc_submissions").insert({
        user_id: userId, ...form,
        document_front_path: front, document_back_path: back, selfie_path: selfie, status: "pending",
      });
      if (error) throw error;
      toast.success("KYC submitted for review");
      const { data } = await supabase.from("kyc_submissions").select("*").eq("user_id", userId).maybeSingle();
      setExisting(data);
    } catch (e: any) { toast.error(e.message); }
    finally { setSubmitting(false); }
  };

  if (loading) return <div className="min-h-screen bg-dtx-bg flex items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-white/40" /></div>;

  return (
    <div className="min-h-screen bg-dtx-bg text-dtx-text pb-20">
      <header className="sticky top-0 z-20 bg-dtx-bg/95 backdrop-blur border-b border-white/10">
        <div className="flex items-center gap-3 px-4 py-3">
          <Link to="/dtx" className="p-2 -ml-2 rounded-lg hover:bg-white/5"><ArrowLeft className="h-5 w-5" /></Link>
          <h1 className="text-lg font-bold flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-cyan-400" /> Identity Verification</h1>
        </div>
      </header>

      <div className="px-4 py-4 max-w-2xl mx-auto space-y-4">
        {existing && (
          <div className={`rounded-xl border p-4 flex gap-3 ${
            existing.status === "approved" ? "bg-emerald-500/10 border-emerald-500/40" :
            existing.status === "rejected" ? "bg-red-500/10 border-red-500/40" :
            "bg-amber-500/10 border-amber-500/40"}`}>
            {existing.status === "approved" ? <CheckCircle2 className="h-5 w-5 text-emerald-300" /> :
              existing.status === "rejected" ? <XCircle className="h-5 w-5 text-red-300" /> :
              <Clock className="h-5 w-5 text-amber-300" />}
            <div>
              <h3 className="font-semibold capitalize">{existing.status}</h3>
              <p className="text-sm text-white/70">{existing.review_note ?? (existing.status === "pending" ? "Under review (1-3 business days)" : "")}</p>
              <p className="text-xs text-white/50 mt-1">Submitted {new Date(existing.submitted_at).toLocaleString()}</p>
            </div>
          </div>
        )}

        {(!existing || existing.status === "rejected") && (
          <section className="rounded-2xl bg-white/5 border border-white/10 p-4 space-y-3">
            <h2 className="font-bold">Personal Details</h2>
            <Field label="Full legal name" value={form.full_name} onChange={(v) => setForm({ ...form, full_name: v })} />
            <Field label="Date of birth" type="date" value={form.date_of_birth} onChange={(v) => setForm({ ...form, date_of_birth: v })} />
            <Field label="Country" value={form.country} onChange={(v) => setForm({ ...form, country: v })} placeholder="e.g. India" />
            <label className="block">
              <span className="text-xs text-white/60">Document type</span>
              <select value={form.document_type} onChange={(e) => setForm({ ...form, document_type: e.target.value })}
                className="mt-1 w-full rounded-lg bg-black/30 border border-white/10 px-3 py-2 text-sm">
                <option value="passport">Passport</option>
                <option value="drivers_license">Driver's License</option>
                <option value="national_id">National ID</option>
                <option value="aadhaar">Aadhaar</option>
              </select>
            </label>
            <Field label="Document number" value={form.document_number} onChange={(v) => setForm({ ...form, document_number: v })} />

            <h2 className="font-bold pt-2">Documents</h2>
            <FileField label="Document front *" onPick={(f) => setFiles({ ...files, front: f })} file={files.front} />
            <FileField label="Document back (optional)" onPick={(f) => setFiles({ ...files, back: f })} file={files.back} />
            <FileField label="Selfie holding document *" onPick={(f) => setFiles({ ...files, selfie: f })} file={files.selfie} />

            <button onClick={submit} disabled={submitting}
              className="w-full py-2.5 rounded-xl bg-dtx-gold text-black font-semibold disabled:opacity-50">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin mx-auto" /> : "Submit for review"}
            </button>
            <p className="text-[10px] text-white/40 text-center">Files stored privately. Only admins can review.</p>
          </section>
        )}
      </div>
    </div>
  );
}

function Field({ label, value, onChange, type = "text", placeholder }: any) {
  return (
    <label className="block">
      <span className="text-xs text-white/60">{label}</span>
      <input type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        className="mt-1 w-full rounded-lg bg-black/30 border border-white/10 px-3 py-2 text-sm outline-none focus:border-dtx-gold/50" />
    </label>
  );
}

function FileField({ label, onPick, file }: { label: string; onPick: (f: File) => void; file?: File }) {
  return (
    <label className="block">
      <span className="text-xs text-white/60">{label}</span>
      <div className="mt-1 rounded-lg bg-black/30 border border-dashed border-white/20 px-3 py-3 text-sm flex items-center gap-2 cursor-pointer hover:border-dtx-gold/40">
        <Upload className="h-4 w-4 text-white/60" />
        <span className="truncate">{file?.name ?? "Choose file (image or PDF, max 5MB)"}</span>
        <input type="file" accept="image/*,application/pdf" hidden
          onChange={(e) => { const f = e.target.files?.[0]; if (f) { if (f.size > 5 * 1024 * 1024) return alert("Max 5MB"); onPick(f); } }} />
      </div>
    </label>
  );
}
