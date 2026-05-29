import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ShieldCheck, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import EmailAuthFlow from "@/components/auth/EmailAuthFlow";
import DtxButton from "@/components/ui/DtxButton";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/use-toast";

import { getPostAuthRoute } from "@/lib/postAuthRoute";


export default function DtxLogin() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectParam = searchParams.get("redirect");
  const isSafeRedirect = !!redirectParam && redirectParam.startsWith("/") && !redirectParam.startsWith("//");
  const [checking, setChecking] = useState(true);
  const [mode, setMode] = useState<"signin" | "signup">("signin");

  const resolveDestination = async () => {
    if (isSafeRedirect) return redirectParam!;
    return await getPostAuthRoute();
  };

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) {
        const route = await resolveDestination();
        navigate(route, { replace: true });
      } else setChecking(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);



  if (checking) return <div className="min-h-screen bg-dtx-bg" />;

  return (
    <div className="min-h-screen w-full bg-dtx-bg text-dtx-text font-sans relative overflow-hidden grid place-items-center px-5 py-10">
      {/* Cinematic background */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,hsl(158_55%_10%)_0%,hsl(158_60%_5%)_60%,#020806_100%)]" />
        {/* Floating golden orbs */}
        <div className="absolute -top-32 -left-32 h-[480px] w-[480px] rounded-full bg-dtx-gold/15 blur-[140px] animate-orb-float" />
        <div className="absolute -bottom-32 -right-32 h-[560px] w-[560px] rounded-full bg-dtx-orange/15 blur-[160px] animate-orb-float" style={{ animationDelay: "3s" }} />
        <div className="absolute top-1/3 right-1/4 h-[300px] w-[300px] rounded-full bg-emerald-500/15 blur-[120px] animate-orb-float" style={{ animationDelay: "6s" }} />
        {/* subtle grid */}
        <div
          className="absolute inset-0 opacity-[0.06]"
          style={{
            backgroundImage:
              "linear-gradient(hsl(var(--dtx-gold)) 1px, transparent 1px), linear-gradient(90deg, hsl(var(--dtx-gold)) 1px, transparent 1px)",
            backgroundSize: "48px 48px",
            maskImage: "radial-gradient(ellipse at center, black 30%, transparent 75%)",
            WebkitMaskImage: "radial-gradient(ellipse at center, black 30%, transparent 75%)",
          }}
        />
        {/* tiny twinkle dots */}
        {Array.from({ length: 24 }).map((_, i) => (
          <span
            key={i}
            className="absolute rounded-full bg-dtx-gold/70 motion-safe:animate-pulse"
            style={{
              width: 2 + (i % 3),
              height: 2 + (i % 3),
              left: `${(i * 53) % 100}%`,
              top: `${(i * 37) % 100}%`,
              boxShadow: "0 0 10px hsl(var(--dtx-gold))",
              animationDelay: `${(i % 7) * 0.4}s`,
            }}
          />
        ))}
      </div>

      <Link
        to="/"
        className="absolute top-5 left-5 sm:top-8 sm:left-8 inline-flex items-center gap-1.5 text-sm text-dtx-muted hover:text-dtx-gold transition-colors z-10"
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </Link>

      <div className="relative z-10 w-full max-w-md">
        {/* Logo */}
        <div className="flex flex-col items-center text-center mb-7">
          <div className="relative">
            <div className="h-16 w-16 rounded-2xl bg-gradient-to-br from-dtx-gold via-dtx-orange to-dtx-red-hot grid place-items-center font-display font-black text-dtx-bg text-2xl shadow-[0_0_50px_hsl(var(--dtx-gold)/0.6)]">
              DX
            </div>
            <span className="absolute inset-0 rounded-2xl ring-2 ring-dtx-gold/40 motion-safe:animate-pulse-glow" />
          </div>
          <h1 className="mt-5 font-display text-3xl sm:text-4xl font-black">
            Welcome to{" "}
            <span
              className="bg-clip-text text-transparent bg-[length:300%_100%] motion-safe:animate-gradient-x"
              style={{ backgroundImage: "linear-gradient(110deg,#3dd9a6,#ff8a00,#ff2e6a,#ff8a00,#3dd9a6)" }}
            >
              DreamX
            </span>
          </h1>
          <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.3em] text-dtx-gold/90">
            <Sparkles className="h-3 w-3" />
            India's #1 Crypto Casino
          </p>
        </div>

        {/* Glass card with 3D tilt + rotating gradient border */}
        <div className="rounded-3xl">
        <div className="relative rounded-3xl p-[1.5px] overflow-hidden motion-safe:animate-flip-3d-in [transform-style:preserve-3d]">
          {/* spinning conic border */}
          <span
            className="absolute -inset-[60%] motion-safe:animate-border-spin"
            style={{
              background:
                "conic-gradient(from 0deg, hsl(var(--dtx-gold)) 0deg, transparent 60deg, hsl(var(--dtx-mint)) 120deg, transparent 200deg, hsl(var(--dtx-orange)) 280deg, transparent 360deg)",
            }}
            aria-hidden
          />
          <div className="relative rounded-3xl bg-dtx-bg/85 backdrop-blur-xl ring-1 ring-white/10 p-6 sm:p-8 overflow-hidden">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-dtx-gold/80 to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-dtx-mint/60 to-transparent" />

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/5 ring-1 ring-white/10 mb-5">
              {(["signin", "signup"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`py-2 text-xs font-bold uppercase tracking-[0.15em] rounded-lg transition-all ${
                    mode === m
                      ? "bg-gradient-to-r from-dtx-gold to-dtx-orange text-dtx-bg shadow-[0_0_20px_hsl(var(--dtx-gold)/0.4)]"
                      : "text-dtx-muted hover:text-white"
                  }`}
                >
                  {m === "signin" ? "Sign In" : "Sign Up"}
                </button>
              ))}
            </div>

            <div className="text-center mb-5">
              <h2 className="font-display text-xl font-bold">
                {mode === "signin" ? "Welcome back" : "Create your account"}
              </h2>
              <p className="text-xs text-dtx-muted mt-1">
                {mode === "signin"
                  ? "Sign in with your email and password."
                  : "Create an account with email and password."}
                <br />
                <span className="text-dtx-muted/70">
                  {mode === "signin" ? "New here? Switch to Sign Up." : "Already registered? Use Sign In."}
                </span>
              </p>
            </div>

            <EmailAuthFlow
              mode={mode}
              onSuccess={async () => {
                if (mode === "signup") return;
                const route = await resolveDestination();
                navigate(route, { replace: true });
              }}
            />


            <div className="mt-6 flex items-center justify-center gap-1.5 text-[10px] uppercase tracking-[0.25em] text-dtx-muted/80">
              <ShieldCheck className="h-3 w-3 text-dtx-mint" />
              Encrypted · 18+ · Provably fair
            </div>
          </div>
        </div>
        </div>

        <p className="text-center text-[11px] text-dtx-muted/70 mt-5">
          By continuing you agree to our{" "}
          <Link to="/quick/terms" className="underline hover:text-dtx-gold">Terms</Link> and{" "}
          <Link to="/quick/privacy-policy" className="underline hover:text-dtx-gold">Privacy Policy</Link>.
        </p>
      </div>
    </div>
  );
}
