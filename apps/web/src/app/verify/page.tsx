"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { FileCheck2, CheckCircle2, XCircle, Printer, ShieldAlert, Sparkles } from "lucide-react";
import type { ReceiptVerificationResult, SelectiveDisclosureReceipt } from "@veillink/widget";
import DecryptedText from "@/components/reactbits/DecryptedText";
import SpotlightCard from "@/components/reactbits/SpotlightCard";
import Magnet from "@/components/reactbits/Magnet";
import { shortenHex } from "@/lib/starknet";

export default function VerifyReceiptPage() {
  const [jsonInput, setJsonInput] = useState("");
  const [parsed, setParsed] = useState<SelectiveDisclosureReceipt | null>(null);
  const [serverReceipts, setServerReceipts] = useState<SelectiveDisclosureReceipt[]>([]);
  const [verifying, setVerifying] = useState(false);
  const [verdict, setVerdict] = useState<ReceiptVerificationResult | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch("/api/verify", { cache: "no-store" });
        const data = await res.json();
        const list = (data.receipts || []) as SelectiveDisclosureReceipt[];
        setServerReceipts(list);
        if (list.length > 0) {
          const raw = JSON.stringify(list[0], null, 2);
          setJsonInput(raw);
          setParsed(list[0]);
        }
      } catch {
        /* ignore */
      }
    };
    void load();
  }, []);

  const runVerification = async (rawJson: string) => {
    setVerifying(true);
    setVerdict(null);
    try {
      const receipt = JSON.parse(rawJson) as SelectiveDisclosureReceipt;
      setParsed(receipt);

      const res = await fetch("/api/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ receipt }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "On-chain RPC verification failed");
      }
      setVerdict(data.result as ReceiptVerificationResult);
    } catch (err) {
      setVerdict({
        localHashValid: false,
        recomputedCommitment: "0x0",
        onChainAnchored: false,
        error: err instanceof Error ? err.message : "Invalid JSON receipt",
      });
    } finally {
      setVerifying(false);
    }
  };

  const simulateTamper = () => {
    if (!parsed) return;
    const tampered: SelectiveDisclosureReceipt = {
      ...parsed,
      amountRaw: (BigInt(parsed.amountRaw) + 10_000_000n).toString(),
      amountFormatted: `${parsed.amountFormatted} (TAMPERED)`,
    };
    const next = JSON.stringify(tampered, null, 2);
    setJsonInput(next);
    void runVerification(next);
  };

  return (
    <div className="w-full grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <div className="xl:col-span-6 space-y-5 no-print">
        <div className="space-y-1.5">
          <span className="mono-hash text-xs text-[#10b981]">
            04 / LIVE RPC RECEIPTREGISTRY VERIFIER
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#f4f4f0]">
            Verify Selective-Disclosure Receipt
          </h1>
          <p className="text-sm text-neutral-400">
            Recomputes the exact Cairo Poseidon preimage AND queries{" "}
            <code className="mono-hash text-neutral-200">ReceiptRegistry.verify_receipt</code> live
            on the Starknet node to prove exact block anchoring.
          </p>
        </div>

        {serverReceipts.length > 0 && (
          <div className="surface-panel rounded-xl p-4 space-y-2">
            <div className="mono-hash text-[11px] uppercase tracking-wider text-neutral-400 flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[#f7931a]" /> Anchored On-Chain Receipts
            </div>
            <div className="flex flex-wrap gap-2">
              {serverReceipts.slice(0, 6).map((r) => (
                <button
                  key={r.commitment}
                  type="button"
                  onClick={() => {
                    const s = JSON.stringify(r, null, 2);
                    setJsonInput(s);
                    void runVerification(s);
                  }}
                  className="mono-hash rounded-md border border-white/10 bg-[#15171a] px-3 py-1.5 text-xs text-neutral-200 hover:border-[#f7931a] cursor-pointer"
                >
                  {r.invoiceId} • {r.amountFormatted}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="surface-panel rounded-xl p-5 space-y-3">
          <label htmlFor="receipt-json" className="mono-hash text-[11px] text-neutral-400">
            Audit Receipt JSON
          </label>
          <textarea
            id="receipt-json"
            rows={10}
            spellCheck={false}
            value={jsonInput}
            onChange={(e) => setJsonInput(e.target.value)}
            placeholder="Run any Agent Console action or Send Link to generate a live anchored receipt…"
            className="mono-hash w-full rounded-lg border border-white/10 bg-[#15171a] p-3.5 text-xs text-neutral-200 focus:border-[#f7931a] focus:outline-none"
          />
          <div className="flex flex-wrap gap-2">
            <Magnet padding={14} magnetStrength={1.4} scale={1.01}>
              <button
                type="button"
                onClick={() => void runVerification(jsonInput)}
                disabled={verifying || !jsonInput.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#f7931a] px-5 py-2.5 text-xs font-semibold text-[#08090a] disabled:opacity-50 cursor-pointer"
              >
                <FileCheck2 className="h-4 w-4" />
                {verifying ? "Querying Starknet RPC…" : "Verify Against Live ReceiptRegistry"}
              </button>
            </Magnet>
            {parsed && (
              <button
                type="button"
                onClick={simulateTamper}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#f7931a]/40 bg-[#f7931a]/10 px-4 py-2.5 text-xs font-semibold text-amber-200 cursor-pointer"
              >
                <ShieldAlert className="h-4 w-4" /> Test Tampered Amount
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Right 6 Cols: Live RPC Certificate */}
      <div className="xl:col-span-6">
        <AnimatePresence>
          {verdict ? (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
              <SpotlightCard
                theme="dark"
                spotlightColor={verdict.localHashValid && verdict.onChainAnchored ? "#10b981" : "#f43f5e"}
                intensity={0.14}
                borderGlow={0.7}
                className={`rounded-xl p-6 space-y-4 border ${
                  verdict.localHashValid && verdict.onChainAnchored
                    ? "border-[#10b981]/50"
                    : "border-rose-500/50"
                }`}
              >
                <div className="grid grid-cols-3 gap-2 text-[11px] mono-hash">
                  {[
                    { label: "1. JSON Valid", ok: Boolean(parsed) },
                    { label: "2. Poseidon Hash", ok: verdict.localHashValid },
                    { label: "3. Starknet RPC", ok: Boolean(verdict.onChainAnchored) },
                  ].map((step) => (
                    <div
                      key={step.label}
                      className={`rounded-md border px-2.5 py-1.5 flex items-center justify-between ${
                        step.ok
                          ? "border-[#10b981]/40 bg-[#10b981]/10 text-[#10b981]"
                          : "border-rose-500/35 bg-rose-500/10 text-rose-300"
                      }`}
                    >
                      <span>{step.label}</span>
                      <span>{step.ok ? "PASS" : "FAIL"}</span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between border-b border-white/10 pb-4">
                  <div className="flex items-center gap-2.5">
                    {verdict.localHashValid && verdict.onChainAnchored ? (
                      <CheckCircle2 className="h-7 w-7 text-[#10b981]" />
                    ) : (
                      <XCircle className="h-7 w-7 text-rose-400" />
                    )}
                    <div>
                      <h2 className="text-lg font-bold text-[#f4f4f0]">
                        {verdict.localHashValid && verdict.onChainAnchored
                          ? `Verified On-Chain at Starknet Block #${verdict.blockNumber}`
                          : "Verification Failed — Tampered or Unanchored"}
                      </h2>
                      <p className="text-xs text-neutral-400">
                        {verdict.localHashValid && verdict.onChainAnchored
                          ? `Anchored by ${shortenHex(verdict.anchorSource || "0x0", 10, 6)} with zero wallet leakage.`
                          : verdict.error || "Commitment mismatch."}
                      </p>
                    </div>
                  </div>
                  {verdict.localHashValid && verdict.onChainAnchored && (
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="no-print inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#15171a] px-3 py-2 text-xs font-semibold text-[#f4f4f0] cursor-pointer"
                    >
                      <Printer className="h-3.5 w-3.5" /> Print PDF
                    </button>
                  )}
                </div>

                {parsed && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg border border-white/10 bg-[#08090a] p-3">
                      <span className="text-neutral-500 block">Invoice ID</span>
                      <span className="mono-hash font-semibold text-[#f4f4f0]">
                        {parsed.invoiceId}
                      </span>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-[#08090a] p-3">
                      <span className="text-neutral-500 block">Settled Amount</span>
                      <span className="mono-hash font-semibold text-[#10b981]">
                        {parsed.amountFormatted}
                      </span>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-[#08090a] p-3 sm:col-span-2">
                      <span className="text-neutral-500 block">Recomputed Poseidon Commitment</span>
                      <DecryptedText
                        text={verdict.recomputedCommitment}
                        speed={18}
                        animateOn="view"
                        className="mono-hash text-[#38bdf8] break-all"
                      />
                    </div>
                  </div>
                )}
              </SpotlightCard>
            </motion.div>
          ) : (
            <div className="surface-panel rounded-xl p-10 text-center text-xs text-neutral-400">
              Click <strong>Verify Against Live ReceiptRegistry</strong> to run a live RPC call
              against Starknet&apos;s anchored commitment storage.
            </div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
