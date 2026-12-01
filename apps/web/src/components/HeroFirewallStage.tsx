"use client";

import { useRef } from "react";
import { motion, useMotionTemplate, useMotionValue, useSpring } from "motion/react";

export type FirewallStageMode = "strkBTC" | "USDC" | "STRK20";

const MODE_META: Record<
  FirewallStageMode,
  { accent: string; glow: string; badge: string; ruleA: string; ruleB: string }
> = {
  strkBTC: {
    accent: "#f7931a",
    glow: "rgba(247, 147, 26, 0.28)",
    badge: "SPEND FIREWALL ACTIVE",
    ruleA: "MAX $50/TX • CAIRO ENFORCED",
    ruleB: "ALLOWLIST + KILL SWITCH",
  },
  USDC: {
    accent: "#38bdf8",
    glow: "rgba(56, 189, 248, 0.28)",
    badge: "HTTP 402 SETTLEMENT",
    ruleA: "FIXED TIER • $5.00 USDC",
    ruleB: "POSEIDON AUDIT RECEIPT",
  },
  STRK20: {
    accent: "#10b981",
    glow: "rgba(16, 185, 129, 0.28)",
    badge: "ERC-8004 PROOF-OF-WORK",
    ruleA: "4-CHECK ANTI-SYBIL GATE",
    ruleB: "STRK20 PRIVACY OPTIONAL",
  },
};

interface HeroFirewallStageProps {
  mode: FirewallStageMode;
  vaultAddress: string;
  remainingEpochUsdc?: string;
  paused?: boolean;
  running?: boolean;
}

