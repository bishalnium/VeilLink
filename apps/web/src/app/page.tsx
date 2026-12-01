"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "motion/react";
import {
  ArrowUpRight,
  Play,
  ShieldAlert,
  Zap,
  CheckCircle2,
  PauseOctagon,
  RefreshCw,
  Terminal,
  KeyRound,
  RotateCw,
  Coins,
} from "lucide-react";
import {
  HeroFirewallStage,
  type FirewallStageMode,
} from "@/components/HeroFirewallStage";
import Aurora from "@/components/reactbits/Aurora";
import { RollingPhrase } from "@/components/RollingPhrase";
import BlurText from "@/components/reactbits/BlurText";
import ShinyText from "@/components/reactbits/ShinyText";
import DecryptedText from "@/components/reactbits/DecryptedText";
import SpotlightCard from "@/components/reactbits/SpotlightCard";
import Magnet from "@/components/reactbits/Magnet";
import TiltedCard from "@/components/reactbits/TiltedCard";
import { ScrollReveal, StaggerGrid, StaggerItem, SMOOTH_EASE } from "@/components/MotionPrimitives";
import { shortenHex } from "@/lib/starknet";

const LIVE_SEPOLIA_CONTRACTS = [
  {
    name: "VeilPolicyVault (Spend Firewall)",
    address: "0x290bda35a5776fb4a344f219f6dbcccd9e6ede3bb8937861ed23ef404a08327",
    tag: "CORE #1",
  },
  {
    name: "VeilEscrow (Proof-of-Work + STRK20)",
    address: "0x5bd7e95f2f33fb19602aec1766784aa24a06e3024dc2020e1cd8f2db3557f3b",
    tag: "CORE #2",
  },
  {
    name: "ReceiptRegistry (Audit Proofs)",
    address: "0x652fe68e1bd2af159c70c144c94bb615070c87df6717f614b547618c1d1640c",
    tag: "VERIFIED TX",
  },
  {
    name: "VeilVesting (Retainer Extension)",
    address: "0x2894d2da75db11aa5889173f036c2d4c830273dbfa0389b643d941ede0efa15",
    tag: "EXTENSION",
  },
];

interface StarknetStatusResponse {
  online: boolean;
  network?: string;
  blockNumber?: number;
  contracts?: Record<string, string>;
  agentSession?: {
    publicKey: string;
    nonce: string;
    maxPerTxUsdc: string;
    epochLimitUsdc: string;
    epochDurationSecs: number;
    remainingEpochUsdc: string;
    active: boolean;
  };
  vault?: {
    paused: boolean;
    usdcBalance: string;
    strkBtcBalance: string;
    totalExecuted: number;
  };
  counts?: {
    escrows: number;
    streams: number;
    receipts: number;
  };
  balances?: {
    ownerUsdc: string;
    ownerStrkBtc: string;
    vendorUsdc: string;
    workerUsdc: string;
  };
  llmConfigured?: {
    groq: boolean;
    gemini: boolean;
    defaultGroqModel: string;
  };
  recentEvents?: Array<{
    id: string;
    type: string;
    timestamp: string;
    txHash?: string;
    status: string;
    summary: string;
  }>;
  error?: string;
}

interface StreamLog {
  id: string;
  kind: "step" | "llm" | "tx_confirmed" | "cairo_revert" | "error" | "done";
  title: string;
  detail: string;
  txHash?: string;
  code?: string;
  receipt?: Record<string, unknown>;
}

const MODES: { id: FirewallStageMode; label: string; accent: string; caption: string }[] = [
  {
    id: "strkBTC",
    label: "Spend Firewall",
    accent: "#f7931a",
    caption: "VeilPolicyVault — Per-Tx Caps, Rolling Budgets & Kill Switch in Cairo",
  },
  {
    id: "USDC",
    label: "x402 API Pay",
    accent: "#38bdf8",
    caption: "Policy-Bounded HTTP 402 Payments + Selective-Disclosure Receipts",
  },
  {
    id: "STRK20",
    label: "ERC-8004 Escrow",
    accent: "#10b981",
    caption: "Proof-of-Work Job Escrows + Optional STRK20 Private Settlement",
  },
];

