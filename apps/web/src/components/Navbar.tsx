"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { Wallet, LogOut, Activity } from "lucide-react";
import { useWallet } from "./WalletProvider";
import { shortenHex } from "@/lib/starknet";
import Magnet from "@/components/reactbits/Magnet";
import { ScrollProgressBar } from "@/components/ScrollProgressBar";

const NAV_ITEMS = [
  { href: "/", label: "Agent Console" },
  { href: "/send", label: "Send Link" },
  { href: "/claim", label: "Claim" },
  { href: "/escrow", label: "Escrow" },
  { href: "/verify", label: "Verify Receipt" },
];

export function Navbar() {
  const pathname = usePathname();
  const {
    address,
    walletName,
    connecting,
    connectWallet,
    disconnectWallet,
    error,
  } = useWallet();

  const [nodeInfo, setNodeInfo] = useState<{
    online: boolean;
    network?: string;
    blockNumber?: number;
  }>({ online: false });

  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const res = await fetch("/api/starknet/status", { cache: "no-store" });
        const data = await res.json();
        if (active && data.online) {
          setNodeInfo({
            online: true,
            network: data.network,
            blockNumber: data.blockNumber,
          });
        }
      } catch {
        if (active) setNodeInfo({ online: false });
      }
    };
    void poll();
    const id = setInterval(poll, 8000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  return (
    <header className="sticky top-0 z-50 w-full border-b border-[rgba(244,244,240,0.08)] bg-[#08090a]/92 backdrop-blur-md no-print">
      <div className="w-full flex items-center justify-between gap-4 px-4 py-3 sm:px-8 lg:px-10">
        <Link
          href="/"
          className="flex items-center gap-3 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f7931a] rounded-md"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/veillink-mark.png"
            alt="VeilLink"
            className="h-8 w-8 rounded-[6px] border border-white/10 object-cover transition-transform duration-150 group-hover:scale-105"
          />
          <div className="leading-none">
            <div className="flex items-center gap-2">
              <span className="text-[15px] font-bold tracking-tight text-[#f4f4f0]">
                VeilLink
              </span>
              <span className="mono-hash rounded-[4px] border border-white/10 bg-[#15171a] px-1.5 py-0.5 text-[10px] font-medium text-[#f7931a]">
                AGENTIC v2
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-neutral-400 hidden sm:block">
              Spending Firewall &amp; Proof-of-Work Escrow for Starknet AI Agents
            </p>
          </div>
        </Link>

        {/* Animated LayoutId Navigation */}
        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-0.5 rounded-lg border border-[rgba(244,244,240,0.08)] bg-[#0f1012] p-1"
        >
          {NAV_ITEMS.map(({ href, label }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                className={`relative rounded-md px-3.5 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f7931a] ${
                  active
                    ? "text-[#08090a]"
                    : "text-neutral-400 hover:text-[#f4f4f0] transition-colors duration-150"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="nav-active-pill"
                    transition={{ type: "spring", stiffness: 450, damping: 36 }}
                    className="absolute inset-0 rounded-md bg-[#f4f4f0]"
                  />
                )}
                <span className="relative z-10">{label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2.5">
          {/* Live Starknet Node Status Pill */}
          <div
            className={`hidden sm:flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-[11px] mono-hash transition-colors duration-300 ${
              nodeInfo.online
                ? "border-[#10b981]/35 bg-[#10b981]/10 text-[#10b981]"
                : "border-rose-500/35 bg-rose-500/10 text-rose-300"
            }`}
          >
            <span className="relative flex h-2 w-2">
              {nodeInfo.online && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10b981] opacity-75" />
              )}
              <span
                className={`relative inline-flex rounded-full h-2 w-2 ${
                  nodeInfo.online ? "bg-[#10b981]" : "bg-rose-400"
                }`}
              />
            </span>
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {nodeInfo.online
                ? `${nodeInfo.network} LIVE • BLK #${nodeInfo.blockNumber}`
                : "NODE OFFLINE"}
            </span>
          </div>

          {address ? (
            <div className="flex items-center gap-1.5 rounded-md border border-[#10b981]/35 bg-[#10b981]/10 px-3 py-1.5 text-xs">
              <span className="h-1.5 w-1.5 rounded-full bg-[#10b981]" />
              <span className="mono-hash font-medium text-[#10b981]">
                {shortenHex(address, 6, 4)}
              </span>
              <span className="hidden lg:inline text-neutral-400">({walletName})</span>
              <button
                type="button"
                onClick={disconnectWallet}
                aria-label="Disconnect wallet"
                className="ml-1 text-neutral-400 hover:text-white cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <Magnet padding={20} magnetStrength={1.8} scale={1.02} tilt={4}>
              <button
                type="button"
                onClick={connectWallet}
                disabled={connecting}
                className="flex items-center gap-1.5 rounded-md bg-[#f7931a] px-3.5 py-1.5 text-xs font-semibold text-[#08090a] hover:bg-[#fb9d2c] active:scale-[0.97] disabled:opacity-60 transition-[background-color,transform] duration-150 cursor-pointer"
              >
                <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                {connecting ? "Connecting…" : "Connect Wallet"}
              </button>
            </Magnet>
          )}
        </div>
      </div>

      {/* Mobile Nav */}
      <div className="flex md:hidden items-center gap-1 overflow-x-auto border-t border-[rgba(244,244,240,0.06)] px-3 py-2">
        {NAV_ITEMS.map(({ href, label }) => {
          const active = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                active ? "bg-[#f4f4f0] text-[#08090a]" : "text-neutral-400 bg-[#0f1012]"
              }`}
            >
              {label}
            </Link>
          );
        })}
      </div>

      {error && (
        <div
          aria-live="polite"
          className="border-t border-[#f7931a]/30 bg-[#f7931a]/10 px-4 py-1.5 text-center text-xs text-amber-200"
        >
          {error}
        </div>
      )}

      {/* Spring-driven Top Scroll Progress Bar */}
      <ScrollProgressBar />
    </header>
  );
}