export function HeroFirewallStage({
  mode,
  vaultAddress,
  remainingEpochUsdc = "100.00",
  paused = false,
  running = false,
}: HeroFirewallStageProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const meta = MODE_META[mode];
  const accent = paused ? "#f43f5e" : meta.accent;
  const glow = paused ? "rgba(244, 63, 94, 0.3)" : meta.glow;

  // Smooth spring-damped 3D mouse-tracked parallax tilt + moving specular spotlight
  const rawRotateX = useMotionValue(0);
  const rawRotateY = useMotionValue(0);
  const rawSpotX = useMotionValue(50);
  const rawSpotY = useMotionValue(50);

  const rotateX = useSpring(rawRotateX, { stiffness: 140, damping: 20 });
  const rotateY = useSpring(rawRotateY, { stiffness: 140, damping: 20 });
  const spotX = useSpring(rawSpotX, { stiffness: 160, damping: 26 });
  const spotY = useSpring(rawSpotY, { stiffness: 160, damping: 26 });

  const spotlightBg = useMotionTemplate`radial-gradient(360px circle at ${spotX}% ${spotY}%, ${glow}, transparent 70%)`;

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / Math.max(rect.width, 1);
    const py = (e.clientY - rect.top) / Math.max(rect.height, 1);
    rawRotateY.set((px - 0.5) * 18);
    rawRotateX.set((0.5 - py) * 16);
    rawSpotX.set(px * 100);
    rawSpotY.set(py * 100);
  };

  const handlePointerLeave = () => {
    rawRotateX.set(0);
    rawRotateY.set(0);
    rawSpotX.set(50);
    rawSpotY.set(50);
  };

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={{ perspective: "1100px" }}
      className="relative h-[400px] xl:h-[460px] w-full rounded-xl border border-white/10 bg-[#050607] overflow-hidden select-none group cursor-crosshair transition-colors duration-300 hover:border-white/20"
    >
      {/* Dynamic Mouse-Tracked Specular Glow */}
      <motion.div
        aria-hidden="true"
        style={{ background: spotlightBg }}
        className="pointer-events-none absolute inset-0 z-10 opacity-90 transition-opacity duration-300"
      />

      {/* Pulsing Core Aura Behind Obsidian Prism */}
      <motion.div
        aria-hidden="true"
        animate={{
          scale: running ? [1, 1.22, 1] : [1, 1.1, 1],
          opacity: running ? [0.45, 0.78, 0.45] : [0.28, 0.48, 0.28],
        }}
        transition={{
          duration: running ? 1.8 : 4.6,
          repeat: Infinity,
          ease: "easeInOut",
        }}
        style={{
          background: `radial-gradient(circle, ${glow} 0%, transparent 65%)`,
        }}
        className="pointer-events-none absolute inset-6 z-0 rounded-full blur-2xl"
      />

      {/* Interactive 3D Tilted Centerpiece */}
      <motion.div
        style={{
          rotateX,
          rotateY,
          transformStyle: "preserve-3d",
        }}
        className="relative z-10 flex h-full w-full items-center justify-center"
      >
        {/* Outer Counter-Rotating Orbital Telemetry HUD Ring */}
        <motion.svg
          viewBox="0 0 420 420"
          aria-hidden="true"
          animate={{ rotate: 360 }}
          transition={{ duration: running ? 10 : 32, repeat: Infinity, ease: "linear" }}
          className="pointer-events-none absolute h-[340px] w-[340px] sm:h-[370px] sm:w-[370px] opacity-70"
        >
          <circle
            cx="210"
            cy="210"
            r="192"
            fill="none"
            stroke="rgba(244,244,240,0.12)"
            strokeWidth="1"
            strokeDasharray="4 8"
          />
          <circle
            cx="210"
            cy="210"
            r="192"
            fill="none"
            stroke={accent}
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray="64 1140"
          />
          <circle cx="210" cy="18" r="3.5" fill={accent} />
        </motion.svg>

        {/* Inner Counter-Rotating Precision Ring */}
        <motion.svg
          viewBox="0 0 420 420"
          aria-hidden="true"
          animate={{ rotate: -360 }}
          transition={{ duration: running ? 14 : 46, repeat: Infinity, ease: "linear" }}
          className="pointer-events-none absolute h-[290px] w-[290px] sm:h-[320px] sm:w-[320px] opacity-65"
        >
          <circle
            cx="210"
            cy="210"
            r="156"
            fill="none"
            stroke="rgba(244,244,240,0.1)"
            strokeWidth="1"
            strokeDasharray="2 10"
          />
          <circle
            cx="210"
            cy="210"
            r="156"
            fill="none"
            stroke="#10b981"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeDasharray="42 940"
          />
        </motion.svg>

        {/* Floating Nano Banana 3D Smoked Obsidian & Titanium Firewall Core */}
        <motion.div
          animate={{
            y: [0, -9, 0],
            scale: running ? [1, 1.045, 1] : [1, 1.02, 1],
          }}
          transition={{
            duration: running ? 2.2 : 5.8,
            repeat: Infinity,
            ease: "easeInOut",
          }}
          style={{ transform: "translateZ(36px)" }}
          className="relative flex items-center justify-center"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/firewall-core.jpg"
            alt="VeilLink Obsidian Cryptographic Spend Firewall Core"
            className="h-[260px] w-[260px] sm:h-[296px] sm:w-[296px] object-contain rounded-full mix-blend-lighten drop-shadow-[0_0_32px_rgba(247,147,26,0.22)]"
          />
        </motion.div>
      </motion.div>

      {/* Floating Corner Telemetry HUD Chips */}
      <div className="pointer-events-none absolute top-3.5 left-3.5 right-3.5 z-20 flex items-center justify-between gap-2">
        <motion.div
          animate={{ y: [0, -3, 0] }}
          transition={{ duration: 4.2, repeat: Infinity, ease: "easeInOut" }}
          className="mono-hash inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#08090a]/85 backdrop-blur-md px-2.5 py-1 text-[10px] text-neutral-300"
        >
          <span
            className="h-1.5 w-1.5 rounded-full animate-pulse"
            style={{ backgroundColor: accent }}
          />
          {meta.ruleA}
        </motion.div>

        <motion.div
          key={paused ? "paused" : mode}
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          style={{ color: accent, borderColor: `${accent}55` }}
          className="mono-hash rounded-md border bg-[#08090a]/90 backdrop-blur-md px-2.5 py-1 text-[10px] font-semibold"
        >
          {paused ? "KILL SWITCH ENGAGED" : meta.badge}
        </motion.div>
      </div>

      {/* Floating Bottom Status Strip */}
      <div className="pointer-events-none absolute bottom-3.5 left-3.5 right-3.5 z-20 rounded-lg border border-white/10 bg-[#08090a]/88 backdrop-blur-md px-3.5 py-2.5 flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="mono-hash text-neutral-400 truncate">
            Vault: <span className="text-[#f4f4f0]">{vaultAddress}</span>
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="mono-hash text-[10px] text-neutral-400 hidden sm:inline">
            BUDGET: <span className="text-[#10b981]">${remainingEpochUsdc}</span>
          </span>
          <span className="mono-hash text-[10px] font-semibold text-[#10b981]">
            36 TESTS • 1,280 FUZZ
          </span>
        </div>
      </div>
    </div>
  );
}