const GROQ_MODELS = [
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
];

export default function AgentConsolePage() {
  const [vaultMode, setVaultMode] = useState<FirewallStageMode>("strkBTC");
  const activeMode = MODES.find((m) => m.id === vaultMode) ?? MODES[0];

  const [status, setStatus] = useState<StarknetStatusResponse | null>(null);
  const [running, setRunning] = useState(false);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [logs, setLogs] = useState<StreamLog[]>([]);
  const [latestReceipt, setLatestReceipt] = useState<Record<string, unknown> | null>(null);

  // Optional live Groq (Qwen/Llama) LLM controls
  const [showKeyPanel, setShowKeyPanel] = useState(false);
  const [groqApiKey, setGroqApiKey] = useState("");
  const [groqModel, setGroqModel] = useState("qwen/qwen3.8-27b");
  const [customPrompt, setCustomPrompt] = useState("");

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/starknet/status", { cache: "no-store" });
      const data = (await res.json()) as StarknetStatusResponse;
      setStatus(data);
    } catch {
      setStatus({ online: false, error: "Could not reach backend API" });
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  const runScenario = async (
    scenario: "full_5_step" | "prompt_injection_attack" | "x402_alpha_call" | "erc8004_validated_job"
  ) => {
    if (running) return;
    setRunning(true);
    setLogs([]);

    if (scenario === "x402_alpha_call") setVaultMode("USDC");
    else if (scenario === "erc8004_validated_job") setVaultMode("STRK20");
    else setVaultMode("strkBTC");

    try {
      const res = await fetch("/api/agent/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scenario,
          prompt: customPrompt.trim() || undefined,
          groqApiKey: groqApiKey.trim() || undefined,
          groqModel,
        }),
      });
      if (!res.body) throw new Error("No SSE stream returned from backend");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() || "";

        for (const chunk of chunks) {
          const evLine = chunk.split("\n").find((l) => l.startsWith("event:"));
          const dataLine = chunk.split("\n").find((l) => l.startsWith("data:"));
          if (!evLine || !dataLine) continue;

          const eventName = evLine.replace("event:", "").trim() as StreamLog["kind"];
          const payload = JSON.parse(dataLine.replace("data:", "").trim()) as Record<string, unknown>;

          if (eventName === "llm") {
            setLogs((prev) => [
              ...prev,
              {
                id: `${Date.now()}-${Math.random()}`,
                kind: "llm",
                title: `${String(payload.provider)} (${String(payload.model)})`,
                detail: String(payload.reasoning || ""),
              },
            ]);
          } else if (eventName === "step") {
            setLogs((prev) => [
              ...prev,
              {
                id: `${Date.now()}-${Math.random()}`,
                kind: "step",
                title: String(payload.title || "Executing…"),
                detail: String(payload.detail || ""),
              },
            ]);
          } else if (eventName === "tx_confirmed") {
            if (payload.receipt) setLatestReceipt(payload.receipt as Record<string, unknown>);
            setLogs((prev) => [
              ...prev,
              {
                id: `${Date.now()}-${Math.random()}`,
                kind: "tx_confirmed",
                title: String(payload.title || "Starknet TX Confirmed"),
                detail: String(payload.detail || ""),
                txHash: payload.txHash ? String(payload.txHash) : undefined,
                receipt: payload.receipt as Record<string, unknown> | undefined,
              },
            ]);
          } else if (eventName === "cairo_revert") {
            setLogs((prev) => [
              ...prev,
              {
                id: `${Date.now()}-${Math.random()}`,
                kind: "cairo_revert",
                code: String(payload.code || "REVERT"),
                title: String(payload.title || "Cairo Execution Reverted"),
                detail: String(payload.detail || ""),
              },
            ]);
          } else if (eventName === "error") {
            setLogs((prev) => [
              ...prev,
              {
                id: `${Date.now()}-${Math.random()}`,
                kind: "error",
                title: "Execution Error",
                detail: String(payload.message || "Unknown error"),
              },
            ]);
          }
        }
      }
      await fetchStatus();
    } catch (err) {
      setLogs((prev) => [
        ...prev,
        {
          id: `${Date.now()}-err`,
          kind: "error",
          title: "Backend Connection Error",
          detail: err instanceof Error ? err.message : String(err),
        },
      ]);
    } finally {
      setRunning(false);
    }
  };

  const handleVaultAction = async (action: "pause" | "unpause" | "faucet") => {
    setVaultBusy(true);
    try {
      await fetch("/api/starknet/vault", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      await fetchStatus();
    } finally {
      setVaultBusy(false);
    }
  };

  return (
    <div className="w-full space-y-6">
      {/* FULL-WIDTH KINETIC HERO STAGE WITH LIVE REACT BITS AURORA SHADER */}
      <section className="relative w-full overflow-hidden rounded-xl border border-[rgba(244,244,240,0.09)] bg-[#08090a] cipher-grid-bg">
        <div className="pointer-events-none absolute inset-0 z-0 opacity-45" aria-hidden="true">
          <Aurora
            colorStops={[activeMode.accent, "#38bdf8", "#10b981"]}
            amplitude={1.15}
            blend={0.55}
            speed={0.85}
            mouseInteraction
          />
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 bg-gradient-to-b from-transparent via-[#08090a]/55 to-[#08090a]/95"
        />

        <div className="relative z-10 grid grid-cols-1 xl:grid-cols-12 items-center gap-8 p-6 sm:p-10">
          {/* Left 7 Columns: Kinetic Typography + Live On-Chain Stats */}
          <div className="xl:col-span-7 space-y-5">
            <div className="inline-flex items-center gap-2.5 rounded-md border border-white/10 bg-[#08090a]/90 px-3 py-1.5 backdrop-blur-md">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10b981] opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#10b981]" />
              </span>
              <ShinyText
                text="SPENDING FIREWALL & PROOF-OF-WORK ESCROW FOR STARKNET-AGENTIC"
                speed={3.2}
                color="#9ca3af"
                shineColor="#f7931a"
                className="mono-hash text-[11px] font-medium tracking-wider"
              />
            </div>

            <div className="space-y-2">
              <h1 className="text-3xl sm:text-5xl xl:text-[52px] font-bold tracking-[-0.035em] leading-[1.08] text-[#f4f4f0]">
                <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-2">
                  <RollingPhrase
                    phrases={[
                      "Spend Firewall",
                      "Proof-of-Work",
                      "ERC-8004 Gated",
                      "Optional STRK20",
                    ]}
                    intervalMs={2600}
                  />
                  <span>for Starknet</span>
                </span>
                <span className="block mt-1.5">AI Agents. Give a budget, not keys.</span>
              </h1>

              <BlurText
                text="Enforce per-tx caps, rolling budgets, vendor allowlists, and ERC-8004 validation gates directly in Cairo—with optional STRK20 privacy and a drop-in MCP server extending starknet-agentic."
                trigger="load"
                delay={14}
                blur={4}
                stepDuration={0.22}
                animateBy="words"
                direction="bottom"
                className="max-w-2xl text-sm sm:text-base text-neutral-300 leading-relaxed pt-1"
              />
            </div>

            {/* Mode Switcher Driving 3D Vault */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded-lg border border-white/10 bg-[#08090a] p-1">
                {MODES.map((m) => {
                  const selected = vaultMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setVaultMode(m.id)}
                      className={`relative rounded-md px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                        selected ? "text-[#08090a]" : "text-neutral-400 hover:text-white"
                      }`}
                    >
                      {selected && (
                        <motion.span
                          layoutId="hero-mode-pill"
                          transition={{ type: "spring", stiffness: 450, damping: 35 }}
                          style={{ backgroundColor: m.accent }}
                          className="absolute inset-0 rounded-md"
                        />
                      )}
                      <span className="relative z-10 mono-hash">{m.label}</span>
                    </button>
                  );
                })}
              </div>
              <span className="mono-hash text-xs text-neutral-400">{activeMode.caption}</span>
            </div>

            {/* Live On-Chain Metrics Bar (Real RPC Calls!) */}
            <StaggerGrid className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1" stagger={0.07}>
              <StaggerItem>
                <div className="rounded-lg border border-white/10 bg-[#08090a]/90 p-3 transition-all duration-300 hover:-translate-y-0.5 hover:border-[#f7931a]/40">
                  <div className="mono-hash text-[10px] text-neutral-500">VAULT TREASURY</div>
                  <div className="mono-hash text-base font-bold text-[#f4f4f0] mt-0.5 tabular-nums">
                    ${status?.vault?.usdcBalance ?? "—"} <span className="text-[11px] text-[#38bdf8]">USDC</span>
                  </div>
                  <div className="mono-hash text-[11px] text-[#f7931a] tabular-nums">
                    {status?.vault?.strkBtcBalance ?? "—"} strkBTC
                  </div>
                </div>
              </StaggerItem>

              <StaggerItem>
                <div className="rounded-lg border border-white/10 bg-[#08090a]/90 p-3 transition-all duration-300 hover:-translate-y-0.5 hover:border-[#10b981]/40">
                  <div className="mono-hash text-[10px] text-neutral-500">15-MIN EPOCH BUDGET</div>
                  <div className="mono-hash text-base font-bold text-[#10b981] mt-0.5 tabular-nums">
                    ${status?.agentSession?.remainingEpochUsdc ?? "—"}
                  </div>
                  <div className="mono-hash text-[11px] text-neutral-400">
                    Max ${status?.agentSession?.maxPerTxUsdc ?? "50"}/tx • Nonce #{status?.agentSession?.nonce ?? "0"}
                  </div>
                </div>
              </StaggerItem>

              <StaggerItem>
                <div className="rounded-lg border border-white/10 bg-[#08090a]/90 p-3 transition-all duration-300 hover:-translate-y-0.5 hover:border-white/25">
                  <div className="mono-hash text-[10px] text-neutral-500">ON-CHAIN COUNTS</div>
                  <div className="mono-hash text-base font-bold text-[#f4f4f0] mt-0.5 tabular-nums">
                    {status?.vault?.totalExecuted ?? 0} <span className="text-xs text-neutral-400">txs</span>
                  </div>
                  <div className="mono-hash text-[11px] text-neutral-400">
                    {status?.counts?.escrows ?? 0} Escrows • {status?.counts?.receipts ?? 0} Receipts
                  </div>
                </div>
              </StaggerItem>

              <StaggerItem>
                <div className="rounded-lg border border-white/10 bg-[#08090a]/90 p-3 transition-all duration-300 hover:-translate-y-0.5 hover:border-[#38bdf8]/40">
                  <div className="mono-hash text-[10px] text-neutral-500">PAID AGENTS (LIVE BAL)</div>
                  <div className="mono-hash text-sm font-bold text-[#38bdf8] mt-0.5 tabular-nums">
                    x402: ${status?.balances?.vendorUsdc ?? "0.00"}
                  </div>
                  <div className="mono-hash text-[11px] text-[#10b981] tabular-nums">
                    Worker #2: ${status?.balances?.workerUsdc ?? "0.00"}
                  </div>
                </div>
              </StaggerItem>
            </StaggerGrid>

            {/* Primary Action Row */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Magnet padding={24} magnetStrength={2} tilt={4} scale={1.02}>
                <button
                  type="button"
                  onClick={() => void runScenario("full_5_step")}
                  disabled={running || !status?.online}
                  className="inline-flex items-center gap-2 rounded-md bg-[#f7931a] px-5 py-3 text-sm font-semibold text-[#08090a] hover:bg-[#fb9d2c] active:scale-[0.98] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  {running ? "Executing Live Cairo Txs…" : "Run Full 5-Step Live Agent Demo"}
                </button>
              </Magnet>

              <Link
                href="/send"
                className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#08090a]/90 px-4 py-3 text-sm font-medium text-[#f4f4f0] hover:border-white/30"
              >
                Create Shielded Link <ArrowUpRight className="h-4 w-4" />
              </Link>

              <button
                type="button"
                onClick={() => setShowKeyPanel((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#08090a]/70 px-4 py-3 text-xs font-medium text-neutral-300 hover:border-[#f7931a]/50 hover:text-white cursor-pointer"
              >
                <KeyRound className="h-3.5 w-3.5 text-[#f7931a]" aria-hidden="true" />
                Groq Qwen LLM Settings
              </button>
            </div>
          </div>

          {/* Right 5 Columns: Interactive 3D Parallax Obsidian Firewall Stage */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.72, delay: 0.14, ease: SMOOTH_EASE }}
            className="xl:col-span-5"
          >
            <HeroFirewallStage
              mode={vaultMode}
              vaultAddress={shortenHex(status?.contracts?.veilPolicyVault || "0x290bda35...08327", 8, 6)}
              remainingEpochUsdc={status?.agentSession?.remainingEpochUsdc ?? "100.00"}
              paused={status?.vault?.paused}
              running={running}
            />
          </motion.div>
        </div>
      </section>

      {/* Optional Groq (Qwen) / Custom Prompt Drawer */}
      <AnimatePresence>
        {showKeyPanel && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="surface-panel rounded-xl p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="mono-hash text-[11px] text-neutral-400 block">
                  Groq API Key (Optional — stays in request memory, never stored)
                </label>
                <input
                  type="password"
                  spellCheck={false}
                  value={groqApiKey}
                  onChange={(e) => setGroqApiKey(e.target.value)}
                  placeholder="gsk_... (or set GROQ_API_KEY in .env.local)"
                  className="mono-hash w-full rounded-md border border-white/10 bg-[#15171a] px-3 py-2 text-xs text-[#f4f4f0] focus:border-[#f7931a] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="mono-hash text-[11px] text-neutral-400 block">
                  Groq Model (Qwen / Llama)
                </label>
                <select
                  value={groqModel}
                  onChange={(e) => setGroqModel(e.target.value)}
                  className="mono-hash w-full rounded-md border border-white/10 bg-[#15171a] px-3 py-2 text-xs text-[#f4f4f0] focus:border-[#f7931a] focus:outline-none"
                >
                  {GROQ_MODELS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="mono-hash text-[11px] text-neutral-400 block">
                  Custom Agent Instruction (Optional)
                </label>
                <input
                  type="text"
                  value={customPrompt}
                  onChange={(e) => setCustomPrompt(e.target.value)}
                  placeholder="e.g. Audit BTCfi yields, pay x402 feed, hire Cairo auditor"
                  className="w-full rounded-md border border-white/10 bg-[#15171a] px-3 py-2 text-xs text-[#f4f4f0] focus:border-[#f7931a] focus:outline-none"
                />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* FULL-WIDTH 12-COLUMN LIVE AGENT EXECUTION COMMAND CENTER */}
      <ScrollReveal y={28}>
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left 4 Cols: Individual Real On-Chain Triggers & Owner Governance */}
        <div className="xl:col-span-4 space-y-4">
          <SpotlightCard
            theme="dark"
            spotlightColor="#f7931a"
            intensity={0.12}
            borderGlow={0.6}
            className="rounded-xl p-5 space-y-3 border border-white/10"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#f4f4f0]">Live On-Chain Agent Actions</h2>
              <span className="mono-hash text-[10px] text-[#10b981]">REAL STARKNET RPC</span>
            </div>

            <button
              type="button"
              disabled={running || !status?.online}
              onClick={() => void runScenario("prompt_injection_attack")}
              className="w-full rounded-lg border border-rose-500/40 bg-rose-500/10 p-3.5 text-left hover:bg-rose-500/15 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-rose-200">
                <span className="flex items-center gap-1.5">
                  <ShieldAlert className="h-4 w-4 text-rose-400" /> Test Prompt-Injection Drain
                </span>
                <span className="mono-hash text-[10px]">CAIRO REVERT</span>
              </div>
              <p className="mt-1 text-[11px] text-neutral-400">
                Signs a real compromised $10 drain to 0xAttacker and proves VeilPolicyVault reverts
                on-chain.
              </p>
            </button>

            <button
              type="button"
              disabled={running || !status?.online}
              onClick={() => void runScenario("x402_alpha_call")}
              className="w-full rounded-lg border border-[#38bdf8]/40 bg-[#38bdf8]/10 p-3.5 text-left hover:bg-[#38bdf8]/15 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-sky-100">
                <span className="flex items-center gap-1.5">
                  <Zap className="h-4 w-4 text-[#38bdf8]" /> Pay HTTP 402 Alpha API
                </span>
                <span className="mono-hash text-[10px]">$5.00 USDC</span>
              </div>
              <p className="mt-1 text-[11px] text-neutral-400">
                Hits /api/x402/alpha → settles on VeilPolicyVault → anchors Poseidon ReceiptRegistry.
              </p>
            </button>

            <button
              type="button"
              disabled={running || !status?.online}
              onClick={() => void runScenario("erc8004_validated_job")}
              className="w-full rounded-lg border border-[#10b981]/40 bg-[#10b981]/10 p-3.5 text-left hover:bg-[#10b981]/15 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-emerald-100">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-[#10b981]" /> Run ERC-8004 Validated Job
                </span>
                <span className="mono-hash text-[10px]">$20.00 USDC</span>
              </div>
              <p className="mt-1 text-[11px] text-neutral-400">
                Locks escrow → whitelisted validator posts 94/100 → releases gaslessly to Worker #2.
              </p>
            </button>

            <div className="border-t border-white/10 pt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={vaultBusy || !status?.online}
                onClick={() =>
                  void handleVaultAction(status?.vault?.paused ? "unpause" : "pause")
                }
                className={`flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-xs font-semibold cursor-pointer ${
                  status?.vault?.paused
                    ? "border-[#10b981]/50 bg-[#10b981]/15 text-[#10b981]"
                    : "border-rose-500/40 bg-rose-500/10 text-rose-300"
                }`}
              >
                <PauseOctagon className="h-3.5 w-3.5" />
                {status?.vault?.paused ? "Resume Vault" : "Kill Switch"}
              </button>

              <button
                type="button"
                disabled={vaultBusy || !status?.online}
                onClick={() => void handleVaultAction("faucet")}
                className="flex items-center justify-center gap-1.5 rounded-md border border-white/15 bg-[#15171a] px-3 py-2 text-xs font-semibold text-[#f4f4f0] hover:border-[#f7931a] cursor-pointer"
              >
                <Coins className="h-3.5 w-3.5 text-[#f7931a]" />
                Mint +$5k / +1 BTC
              </button>
            </div>
          </SpotlightCard>

          {/* Interactive 3D Flip Audit Receipt Card */}
          <div className="h-[250px]">
            <TiltedCard
              containerWidth="100%"
              containerHeight="100%"
              rotateAmplitude={8}
              scaleOnHover={1.01}
              glare={0.25}
              glareColor="#10b981"
              radius={12}
              flipOnClick
              className="border border-white/10 bg-[#0f1012]"
              backContent={
                <div className="h-full w-full rounded-xl border border-[#10b981]/40 bg-[#0b0d0e] p-5 flex flex-col justify-between">
                  <div className="space-y-1.5">
                    <span className="mono-hash text-[10px] text-[#10b981]">
                      LIVE RECEIPTREGISTRY COMMITMENT
                    </span>
                    <p className="mono-hash text-xs text-neutral-300 break-all">
                      {String(
                        latestReceipt?.commitment ||
                          "Run any live action to anchor a real Poseidon receipt on-chain"
                      )}
                    </p>
                  </div>
                  <Link
                    href="/verify"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#10b981] px-4 py-2 text-xs font-semibold text-[#08090a]"
                  >
                    Verify Against Live RPC <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              }
            >
              <div className="h-full w-full rounded-xl bg-[#0f1012] p-5 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="mono-hash text-[11px] text-neutral-400">
                    {String(latestReceipt?.invoiceId || "SELECTIVE-DISCLOSURE RECEIPT")}
                  </span>
                  <span className="mono-hash text-[10px] text-[#10b981] flex items-center gap-1">
                    <RotateCw className="h-3 w-3" /> Flip 3D
                  </span>
                </div>
                <div>
                  <div className="text-2xl font-bold text-[#f4f4f0] tabular-nums">
                    {String(latestReceipt?.amountFormatted || "0.05 strkBTC / $5.00 USDC")}
                  </div>
                  <p className="mono-hash text-[11px] text-neutral-500 mt-1">
                    {String(
                      latestReceipt?.memo ||
                        "Click any action to mint a live on-chain anchored Poseidon proof."
                    )}
                  </p>
                </div>
                <div className="mono-hash text-[10px] text-neutral-400 border-t border-white/10 pt-2.5 flex justify-between">
                  <span>Zero wallet history exposed</span>
                  <span className="text-[#f7931a]">ReceiptRegistry.cairo</span>
                </div>
              </div>
            </TiltedCard>
          </div>
        </div>

        {/* Right 8 Cols: Live Streaming SSE Execution Terminal + Indexed On-Chain Activity */}
        <div className="xl:col-span-8 space-y-4">
          <div className="surface-panel rounded-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/10 bg-[#15171a] px-4 py-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#f4f4f0]">
                <Terminal className="h-4 w-4 text-[#f7931a]" aria-hidden="true" />
                Live Starknet Agent Execution Stream (SSE → Real Cairo Transactions)
              </div>
              <button
                type="button"
                onClick={() => void fetchStatus()}
                className="mono-hash flex items-center gap-1 text-[11px] text-neutral-400 hover:text-white cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" /> Refresh RPC
              </button>
            </div>

            <div className="p-4 min-h-[320px] max-h-[460px] overflow-y-auto space-y-2.5 bg-[#08090a]">
              {logs.length === 0 ? (
                <div className="h-[260px] flex flex-col items-center justify-center text-center space-y-2 text-neutral-500">
                  <Terminal className="h-8 w-8 text-neutral-700" />
                  <p className="text-sm text-neutral-300 font-medium">
                    Ready to Execute Real Transactions on Deployed Cairo Contracts
                  </p>
                  <p className="mono-hash text-xs max-w-md">
                    Click &ldquo;Run Full 5-Step Live Agent Demo&rdquo; above to watch a blocked
                    prompt-injection drain, an HTTP 402 API payment, and an ERC-8004 validated release.
                  </p>
                </div>
              ) : (
                logs.map((entry) => (
                  <motion.div
                    key={entry.id}
                    initial={{ opacity: 0, y: 14, scale: 0.985 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.42, ease: SMOOTH_EASE }}
                    className={`rounded-lg border p-3 text-xs ${
                      entry.kind === "cairo_revert"
                        ? "border-rose-500/45 bg-rose-500/10"
                        : entry.kind === "tx_confirmed"
                        ? "border-[#10b981]/45 bg-[#10b981]/10"
                        : entry.kind === "llm"
                        ? "border-[#f7931a]/40 bg-[#f7931a]/10"
                        : "border-white/10 bg-[#0f1012]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#f4f4f0]">{entry.title}</span>
                      {entry.txHash && (
                        <DecryptedText
                          text={`TX ${shortenHex(entry.txHash, 10, 6)}`}
                          speed={20}
                          animateOn="view"
                          className="mono-hash text-[11px] text-[#10b981]"
                          encryptedClassName="mono-hash text-[11px] text-[#f7931a]"
                        />
                      )}
                      {entry.code && (
                        <span className="mono-hash rounded bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                          {entry.code}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-neutral-300 leading-relaxed">{entry.detail}</p>
                  </motion.div>
                ))
              )}
            </div>
          </div>

          {/* Live Deployed Contracts & Recent On-Chain Ledger */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="surface-panel rounded-xl p-4 space-y-2.5">
              <div className="mono-hash text-[11px] uppercase tracking-wider text-neutral-400">
                Live Deployed Cairo Contracts ({status?.network ?? "DEVNET"})
              </div>
              <div className="space-y-1.5 text-xs mono-hash">
                {[
                  ["VeilPolicyVault", status?.contracts?.veilPolicyVault],
                  ["VeilEscrow", status?.contracts?.veilEscrow],
                  ["VeilVesting", status?.contracts?.veilVesting],
                  ["ReceiptRegistry", status?.contracts?.receiptRegistry],
                  ["ERC-8004 Validation", status?.contracts?.validationRegistry],
                  ["STRK20 Pool", status?.contracts?.privacyPool],
                ].map(([label, addr]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between rounded bg-[#15171a] px-2.5 py-1.5 border border-white/5"
                  >
                    <span className="text-neutral-400">{label}</span>
                    <span className="text-[#38bdf8]">{shortenHex(addr || "0x0", 10, 6)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="surface-panel rounded-xl p-4 space-y-2.5">
              <div className="mono-hash text-[11px] uppercase tracking-wider text-neutral-400">
                Indexed On-Chain Activity ({status?.recentEvents?.length ?? 0})
              </div>
              <div className="space-y-1.5 max-h-[210px] overflow-y-auto">
                {(status?.recentEvents ?? []).length === 0 ? (
                  <p className="text-xs text-neutral-500 py-6 text-center">
                    No executed transactions yet — click any action to write to Starknet.
                  </p>
                ) : (
                  (status?.recentEvents ?? []).map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded bg-[#15171a] px-2.5 py-2 border border-white/5 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`mono-hash font-semibold ${
                            ev.status === "REVERTED_BY_CAIRO"
                              ? "text-rose-400"
                              : "text-[#10b981]"
                          }`}
                        >
                          {ev.type}
                        </span>
                        {ev.txHash && (
                          <span className="mono-hash text-neutral-400">
                            {shortenHex(ev.txHash, 8, 4)}
                          </span>
                        )}
                      </div>
                      <p className="text-neutral-300 mt-0.5">{ev.summary}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
      </ScrollReveal>

      {/* LIVE STARKNET SEPOLIA VERIFIED DEPLOYMENTS BAR */}
      <ScrollReveal delay={0.08} y={24}>
        <section className="surface-panel rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10b981] opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#10b981]" />
              </span>
              <h2 className="text-sm font-bold text-[#f4f4f0]">
                Live Deployed Contracts on Starknet Sepolia Testnet
              </h2>
            </div>
            <span className="mono-hash text-[11px] text-neutral-400">
              Cairo 2.22.0 • Sierra 1.10.0 • Wired to Canonical Sepolia ERC-8004 &amp; STRK20 Pool
            </span>
          </div>

          <StaggerGrid className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3" stagger={0.07}>
            {LIVE_SEPOLIA_CONTRACTS.map((c) => (
              <StaggerItem key={c.address}>
                <a
                  href={`https://sepolia.voyager.online/contract/${c.address}`}
                  target="_blank"
                  rel="noreferrer"
                  className="block rounded-lg border border-white/10 bg-[#08090a]/90 p-3.5 transition-all duration-300 hover:-translate-y-1 hover:border-[#f7931a]/50 group"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="mono-hash text-[10px] font-semibold text-[#10b981]">
                      {c.tag}
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-neutral-500 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#f7931a]" />
                  </div>
                  <div className="mt-1.5 text-xs font-semibold text-[#f4f4f0]">{c.name}</div>
                  <div className="mt-1 mono-hash text-[11px] text-[#38bdf8]">
                    {shortenHex(c.address, 10, 6)}
                  </div>
                </a>
              </StaggerItem>
            ))}
          </StaggerGrid>
        </section>
      </ScrollReveal>
    </div>
  );
}
