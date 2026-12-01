"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Layers, CheckCircle2, Unlock, PlusCircle } from "lucide-react";
import { SUPPORTED_TOKENS, type TokenConfig } from "@veillink/widget";
import SpotlightCard from "@/components/reactbits/SpotlightCard";
import Magnet from "@/components/reactbits/Magnet";
import { formatTokenAmount, parseTokenAmount, shortenHex } from "@/lib/starknet";

interface ServerStreamRow {
  streamId: string;
  title: string;
  symbol: TokenConfig["symbol"];
  decimals: number;
  totalAmount: string;
  claimedAmount: string;
  isMilestoneMode: boolean;
  milestoneCount: number;
  approvedMilestones: number;
  cancelled: boolean;
  txHash: string;
}

export default function EscrowVestingPage() {
  const [title, setTitle] = useState("Cairo Agent Security Audit — 3 Milestones");
  const [symbol, setSymbol] = useState<TokenConfig["symbol"]>("USDC");
  const [amountInput, setAmountInput] = useState("300");
  const [milestoneCount, setMilestoneCount] = useState(3);
  const [streams, setStreams] = useState<ServerStreamRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const loadStreams = async () => {
    const res = await fetch("/api/streams", { cache: "no-store" });
    const data = await res.json();
    setStreams(data.streams || []);
  };

  useEffect(() => {
    void loadStreams();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      const decimals = SUPPORTED_TOKENS[symbol].decimals;
      const amountRaw = parseTokenAmount(amountInput, decimals);
      const res = await fetch("/api/streams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          title,
          symbol,
          amountRaw: amountRaw.toString(),
          isMilestoneMode: true,
          milestoneCount,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Stream creation failed");
      await loadStreams();
      setBanner(`Stream created on Starknet (tx ${shortenHex(data.txHash, 10, 6)}).`);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleStreamAction = async (streamId: string, action: "approve" | "claim") => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/streams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, streamId }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Stream action failed");
      await loadStreams();
      setBanner(
        action === "approve"
          ? `Approved Milestone #${data.approvedMilestones} on-chain (tx ${shortenHex(data.txHash, 10, 6)}).`
          : `Claimed vested tranche on-chain (tx ${shortenHex(data.txHash, 10, 6)}).`
      );
    } catch (err) {
      setBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <div className="xl:col-span-5 space-y-5">
        <div className="space-y-1.5">
          <span className="mono-hash text-xs text-[#38bdf8]">
            03 / LIVE VEILVESTING.CAIRO RETAINER MODE
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#f4f4f0]">
            Confidential Milestone Streams
          </h1>
          <p className="text-sm text-neutral-400">
            Fund real multi-milestone DAO &amp; agent retainer contracts on Starknet—approving and
            claiming tranches via ephemeral Stark ECDSA signatures.
          </p>
        </div>

        <form onSubmit={handleCreate} className="surface-panel rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#f4f4f0]">
            <PlusCircle className="h-4 w-4 text-[#f7931a]" /> Deploy New Retainer Stream On-Chain
          </div>
          <div className="space-y-1">
            <label className="text-xs text-neutral-400">Retainer Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#15171a] px-3.5 py-2.5 text-sm text-[#f4f4f0]"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-neutral-400">Asset</label>
              <select
                value={symbol}
                onChange={(e) => setSymbol(e.target.value as TokenConfig["symbol"])}
                className="mono-hash w-full rounded-lg border border-white/10 bg-[#15171a] px-3 py-2.5 text-sm text-[#f4f4f0]"
              >
                <option value="USDC">USDC</option>
                <option value="strkBTC">strkBTC</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-neutral-400">Total Amount</label>
              <input
                type="text"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="mono-hash w-full rounded-lg border border-white/10 bg-[#15171a] px-3 py-2.5 text-sm text-[#f4f4f0]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-neutral-400">Milestones</label>
              <input
                type="number"
                min={1}
                max={20}
                value={milestoneCount}
                onChange={(e) => setMilestoneCount(Number(e.target.value))}
                className="mono-hash w-full rounded-lg border border-white/10 bg-[#15171a] px-3 py-2.5 text-sm text-[#f4f4f0]"
              />
            </div>
          </div>

          <Magnet padding={16} magnetStrength={1.5} scale={1.01} wrapperClassName="w-full" innerClassName="w-full">
            <button
              type="submit"
              disabled={busy}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#f7931a] py-3 text-sm font-semibold text-[#08090a] cursor-pointer disabled:opacity-50"
            >
              <Layers className="h-4 w-4" />
              {busy ? "Confirming on Starknet…" : "Fund Confidential Stream On-Chain"}
            </button>
          </Magnet>
        </form>

        {banner && (
          <div className="rounded-lg border border-[#10b981]/40 bg-[#10b981]/10 p-3 text-xs text-emerald-100">
            {banner}
          </div>
        )}
      </div>

      <div className="xl:col-span-7 space-y-4">
        <div className="mono-hash text-xs uppercase tracking-wider text-neutral-400">
          Live On-Chain VeilVesting Streams ({streams.length})
        </div>
        {streams.length === 0 ? (
          <div className="surface-panel rounded-xl p-10 text-center text-sm text-neutral-400">
            No streams on-chain yet. Fund a 3-milestone retainer on the left to execute live Cairo
            milestone approvals and claims.
          </div>
        ) : (
          <AnimatePresence>
            {streams.map((s) => (
              <motion.div key={s.streamId} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                <SpotlightCard
                  theme="dark"
                  spotlightColor="#38bdf8"
                  intensity={0.1}
                  borderGlow={0.55}
                  className="rounded-xl p-5 space-y-4 border border-white/10"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-[#f4f4f0]">{s.title}</h3>
                      <p className="mono-hash text-xs text-neutral-400">
                        Stream {shortenHex(s.streamId)} • TX {shortenHex(s.txHash, 8, 5)}
                      </p>
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-bold text-[#f4f4f0] tabular-nums">
                        {formatTokenAmount(s.totalAmount, s.decimals, s.symbol)}
                      </div>
                      <div className="mono-hash text-xs text-[#10b981]">
                        Claimed: {formatTokenAmount(s.claimedAmount, s.decimals, s.symbol)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                    {Array.from({ length: s.milestoneCount }, (_, i) => {
                      const done = i < s.approvedMilestones;
                      return (
                        <div
                          key={i}
                          className={`rounded border px-2 py-1.5 text-center mono-hash text-[10px] ${
                            done
                              ? "border-[#10b981]/50 bg-[#10b981]/15 text-[#10b981]"
                              : "border-white/10 bg-[#08090a] text-neutral-500"
                          }`}
                        >
                          M{i + 1} {done ? "APPROVED" : "LOCKED"}
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {s.approvedMilestones < s.milestoneCount && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleStreamAction(s.streamId, "approve")}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#f7931a] px-3.5 py-2 text-xs font-semibold text-[#08090a] cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Approve Milestone {s.approvedMilestones + 1}/{s.milestoneCount} On-Chain
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleStreamAction(s.streamId, "claim")}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#10b981] px-3.5 py-2 text-xs font-semibold text-[#08090a] cursor-pointer disabled:opacity-50"
                    >
                      <Unlock className="h-3.5 w-3.5" /> Claim Unlocked Tranche On-Chain
                    </button>
                  </div>
                </SpotlightCard>
              </motion.div>
            ))}
          </AnimatePresence>
        )}
      </div>
    </div>
  );
}
