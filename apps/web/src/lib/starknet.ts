import { RpcProvider } from "starknet";
import {
  SUPPORTED_TOKENS,
  type ClaimLinkPayload,
  type SelectiveDisclosureReceipt,
  type TokenConfig,
} from "@veillink/widget";

export type NetworkKey = "SEPOLIA" | "MAINNET";

export interface DeployedAddresses {
  veilEscrow: string;
  veilVesting: string;
  receiptRegistry: string;
}

export function getRpcUrl(network: NetworkKey): string {
  if (network === "MAINNET") {
    return (
      process.env.NEXT_PUBLIC_MAINNET_RPC_URL ||
      "https://starknet-mainnet.public.blastapi.io/rpc/v0_8"
    );
  }
  return (
    process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL ||
    "https://starknet-sepolia.public.blastapi.io/rpc/v0_8"
  );
}

export function getProvider(network: NetworkKey): RpcProvider {
  return new RpcProvider({ nodeUrl: getRpcUrl(network) });
}

export function getDeployedAddresses(network: NetworkKey): DeployedAddresses {
  if (network === "MAINNET") {
    return {
      veilEscrow: process.env.NEXT_PUBLIC_VEIL_ESCROW_MAINNET || "0x0",
      veilVesting: process.env.NEXT_PUBLIC_VEIL_VESTING_MAINNET || "0x0",
      receiptRegistry: process.env.NEXT_PUBLIC_RECEIPT_REGISTRY_MAINNET || "0x0",
    };
  }
  return {
    veilEscrow: process.env.NEXT_PUBLIC_VEIL_ESCROW_SEPOLIA || "0x0",
    veilVesting: process.env.NEXT_PUBLIC_VEIL_VESTING_SEPOLIA || "0x0",
    receiptRegistry: process.env.NEXT_PUBLIC_RECEIPT_REGISTRY_SEPOLIA || "0x0",
  };
}

export function isLiveContractConfigured(address: string): boolean {
  try {
    return BigInt(address) !== 0n;
  } catch {
    return false;
  }
}

export function getTokenAddress(symbol: TokenConfig["symbol"], network: NetworkKey): string {
  const cfg = SUPPORTED_TOKENS[symbol];
  return network === "MAINNET" ? cfg.mainnetAddress : cfg.sepoliaAddress;
}

export function parseTokenAmount(human: string, decimals: number): bigint {
  const clean = human.trim();
  if (!clean || !/^\d+(\.\d+)?$/.test(clean)) return 0n;
  const [whole, frac = ""] = clean.split(".");
  const paddedFrac = frac.slice(0, decimals).padEnd(decimals, "0");
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(paddedFrac || "0");
}

export function formatTokenAmount(raw: bigint | string, decimals: number, symbol?: string): string {
  const val = typeof raw === "string" ? BigInt(raw) : raw;
  const factor = 10n ** BigInt(decimals);
  const whole = val / factor;
  const frac = (val % factor).toString().padStart(decimals, "0").replace(/0+$/, "");
  const formatted = frac ? `${whole}.${frac}` : `${whole}`;
  return symbol ? `${formatted} ${symbol}` : formatted;
}

export function shortenHex(hex: string, start = 8, end = 6): string {
  if (!hex || hex.length <= start + end + 3) return hex;
  return `${hex.slice(0, start)}…${hex.slice(-end)}`;
}

// ─── Local Cryptographic Sandbox Store (for instant zero-setup reviewer demos) ──

export interface SandboxLinkRecord {
  linkUrl: string;
  payload: ClaimLinkPayload;
  clawbackSecret: string;
  clawbackPubkey: string;
  status: "ACTIVE" | "CLAIMED" | "REFUNDED";
  claimedBy?: string;
  claimedVia?: "AVNU_PAYMASTER" | "STRK20_POOL";
  claimedAt?: string;
  txHash: string;
  receipt?: SelectiveDisclosureReceipt;
}

export interface SandboxStreamRecord {
  streamId: string;
  network: NetworkKey;
  token: string;
  symbol: TokenConfig["symbol"];
  decimals: number;
  totalAmount: string;
  claimedAmount: string;
  senderSecret: string;
  senderPubkey: string;
  recipientSecret: string;
  recipientPubkey: string;
  isMilestoneMode: boolean;
  milestoneCount: number;
  approvedMilestones: number;
  startTime: number;
  cliffTime: number;
  endTime: number;
  cancelled: boolean;
  claimNonce: number;
  fundedViaStrk20: boolean;
  title: string;
  receipt?: SelectiveDisclosureReceipt;
}

const LINKS_KEY = "veillink_sandbox_links_v1";
const STREAMS_KEY = "veillink_sandbox_streams_v1";
const RECEIPTS_KEY = "veillink_sandbox_receipts_v1";

export function loadSandboxLinks(): SandboxLinkRecord[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(LINKS_KEY) || "[]");
  } catch {
    return [];
  }
}

export function saveSandboxLink(record: SandboxLinkRecord): void {
  if (typeof window === "undefined") return;
  const list = loadSandboxLinks().filter((r) => r.payload.escrowId !== record.payload.escrowId);
  list.unshift(record);
  localStorage.setItem(LINKS_KEY, JSON.stringify(list.slice(0, 30)));
}

export function loadSandboxStreams(): SandboxStreamRecord[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(STREAMS_KEY) || "[]");
  } catch {
    return [];
  }
}

export function saveSandboxStream(record: SandboxStreamRecord): void {
  if (typeof window === "undefined") return;
  const list = loadSandboxStreams().filter((r) => r.streamId !== record.streamId);
  list.unshift(record);
  localStorage.setItem(STREAMS_KEY, JSON.stringify(list.slice(0, 30)));
}

export function loadSandboxReceipts(): SelectiveDisclosureReceipt[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(RECEIPTS_KEY) || "[]");
  } catch {
    return [];
  }
}

export function saveSandboxReceipt(receipt: SelectiveDisclosureReceipt): void {
  if (typeof window === "undefined") return;
  const list = loadSandboxReceipts().filter((r) => r.commitment !== receipt.commitment);
  list.unshift(receipt);
  localStorage.setItem(RECEIPTS_KEY, JSON.stringify(list.slice(0, 30)));
}
