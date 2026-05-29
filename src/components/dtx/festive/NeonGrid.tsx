export default function NeonGrid() {
  return (
    <div className="absolute inset-0 pointer-events-none opacity-[0.18]" aria-hidden>
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            "linear-gradient(hsl(var(--dtx-mint)/0.5) 1px, transparent 1px), linear-gradient(90deg, hsl(var(--dtx-mint)/0.5) 1px, transparent 1px)",
          backgroundSize: "60px 60px",
          maskImage: "radial-gradient(ellipse at 50% 40%, black 30%, transparent 75%)",
          WebkitMaskImage: "radial-gradient(ellipse at 50% 40%, black 30%, transparent 75%)",
        }}
      />
    </div>
  );
}
