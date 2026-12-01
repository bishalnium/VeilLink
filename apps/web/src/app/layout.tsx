import type { Metadata, Viewport } from "next";
import "@fontsource/space-grotesk/400.css";
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/600.css";
import "@fontsource/space-grotesk/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/600.css";
import "./globals.css";
import { WalletProvider } from "@/components/WalletProvider";
import { MotionRoot } from "@/components/MotionRoot";
import { PageTransition } from "@/components/MotionPrimitives";
import { Navbar } from "@/components/Navbar";

export const viewport: Viewport = {
  themeColor: "#08090a",
  colorScheme: "dark",
};

export const metadata: Metadata = {
  title: "VeilLink — Spending Firewall & Proof-of-Work Escrow for Starknet AI Agents",
  description:
    "Give your Starknet AI agent a budget, not your keys. Execution-phase Cairo Spend Firewall, ERC-8004 Proof-of-Work Escrow, x402 API settlement, and optional STRK20 privacy extending starknet-agentic.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased selection:bg-[#f7931a]/30 selection:text-white">
        <MotionRoot>
          <WalletProvider>
            <Navbar />
            <main className="w-full px-4 py-6 sm:px-8 lg:px-10">
              <PageTransition>{children}</PageTransition>
            </main>
            <footer className="mt-16 border-t border-[rgba(244,244,240,0.08)] py-6 text-xs text-neutral-500 no-print">
              <div className="w-full px-4 sm:px-8 lg:px-10 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/brand/veillink-mark.png"
                    alt="VeilLink mark"
                    className="h-5 w-5 rounded-[4px] border border-white/10 object-cover"
                  />
                  <span>
                    VeilLink — MIT Open-Source Spending Firewall &amp; Proof-of-Work Escrow for
                    Starknet AI Agents
                  </span>
                </div>
                <span className="mono-hash text-neutral-400">
                  Cairo 2.22 • Live on Starknet Sepolia • ERC-8004 • x402 • STRK20 • @veillink/mcp-server
                </span>
              </div>
            </footer>
          </WalletProvider>
        </MotionRoot>
      </body>
    </html>
  );
}
