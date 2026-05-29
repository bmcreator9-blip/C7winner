import { useState } from "react";
import { Mail, Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import DtxButton from "@/components/ui/DtxButton";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/use-toast";

interface Props {
  mode?: "signin" | "signup";
  onSuccess?: () => void | Promise<void>;
}

export default function EmailAuthFlow({ mode = "signin", onSuccess }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = email.trim().toLowerCase();
    if (!normalized || !normalized.includes("@")) {
      toast({ title: "Enter a valid email", variant: "destructive" });
      return;
    }
    if (!password || password.length < 6) {
      toast({ title: "Password must be at least 6 characters", variant: "destructive" });
      return;
    }
    setLoading(true);
    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email: normalized,
          password,
          options: { emailRedirectTo: `${window.location.origin}/dtx` },
        });
        if (error) throw error;
        toast({ title: "Account created!", description: "You can sign in now." });
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: normalized, password });
        if (error) throw error;
        toast({ title: "Welcome back!" });
      }
      await onSuccess?.();
    } catch (err: any) {
      toast({ title: mode === "signup" ? "Sign up failed" : "Sign in failed", description: err?.message ?? String(err), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="relative">
        <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-dtx-muted" />
        <Input
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="pl-9 h-12 bg-white/5 border-white/10 text-dtx-text placeholder:text-dtx-muted"
        />
      </div>
      <div className="relative">
        <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-dtx-muted" />
        <Input
          type="password"
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          required
          minLength={6}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={mode === "signup" ? "Password (min 6 chars)" : "Password"}
          className="pl-9 h-12 bg-white/5 border-white/10 text-dtx-text placeholder:text-dtx-muted"
        />
      </div>
      <DtxButton type="submit" variant="primary" size="lg" fullWidth loading={loading} disabled={loading}>
        {mode === "signup" ? "Create account" : "Sign in"}
      </DtxButton>
    </form>
  );
}
