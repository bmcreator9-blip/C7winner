import { useState, useRef, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import DtxButton from "@/components/ui/DtxButton";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { ShieldCheck, Lock, CheckCircle2, KeyRound, AlertTriangle } from "lucide-react";
type Step = "idle" | "enter" | "confirm" | "done" | "forgot-otp" | "forgot-enter" | "forgot-confirm";

export default function PinSetup() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("idle");
  const [pin, setPin] = useState(["", "", "", ""]);
  const [confirmPin, setConfirmPin] = useState(["", "", "", ""]);
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [hasPin, setHasPin] = useState(false);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const confirmRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    checkExistingPin();
  }, []);

  const checkExistingPin = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      setUserEmail(user.email ?? null);
      const { data } = await supabase
        .from('profiles')
        .select('two_factor_enabled')
        .eq('id', user.id)
        .single();
      setHasPin(!!data?.two_factor_enabled);
    } catch {
      setHasPin(false);
    }
  };

  const handleDigit = (
    index: number,
    value: string,
    arr: string[],
    setArr: React.Dispatch<React.SetStateAction<string[]>>,
    refs: React.MutableRefObject<(HTMLInputElement | null)[]>
  ) => {
    if (!/^\d?$/.test(value)) return;
    const next = [...arr];
    next[index] = value;
    setArr(next);
    if (value && index < 3) refs.current[index + 1]?.focus();
  };

  const handleKeyDown = (
    index: number,
    e: React.KeyboardEvent,
    arr: string[],
    setArr: React.Dispatch<React.SetStateAction<string[]>>,
    refs: React.MutableRefObject<(HTMLInputElement | null)[]>
  ) => {
    if (e.key === "Backspace" && !arr[index] && index > 0) {
      refs.current[index - 1]?.focus();
    }
  };

  const resetState = () => {
    setPin(["", "", "", ""]);
    setConfirmPin(["", "", "", ""]);
    setOtpCode("");
    setOtpSent(false);
    setStep("idle");
  };

  const startSetup = () => {
    resetState();
    setStep("enter");
    setTimeout(() => inputRefs.current[0]?.focus(), 100);
  };

  const startForgot = () => {
    setPin(["", "", "", ""]);
    setConfirmPin(["", "", "", ""]);
    setOtpCode("");
    setOtpSent(false);
    setStep("forgot-otp");
  };

  const sendForgotOtp = async () => {
    if (!userEmail) {
      toast.error("Account email unavailable");
      return;
    }
    setOtpSending(true);
    try {
      const { error } = await supabase.functions.invoke("send-otp-email", {
        body: { email: userEmail },
      });
      if (error) throw error;
      setOtpSent(true);
      toast.success(`Code sent to ${userEmail}`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to send code");
    } finally {
      setOtpSending(false);
    }
  };

  const goToConfirm = () => {
    if (pin.some((d) => !d)) {
      toast.error("Enter all 4 digits");
      return;
    }
    setStep("confirm");
    setTimeout(() => confirmRefs.current[0]?.focus(), 100);
  };

  const goToForgotEnter = () => {
    if (!/^\d{6}$/.test(otpCode)) {
      toast.error("Enter the 6-digit code from your email");
      return;
    }
    setStep("forgot-enter");
    setTimeout(() => inputRefs.current[0]?.focus(), 100);
  };

  const goToForgotConfirm = () => {
    if (pin.some((d) => !d)) {
      toast.error("Enter all 4 digits");
      return;
    }
    setStep("forgot-confirm");
    setTimeout(() => confirmRefs.current[0]?.focus(), 100);
  };

  const submitPin = async () => {
    if (confirmPin.some((d) => !d)) {
      toast.error("Enter all 4 digits");
      return;
    }
    const pinStr = pin.join("");
    const confirmStr = confirmPin.join("");
    if (pinStr !== confirmStr) {
      toast.error("PINs do not match");
      setConfirmPin(["", "", "", ""]);
      confirmRefs.current[0]?.focus();
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("verify-two-factor-pin", {
        body: { action: "setup", pin: pinStr },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setStep("done");
      setHasPin(true);
      toast.success("4-digit PIN set successfully!");
    } catch (err: any) {
      toast.error(err.message || "Failed to set PIN");
    } finally {
      setLoading(false);
    }
  };

  const submitResetPin = async () => {
    if (confirmPin.some((d) => !d)) {
      toast.error("Enter all 4 digits");
      return;
    }
    const pinStr = pin.join("");
    const confirmStr = confirmPin.join("");
    if (pinStr !== confirmStr) {
      toast.error("PINs do not match");
      setConfirmPin(["", "", "", ""]);
      confirmRefs.current[0]?.focus();
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("verify-two-factor-pin", {
        body: { action: "reset_otp", pin: pinStr, code: otpCode },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setStep("done");
      setHasPin(true);
      toast.success("PIN has been reset successfully!");
    } catch (err: any) {
      toast.error(err.message || "Failed to reset PIN");
      if (/code|otp|expired/i.test(err.message || "")) {
        setStep("forgot-otp");
        setOtpCode("");
      }
    } finally {
      setLoading(false);
    }
  };

  const PinInput = ({
    values,
    setValues,
    refs,
  }: {
    values: string[];
    setValues: React.Dispatch<React.SetStateAction<string[]>>;
    refs: React.MutableRefObject<(HTMLInputElement | null)[]>;
  }) => (
    <div className="flex justify-center gap-3">
      {values.map((v, i) => (
        <input
          key={i}
          ref={(el) => { refs.current[i] = el; }}
          type="password"
          inputMode="numeric"
          maxLength={1}
          value={v}
          onChange={(e) => handleDigit(i, e.target.value, values, setValues, refs)}
          onKeyDown={(e) => handleKeyDown(i, e, values, setValues, refs)}
          className="w-14 h-14 text-center text-2xl font-bold rounded-xl bg-casino-surface border-2 border-casino-border text-white focus:border-casino-neon focus:ring-1 focus:ring-[hsl(var(--casino-neon)/0.3)] outline-none transition-all"
        />
      ))}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) resetState(); }}>
      <DialogTrigger asChild>
        <DtxButton variant="primary" fullWidth>
          <KeyRound className="h-4 w-4" />
          {hasPin ? "Update Security PIN" : "Set 4-Digit PIN"}
        </DtxButton>
      </DialogTrigger>
      <DialogContent className="bg-casino-card border-casino-border max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 casino-neon-text">
            <ShieldCheck className="h-5 w-5" />
            {step.startsWith("forgot") ? "Reset Security PIN" : "Security PIN Setup"}
          </DialogTitle>
        </DialogHeader>

        {/* IDLE */}
        {step === "idle" && (
          <div className="space-y-4 text-center py-4">
            <div className="mx-auto h-16 w-16 rounded-2xl bg-[hsl(var(--casino-neon)/0.1)] flex items-center justify-center">
              <Lock className="h-8 w-8 casino-neon-text" />
            </div>
            <p className="text-sm text-[hsl(222,15%,55%)]">
              {hasPin
                ? "You already have a PIN set. Set a new one to replace it."
                : "Set a 4-digit PIN to add an extra layer of security to withdrawals and sensitive actions."}
            </p>
            <DtxButton variant="primary" fullWidth onClick={startSetup}>
              {hasPin ? "Change PIN" : "Set PIN"}
            </DtxButton>
            {hasPin && (
              <button
                onClick={startForgot}
                className="text-xs text-casino-neon hover:underline"
              >
                Forgot your PIN?
              </button>
            )}
          </div>
        )}

        {/* ENTER PIN (normal setup) */}
        {step === "enter" && (
          <div className="space-y-6 py-4">
            <p className="text-sm text-[hsl(222,15%,55%)] text-center">Enter your new 4-digit PIN</p>
            <PinInput values={pin} setValues={setPin} refs={inputRefs} />
            <DtxButton variant="primary" fullWidth onClick={goToConfirm} disabled={pin.some((d) => !d)}>
              Continue
            </DtxButton>
          </div>
        )}

        {/* CONFIRM PIN (normal setup) */}
        {step === "confirm" && (
          <div className="space-y-6 py-4">
            <p className="text-sm text-[hsl(222,15%,55%)] text-center">Confirm your 4-digit PIN</p>
            <PinInput values={confirmPin} setValues={setConfirmPin} refs={confirmRefs} />
            <DtxButton variant="primary" fullWidth onClick={submitPin} loading={loading} disabled={loading || confirmPin.some((d) => !d)}>
              Confirm PIN
            </DtxButton>
          </div>
        )}

        {/* FORGOT: OTP send + verify */}
        {step === "forgot-otp" && (
          <div className="space-y-5 py-4">
            <div className="mx-auto h-14 w-14 rounded-2xl bg-[hsl(40,90%,50%,0.12)] flex items-center justify-center">
              <AlertTriangle className="h-7 w-7 text-[hsl(40,90%,50%)]" />
            </div>
            <p className="text-sm text-[hsl(222,15%,55%)] text-center">
              We'll email a 6-digit code to <span className="text-white font-semibold">{userEmail || "your account"}</span> to verify your identity.
            </p>
            {!otpSent ? (
              <DtxButton variant="primary" fullWidth onClick={sendForgotOtp} loading={otpSending} disabled={otpSending || !userEmail}>
                Send code
              </DtxButton>
            ) : (
              <>
                <Input
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="6-digit code"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                  className="bg-casino-surface border-casino-border text-white text-center tracking-[0.4em] font-mono"
                  onKeyDown={(e) => e.key === "Enter" && goToForgotEnter()}
                />
                <DtxButton variant="primary" fullWidth onClick={goToForgotEnter} disabled={otpCode.length !== 6}>
                  Verify & continue
                </DtxButton>
                <button onClick={sendForgotOtp} disabled={otpSending}
                  className="w-full text-xs text-casino-neon hover:underline">
                  Resend code
                </button>
              </>
            )}
            <button onClick={() => setStep("idle")} className="w-full text-xs text-[hsl(222,15%,45%)] hover:text-white">
              ← Back
            </button>
          </div>
        )}

        {step === "forgot-enter" && (
          <div className="space-y-6 py-4">
            <p className="text-sm text-[hsl(222,15%,55%)] text-center">Enter your new 4-digit PIN</p>
            <PinInput values={pin} setValues={setPin} refs={inputRefs} />
            <DtxButton variant="primary" fullWidth onClick={goToForgotConfirm} disabled={pin.some((d) => !d)}>
              Continue
            </DtxButton>
          </div>
        )}

        {/* FORGOT: Confirm new PIN */}
        {step === "forgot-confirm" && (
          <div className="space-y-6 py-4">
            <p className="text-sm text-[hsl(222,15%,55%)] text-center">Confirm your new 4-digit PIN</p>
            <PinInput values={confirmPin} setValues={setConfirmPin} refs={confirmRefs} />
            <DtxButton variant="primary" fullWidth onClick={submitResetPin} loading={loading} disabled={loading || confirmPin.some((d) => !d)}>
              Reset PIN
            </DtxButton>
          </div>
        )}

        {/* DONE */}
        {step === "done" && (
          <div className="space-y-4 text-center py-6">
            <div className="mx-auto h-16 w-16 rounded-full bg-[hsl(155,84%,45%,0.15)] flex items-center justify-center">
              <CheckCircle2 className="h-8 w-8 text-[hsl(155,84%,45%)]" />
            </div>
            <p className="text-white font-semibold">PIN Set Successfully!</p>
            <p className="text-xs text-[hsl(222,15%,45%)]">Your security PIN is now active.</p>
            <DtxButton variant="secondary" onClick={() => setOpen(false)}>
              Done
            </DtxButton>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
