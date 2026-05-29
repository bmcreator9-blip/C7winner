import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Wallet, Gamepad2, Gift, LifeBuoy, Sparkles, ArrowRight, X } from "lucide-react";

type Step = {
  icon: React.ReactNode;
  title: string;
  body: string;
  cta?: { label: string; to: string };
};

const STEPS: Step[] = [
  {
    icon: <Sparkles className="w-7 h-7 text-[#FFCC00]" />,
    title: "Welcome to C7 Casinos",
    body: "A quick 60-second tour to get you spinning. You can skip anytime.",
  },
  {
    icon: <Wallet className="w-7 h-7 text-[#3DD9A6]" />,
    title: "Your Wallet",
    body: "Track balance, deposit USDT/INR, withdraw winnings, and view full transaction history — all in one place.",
    cta: { label: "Open Wallet", to: "/dtx/wallet" },
  },
  {
    icon: <Gamepad2 className="w-7 h-7 text-[#3DD9A6]" />,
    title: "Browse Games",
    body: "Slots, Crash, Mines, Plinko, Live tables and more. Every result is provably fair.",
    cta: { label: "Explore Games", to: "/dtx/games" },
  },
  {
    icon: <Gift className="w-7 h-7 text-[#ff8d2a]" />,
    title: "Bonuses & Promos",
    body: "Claim daily bonuses, welcome rewards, and VIP cashback. Check the Promotions tab regularly.",
    cta: { label: "View Promos", to: "/dtx/promotions" },
  },
  {
    icon: <LifeBuoy className="w-7 h-7 text-[#3DD9A6]" />,
    title: "Need Help?",
    body: "24/7 live chat, Telegram support, and our help center are one tap away from the bottom nav.",
  },
];

const TOUR_KEY = (uid: string) => `c7_welcome_tour_seen:${uid}`;

export default function WelcomeTour() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [uid, setUid] = useState<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    let mounted = true;

    const check = (userId: string | undefined) => {
      if (!mounted) return;
      if (!userId) {
        setOpen(false);
        setUid(null);
        return;
      }
      setUid(userId);
      try {
        if (!localStorage.getItem(TOUR_KEY(userId))) {
          setStep(0);
          // Slight delay so it doesn't fight initial page render
          setTimeout(() => mounted && setOpen(true), 700);
        }
      } catch {
        /* localStorage blocked – skip tour */
      }
    };

    supabase.auth.getSession().then(({ data }) => check(data.session?.user.id));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      check(session?.user.id);
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const finish = () => {
    if (uid) {
      try {
        localStorage.setItem(TOUR_KEY(uid), new Date().toISOString());
      } catch {
        /* ignore */
      }
    }
    setOpen(false);
  };

  const next = () => {
    if (step >= STEPS.length - 1) finish();
    else setStep((s) => s + 1);
  };

  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;
  const isFirst = step === 0;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && finish()}>
      <DialogContent
        className="max-w-md border-[#1a2f24] bg-gradient-to-b from-[#071C14] to-[#04100B] text-white p-0 overflow-hidden"
        // Hide native close so we use custom skip
      >
        <button
          onClick={finish}
          aria-label="Skip tour"
          className="absolute right-3 top-3 z-10 rounded-full p-1.5 text-white/60 hover:text-white hover:bg-white/10 transition"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="px-6 pt-8 pb-6 text-center">
          <div className="mx-auto mb-4 w-16 h-16 rounded-2xl bg-gradient-to-br from-[#3DD9A6]/20 to-[#ff8d2a]/10 border border-[#3DD9A6]/30 flex items-center justify-center">
            {current.icon}
          </div>
          <h2 className="text-xl font-semibold tracking-tight" style={{ fontFamily: "Syne, sans-serif" }}>
            {current.title}
          </h2>
          <p className="mt-2 text-sm text-white/70 leading-relaxed">{current.body}</p>
        </div>

        {/* Progress dots */}
        <div className="flex justify-center gap-1.5 pb-4">
          {STEPS.map((_, i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all ${
                i === step ? "w-6 bg-[#3DD9A6]" : "w-1.5 bg-white/20"
              }`}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 px-6 pb-6">
          <Button
            variant="ghost"
            onClick={finish}
            className="text-white/60 hover:text-white hover:bg-white/5"
          >
            {isFirst ? "Skip" : "Skip tour"}
          </Button>

          <div className="flex gap-2">
            {current.cta && (
              <Button
                variant="outline"
                className="border-[#3DD9A6]/40 text-[#3DD9A6] hover:bg-[#3DD9A6]/10 hover:text-[#3DD9A6]"
                onClick={() => {
                  const to = current.cta!.to;
                  finish();
                  navigate(to);
                }}
              >
                {current.cta.label}
              </Button>
            )}
            <Button
              onClick={next}
              className="bg-[#3DD9A6] hover:bg-[#34c293] text-[#04100B] font-semibold"
            >
              {isLast ? "Get Started" : (
                <>
                  Next <ArrowRight className="w-4 h-4 ml-1" />
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
