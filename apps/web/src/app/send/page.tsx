"use client";

import { useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { motion, AnimatePresence } from "motion/react";
import {
  Send,
  Copy,
  Check,
  Shield,
  FileDown,
  ExternalLink,
  KeyRound,
  Sparkles,
} from "lucide-react";
import { SUPPORTED_TOKENS, type SelectiveDisclosureReceipt, type TokenConfig } from "@veillink/widget";
import DecryptedText from "@/components/reactbits/DecryptedText";
import SpotlightCard from "@/components/reactbits/SpotlightCard";
import Magnet from "@/components/reactbits/Magnet";
import { parseTokenAmount, shortenHex } from "@/lib/starknet";

const TOKEN_LIST: TokenConfig["symbol"][] = ["strkBTC", "USDC"];
const EXPIRY_OPTIONS = [
  { label: "24 Hours", seconds: 86_400 },
  { label: "7 Days", seconds: 7 * 86_400 },
  { label: "30 Days", seconds: 30 * 86_400 },
];

export default function SendLinkPage() {
  const [symbol, setSymbol] = useState<TokenConfig["symbol"]>("strkBTC");
  const [amountInput, setAmountInput] = useState("0.05");
  const [fundingMode, setFundingMode] = useState<"STRK20" | "PUBLIC">("STRK20");
  const [expirySecs, setExpirySecs] = useState(7 * 86_400);
  const [invoiceId, setInvoiceId] = useState("INV-2026-1042");
  const [memo, setMemo] = useState("Starknet Cairo Audit & Agent Settlement");
  const [attachReceipt, setAttachReceipt] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [created, setCreated] = useState<{
    linkUrl: string;
    qrDataUrl: string;
    escrowId: string;
    claimPubkey: string;
    clawbackSecret: string;
    txHash: string;
    receipt?: SelectiveDisclosureReceipt;
  } | null>(null);

  const tokenCfg = SUPPORTED_TOKENS[symbol];

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const amountRaw = parseTokenAmount(amountInput, tokenCfg.decimals);
    if (amountRaw <= 0n) {
      setError("Enter a valid positive token amount.");
      return;
    }

    setSubmitting(true);
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
      const res = await fetch("/api/escrows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          symbol,
          amountRaw: amountRaw.toString(),
          amountFormatted: `${amountInput} ${symbol}`,
          fundingMode,
          expirySecs,
          invoiceId: invoiceId.trim(),
          memo: memo.trim(),
          attachReceipt,
          origin,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to execute VeilEscrow transaction");
      }

      const qrDataUrl = await QRCode.toDataURL(data.linkUrl, {
        width: 240,
        margin: 2,
        color: { dark: "#f4f4f0", light: "#08090a" },
      });

      setCreated({
        linkUrl: data.linkUrl,
        qrDataUrl,
        escrowId: data.escrowId,
        claimPubkey: data.claimPubkey,
        clawbackSecret: data.clawbackSecret,
        txHash: data.txHash,
        receipt: data.receipt,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const copyLink = async () => {
    if (!created) return;
    await navigator.clipboard.writeText(created.linkUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const downloadReceipt = () => {
    if (!created?.receipt) return;
    const blob = new Blob([JSON.stringify(created.receipt, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `veillink-receipt-${created.receipt.invoiceId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="w-full grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <div className="xl:col-span-7 space-y-5">
        <div className="space-y-1.5">
          <span className="mono-hash text-xs text-[#f7931a]">
            01 / REAL ON-CHAIN SHIELDED CLAIM LINK
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#f4f4f0]">
            Lock Funds in Live VeilEscrow.cairo
          </h1>
          <p className="text-sm text-neutral-400">
            Executes a real signed Starknet transaction through{" "}
            <code className="mono-hash text-neutral-200">MockPrivacyPool → VeilEscrow.privacy_invoke</code>{" "}
            (or public ERC-20) and anchors your selective-disclosure receipt in{" "}
            <code className="mono-hash text-neutral-200">ReceiptRegistry</code>.
          </p>
        </div>

        <form onSubmit={handleCreateLink} className="surface-panel rounded-xl p-6 space-y-5">
          <div className="space-y-2">
            <label className="mono-hash text-[11px] uppercase tracking-wider text-neutral-400">
              Asset (Live Deployed Cairo ERC-20)
            </label>
            <div className="grid grid-cols-2 gap-3">
              {TOKEN_LIST.map((t) => {
                const active = symbol === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setSymbol(t);
                      setAmountInput(t === "strkBTC" ? "0.05" : "25");
                    }}
                    className={`rounded-lg border p-3.5 text-left transition-colors cursor-pointer ${
                      active
                        ? "border-[#f7931a] bg-[#f7931a]/12 text-[#f4f4f0]"
                        : "border-white/10 bg-[#15171a] text-neutral-300 hover:border-white/25"
                    }`}
                  >
                    <div className="mono-hash font-semibold text-sm">{t}</div>
                    <div className="mono-hash text-[11px] text-neutral-400 mt-0.5">
                      {SUPPORTED_TOKENS[t].decimals} dec • STRK20 Enabled
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="send-amount" className="mono-hash text-[11px] text-neutral-400">
                Amount ({symbol})
              </label>
              <input
                id="send-amount"
                type="text"
                spellCheck={false}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="mono-hash w-full rounded-lg border border-white/10 bg-[#15171a] px-4 py-3 text-lg font-semibold text-[#f4f4f0] focus:border-[#f7931a] focus:outline-none"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="send-expiry" className="mono-hash text-[11px] text-neutral-400">
                Clawback Expiry
              </label>
              <select
                id="send-expiry"
                value={expirySecs}
                onChange={(e) => setExpirySecs(Number(e.target.value))}
                className="w-full rounded-lg border border-white/10 bg-[#15171a] px-4 py-3 text-sm text-[#f4f4f0] focus:border-[#f7931a] focus:outline-none"
              >
                {EXPIRY_OPTIONS.map((opt) => (
                  <option key={opt.seconds} value={opt.seconds}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setFundingMode("STRK20")}
              className={`rounded-lg border p-3.5 text-left transition-colors cursor-pointer ${
                fundingMode === "STRK20"
                  ? "border-[#10b981] bg-[#10b981]/10"
                  : "border-white/10 bg-[#15171a]"
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-[#f4f4f0]">
                <Shield className="h-4 w-4 text-[#10b981]" /> STRK20 Privacy Pool (
                <code className="mono-hash text-xs text-[#10b981]">privacy_invoke</code>)
              </div>
              <p className="mt-1 text-xs text-neutral-400">
                Withdraws from shielded pool into VeilEscrow on-chain.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setFundingMode("PUBLIC")}
              className={`rounded-lg border p-3.5 text-left transition-colors cursor-pointer ${
                fundingMode === "PUBLIC"
                  ? "border-[#38bdf8] bg-[#38bdf8]/10"
                  : "border-white/10 bg-[#15171a]"
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-[#f4f4f0]">
                <Sparkles className="h-4 w-4 text-[#38bdf8]" /> Public ERC-20 Escrow
              </div>
              <p className="mt-1 text-xs text-neutral-400">
                Approve + <code className="mono-hash text-neutral-200">create_escrow_public</code> on-chain multicall.
              </p>
            </button>
          </div>

          <div className="surface-well rounded-lg p-4 space-y-3">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={attachReceipt}
                onChange={(e) => setAttachReceipt(e.target.checked)}
                className="h-4 w-4 accent-[#f7931a]"
              />
              <span className="text-sm font-semibold text-[#f4f4f0]">
                Anchor Selective-Disclosure Receipt on ReceiptRegistry.cairo
              </span>
            </label>
            {attachReceipt && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  spellCheck={false}
                  value={invoiceId}
                  onChange={(e) => setInvoiceId(e.target.value)}
                  placeholder="Invoice ID"
                  className="mono-hash rounded-md border border-white/10 bg-[#08090a] px-3 py-2 text-xs text-[#f4f4f0]"
                />
                <input
                  type="text"
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="Memo"
                  className="rounded-md border border-white/10 bg-[#08090a] px-3 py-2 text-xs text-[#f4f4f0]"
                />
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
              {error}
            </div>
          )}

          <Magnet padding={16} magnetStrength={1.5} scale={1.01} wrapperClassName="w-full" innerClassName="w-full">
            <button
              type="submit"
              disabled={submitting}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#f7931a] py-3.5 text-sm font-semibold text-[#08090a] hover:bg-[#fb9d2c] disabled:opacity-60 cursor-pointer"
            >
              <Send className="h-4 w-4" />
              {submitting
                ? "Executing Real Starknet Transaction…"
                : `Lock ${amountInput || "0"} ${symbol} On-Chain`}
            </button>
          </Magnet>
        </form>
      </div>

      {/* Right 5 Cols: Live Confirmed On-Chain Link Card */}
      <div className="xl:col-span-5">
        <AnimatePresence mode="wait">
          {created ? (
            <motion.div
              key={created.escrowId}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <SpotlightCard
                theme="dark"
                spotlightColor="#10b981"
                intensity={0.14}
                borderGlow={0.7}
                className="rounded-xl p-6 space-y-5 border border-[#10b981]/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="mono-hash inline-flex items-center gap-1.5 rounded border border-[#10b981]/40 bg-[#10b981]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#10b981]">
                    <Check className="h-3.5 w-3.5" /> CONFIRMED ON STARKNET
                  </span>
                  <span className="mono-hash text-xs text-neutral-400">
                    TX {shortenHex(created.txHash, 8, 5)}
                  </span>
                </div>

                <div className="flex flex-col items-center rounded-lg border border-white/10 bg-[#08090a] p-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={created.qrDataUrl} alt="VeilLink QR" className="h-44 w-44 rounded" />
                  <span className="mono-hash mt-2 text-[10px] text-neutral-400">
                    ESCROW ID {shortenHex(created.escrowId, 10, 6)}
                  </span>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1 rounded-md border border-white/10 bg-[#08090a] px-3 py-2 text-xs text-[#10b981] truncate">
                      <DecryptedText
                        text={created.linkUrl}
                        speed={18}
                        animateOn="view"
                        className="mono-hash"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={copyLink}
                      className="shrink-0 flex items-center gap-1 rounded-md border border-white/15 bg-[#15171a] px-3 py-2 text-xs font-semibold text-[#f4f4f0] cursor-pointer"
                    >
                      {copied ? <Check className="h-3.5 w-3.5 text-[#10b981]" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? "Copied" : "Copy"}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded border border-white/10 bg-[#08090a] p-2.5">
                      <span className="text-neutral-500 block">Claim Pubkey</span>
                      <span className="mono-hash text-[#38bdf8]">{shortenHex(created.claimPubkey)}</span>
                    </div>
                    <div className="rounded border border-white/10 bg-[#08090a] p-2.5">
                      <span className="text-neutral-500 flex items-center gap-1">
                        <KeyRound className="h-3 w-3 text-[#f7931a]" /> Clawback Key
                      </span>
                      <span className="mono-hash text-[#f7931a]">{shortenHex(created.clawbackSecret)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Link
                    href={created.linkUrl.slice(created.linkUrl.indexOf("/claim"))}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#10b981] px-4 py-2 text-xs font-semibold text-[#08090a]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Open &amp; Claim On-Chain
                  </Link>
                  {created.receipt && (
                    <button
                      type="button"
                      onClick={downloadReceipt}
                      className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#15171a] px-4 py-2 text-xs font-semibold text-neutral-200 cursor-pointer"
                    >
                      <FileDown className="h-3.5 w-3.5" /> Receipt JSON
                    </button>
                  )}
                </div>
              </SpotlightCard>
            </motion.div>
          ) : (
            <div className="surface-panel rounded-xl p-8 text-center space-y-2 text-neutral-400">
              <Shield className="h-8 w-8 mx-auto text-neutral-600" />
              <p className="text-sm font-medium text-neutral-200">
                Submit to Execute Real Cairo Escrow Transaction
              </p>
              <p className="text-xs">
                Your confirmed tx hash, QR code, <code className="mono-hash text-neutral-200">#vl=</code> claim URL, and anchored Poseidon receipt will
                appear here immediately after Starknet confirmation.
              </p>
            </div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
