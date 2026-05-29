import UonoGameShell from "@/components/casino/UonoGameShell";
import { ShieldCheck, Hash, Lock, GitBranch } from "lucide-react";

const STEPS = [
  { icon: Hash, title: "Server seed hash", body: "Before each round, the server publishes the SHA-256 hash of its secret seed. The seed itself stays sealed." },
  { icon: GitBranch, title: "Client seed + nonce", body: "Your client seed and an incrementing nonce are combined with the server seed to derive every outcome." },
  { icon: Lock, title: "HMAC-SHA256 outcome", body: "Outcomes are computed as HMAC(serverSeed, clientSeed:nonce). No party can bias results." },
  { icon: ShieldCheck, title: "Reveal & verify", body: "After rotation, the server seed is revealed. You can re-hash and replay every bet to confirm fairness." },
];

export default function DtxProvablyFairPage() {
  return (
    <UonoGameShell title="Provably Fair" icon="🛡️">
      <section className="space-y-4">
        <div className="rounded-2xl p-5 bg-white/[0.03] border border-white/10">
          <p className="text-[10px] uppercase tracking-[0.3em] text-emerald-300">Trust layer</p>
          <h1 className="text-2xl font-extrabold text-white mt-2">Provably fair, by design</h1>
          <p className="text-xs text-white/60 mt-2">
            Every bet is settled by a server-authoritative engine using cryptographic commitments.
            You can independently verify the integrity of any outcome.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2.5">
          {STEPS.map((s) => {
            const Icon = s.icon;
            return (
              <div key={s.title} className="rounded-xl p-4 bg-white/[0.03] border border-white/10">
                <div className="flex items-start gap-3">
                  <div className="h-9 w-9 rounded-lg bg-emerald-500/10 ring-1 ring-emerald-500/30 grid place-items-center text-emerald-300 shrink-0">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">{s.title}</h3>
                    <p className="text-xs text-white/60 mt-1 leading-relaxed">{s.body}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="rounded-xl p-4 bg-white/[0.03] border border-white/10">
          <h2 className="text-base font-bold text-white">Verify your active seeds</h2>
          <p className="text-xs text-white/60 mt-1.5">
            Open any game's bet panel to view your current server-seed hash, client seed, and nonce.
            Rotate seeds anytime from the wallet drawer to reset the audit chain.
          </p>
        </div>
      </section>
    </UonoGameShell>
  );
}
