"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Download, ShieldAlert, CheckCircle2, AlertTriangle, Link2 } from "lucide-react";
import { decodeClaimLink, type ClaimLinkPayload } from "@veillink/widget";
import DecryptedText from "@/components/reactbits/DecryptedText";
import SpotlightCard from "@/components/reactbits/SpotlightCard";
import Magnet from "@/components/reactbits/Magnet";
import { formatTokenAmount, shortenHex } from "@/lib/starknet";

interface ServerLinkRow {
  escrowId: string;
  linkUrl: string;
  symbol: string;
  decimals: number;
  amountRaw: string;
  txHash: string;
  status: string;
  fundedViaStrk20: boolean;
}

export default function ClaimPage() {
  const [rawInput, setRawInput] = useState("");
  const [payload, setPayload] = useState<ClaimLinkPayload | null>(null);
  const [recipientInput, setRecipientInput] = useState("");
  const [simulateFrontRun, setSimulateFrontRun] = useState(false);

  const [serverLinks, setServerLinks] = useState<ServerLinkRow[]>([]);
  const [claiming, setClaiming] = useState(false);
  const [result, setResult] = useState<{
    ok: boolean;
    title: string;
    detail: string;
    sigR?: string;
    sigS?: string;
    msgHash?: string;
    txHash?: string;
  } | null>(null);

  const loadLinksAndActor = async () => {
    try {
      const [lRes, sRes] = await Promise.all([
        fetch("/api/escrows", { cache: "no-store" }),
        fetch("/api/starknet/status", { cache: "no-store" }),
      ]);
      const lData = await lRes.json();
      const sData = await sRes.json();
      setServerLinks(lData.links || []);
      if (sData.actors?.worker) {
        setRecipientInput((prev) => prev || sData.actors.worker);
      }
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    void loadLinksAndActor();
    if (typeof window !== "undefined" && window.location.hash) {
      const parsed = decodeClaimLink(window.location.hash);
      if (parsed) {
        setPayload(parsed);
        setRawInput(window.location.href);
      }
    }
  }, []);

  const handleParseInput = (val: string) => {
    setRawInput(val);
    setResult(null);
    setPayload(decodeClaimLink(val));
  };

  const handleClaim = async () => {
    if (!payload) return;
    setClaiming(true);
    setResult(null);
    try {
      const res = await fetch("/api/escrows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "claim",
          escrowId: payload.escrowId,
          claimSecret: payload.claimSecret,
          recipient: recipientInput,
          simulateFrontRun,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setResult({
          ok: false,
          title: simulateFrontRun
            ? "REAL Cairo Revert: INVALID_SIGNATURE (Front-Run Blocked!)"
            : "Cairo Execution Reverted",
          detail: data.error || "On-chain claim reverted.",
          sigR: data.sigR,
          sigS: data.sigS,
          msgHash: data.msgHash,
        });
        return;
      }

      await loadLinksAndActor();
      setResult({
        ok: true,
        title: "Confirmed On-Chain: Gasless Relayed Claim Settled!",
        detail: `${formatTokenAmount(
          payload.amount,
          payload.decimals,
          payload.symbol
        )} transferred on Starknet to ${shortenHex(recipientInput)} via third-party relayer.`,
        sigR: data.sigR,
        sigS: data.sigS,
        msgHash: data.msgHash,
        txHash: data.txHash,
      });
    } catch (err) {
      setResult({
        ok: false,
        title: "Claim Error",
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div className="w-full grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <div className="xl:col-span-7 space-y-5">
        <div className="space-y-1.5">
          <span className="mono-hash text-xs text-[#10b981]">
            02 / LIVE GASLESS RELAY CLAIM PORTAL
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#f4f4f0]">
            Claim Shielded Escrow On-Chain
          </h1>
          <p className="text-sm text-neutral-400">
            Executes a real third-party relayed{" "}
            <code className="mono-hash text-neutral-200">VeilEscrow.claim_escrow_public</code>{" "}
            transaction on Starknet. Toggle the front-run test to trigger a real Cairo{" "}
            <code className="mono-hash text-rose-300">INVALID_SIGNATURE</code> revert from the node.
          </p>
        </div>

        <div className="surface-panel rounded-xl p-5 space-y-3">
          <label
            htmlFor="claim-link-input"
            className="mono-hash text-[11px] uppercase tracking-wider text-neutral-400 flex items-center gap-1.5"
          >
            <Link2 className="h-3.5 w-3.5" /> Paste Claim Link or Select Active On-Chain Link
          </label>
          <input
            id="claim-link-input"
            type="text"
            spellCheck={false}
            value={rawInput}
            onChange={(e) => handleParseInput(e.target.value)}
            placeholder="http://localhost:3000/claim#vl=eyJ2Ijox..."
            className="mono-hash w-full rounded-lg border border-white/10 bg-[#15171a] px-4 py-2.5 text-xs text-[#f4f4f0] focus:border-[#f7931a] focus:outline-none"
          />

          {serverLinks.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {serverLinks.slice(0, 5).map((item) => (
                <button
                  key={item.escrowId}
                  type="button"
                  onClick={() => handleParseInput(item.linkUrl)}
                  className="w-full flex items-center justify-between rounded-lg border border-white/10 bg-[#15171a] px-3 py-2 text-xs hover:border-[#f7931a]/60 cursor-pointer"
                >
                  <span className="font-semibold text-[#f4f4f0] tabular-nums">
                    {formatTokenAmount(item.amountRaw, item.decimals, item.symbol)}
                  </span>
                  <span className="mono-hash text-neutral-400">{shortenHex(item.escrowId)}</span>
                  <span
                    className={`mono-hash rounded px-2 py-0.5 text-[10px] font-semibold ${
                      item.status === "ACTIVE"
                        ? "bg-[#10b981]/15 text-[#10b981]"
                        : "bg-neutral-800 text-neutral-400"
                    }`}
                  >
                    {item.status}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {payload && (
          <SpotlightCard
            theme="dark"
            spotlightColor="#f7931a"
            intensity={0.12}
            borderGlow={0.6}
            className="rounded-xl p-6 space-y-5 border border-white/10"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <div className="text-xs text-neutral-400">Locked On-Chain</div>
                <div className="text-3xl font-bold text-[#f4f4f0] tabular-nums">
                  {formatTokenAmount(payload.amount, payload.decimals, payload.symbol)}
                </div>
              </div>
              <span className="mono-hash rounded border border-[#10b981]/35 bg-[#10b981]/10 px-2.5 py-1 text-xs font-semibold text-[#10b981]">
                {payload.fundedViaStrk20 ? "STRK20 POOL" : "PUBLIC ESCROW"}
              </span>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="claim-recipient" className="mono-hash text-[11px] text-neutral-400">
                Recipient Starknet Address (Defaults to Live Worker Account)
              </label>
              <input
                id="claim-recipient"
                type="text"
                spellCheck={false}
                value={recipientInput}
                onChange={(e) => setRecipientInput(e.target.value)}
                className="mono-hash w-full rounded-lg border border-white/10 bg-[#08090a] px-4 py-2.5 text-xs text-[#f4f4f0]"
              />
            </div>

            <label className="flex items-center gap-2.5 rounded-lg border border-[#f7931a]/35 bg-[#f7931a]/10 p-3 text-xs text-amber-100 cursor-pointer">
              <input
                type="checkbox"
                checked={simulateFrontRun}
                onChange={(e) => setSimulateFrontRun(e.target.checked)}
                className="h-4 w-4 accent-[#f7931a]"
              />
              <ShieldAlert className="h-4 w-4 shrink-0 text-[#f7931a]" />
              <span>
                <strong>Live Cairo Attack Test:</strong> Instruct relayer to swap recipient to
                attacker address and prove Starknet reverts with <code>INVALID_SIGNATURE</code>.
              </span>
            </label>

            <Magnet padding={16} magnetStrength={1.5} scale={1.01} wrapperClassName="w-full" innerClassName="w-full">
              <button
                type="button"
                onClick={handleClaim}
                disabled={claiming}
                className={`w-full flex items-center justify-center gap-2 rounded-lg py-3.5 text-sm font-semibold cursor-pointer ${
                  simulateFrontRun
                    ? "bg-rose-500 text-white hover:bg-rose-400"
                    : "bg-[#10b981] text-[#08090a] hover:bg-emerald-400"
                }`}
              >
                <Download className="h-4 w-4" />
                {claiming
                  ? "Submitting Signed Proof to Starknet…"
                  : simulateFrontRun
                  ? "Execute Real Front-Run Attack Against Cairo"
                  : `Claim ${formatTokenAmount(payload.amount, payload.decimals, payload.symbol)} On-Chain`}
              </button>
            </Magnet>
          </SpotlightCard>
        )}
      </div>

      {/* Right 5 Cols: Real On-Chain Verdict */}
      <div className="xl:col-span-5">
        <AnimatePresence>
          {result ? (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className={`surface-panel rounded-xl p-6 space-y-4 border ${
                result.ok ? "border-[#10b981]/50" : "border-rose-500/50"
              }`}
            >
              <div className="flex items-center gap-2 text-base font-bold text-[#f4f4f0]">
                {result.ok ? (
                  <CheckCircle2 className="h-5 w-5 text-[#10b981]" />
                ) : (
                  <AlertTriangle className="h-5 w-5 text-rose-400" />
                )}
                {result.title}
              </div>
              <p className="text-xs text-neutral-300 leading-relaxed break-words">{result.detail}</p>
              {result.txHash && (
                <div className="rounded bg-[#08090a] border border-white/10 p-3 text-xs">
                  <span className="text-neutral-500 block">Confirmed Starknet TX Hash</span>
                  <DecryptedText
                    text={result.txHash}
                    speed={18}
                    animateOn="view"
                    className="mono-hash text-[#10b981] break-all"
                  />
                </div>
              )}
            </motion.div>
          ) : (
            <div className="surface-panel rounded-xl p-8 text-center text-xs text-neutral-400">
              Select an active on-chain link on the left (or create one on <strong>Send Link</strong>)
              to execute a real relayed Starknet claim.
            </div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
