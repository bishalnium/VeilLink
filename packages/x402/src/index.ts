import {
  createSelectiveDisclosureReceipt,
  signVaultTransferIntent,
  STARKNET_CHAIN_IDS,
  verifyStarkSignature,
  type SelectiveDisclosureReceipt,
} from "@veillink/widget";

export type X402Scheme = "veillink-vault-exact" | "strk20-escrow";
export type Caip2StarknetNetwork = "starknet:devnet" | "starknet:sepolia" | "starknet:mainnet";

export interface X402PaymentRequiredHeader {
  x402Version: 2;
  scheme: X402Scheme;
  network: Caip2StarknetNetwork;
  asset: string;
  symbol: string;
  decimals: number;
  maxAmountRequired: string;
  payTo: string;
  vendorAgentId: string;
  vaultContract: string;
  registryContract: string;
  resource: string;
  description: string;
  invoiceId: string;
  expiresAt: number;
}

export interface X402PaymentSignatureHeader {
  x402Version: 2;
  scheme: X402Scheme;
  network: Caip2StarknetNetwork;
  agentPubkey: string;
  nonce: string;
  amount: string;
  deadline: number;
  sigR: string;
  sigS: string;
  messageHash: string;
  receipt: SelectiveDisclosureReceipt;
}

export interface X402PaymentResponseHeader {
  settled: boolean;
  network: Caip2StarknetNetwork;
  txHash: string;
  receiptCommitment: string;
  blockNumber?: number;
}

export function encodeX402Header<T>(payload: T): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeX402Header<T>(encoded: string): T {
  const raw = Buffer.from(encoded, "base64url").toString("utf8");
  return JSON.parse(raw) as T;
}

export function createX402Challenge(params: {
  network: Caip2StarknetNetwork;
  asset: string;
  symbol: string;
  decimals: number;
  amountRaw: bigint;
  payTo: string;
  vendorAgentId?: bigint;
  vaultContract: string;
  registryContract: string;
  resource: string;
  description: string;
  invoiceId?: string;
  ttlSeconds?: number;
  scheme?: X402Scheme;
}): X402PaymentRequiredHeader {
  return {
    x402Version: 2,
    scheme: params.scheme ?? "veillink-vault-exact",
    network: params.network,
    asset: params.asset,
    symbol: params.symbol,
    decimals: params.decimals,
    maxAmountRequired: params.amountRaw.toString(),
    payTo: params.payTo,
    vendorAgentId: (params.vendorAgentId ?? 0n).toString(),
    vaultContract: params.vaultContract,
    registryContract: params.registryContract,
    resource: params.resource,
    description: params.description,
    invoiceId: params.invoiceId ?? `X402-${Date.now().toString().slice(-6)}`,
    expiresAt: Math.floor(Date.now() / 1000) + (params.ttlSeconds ?? 300),
  };
}

function networkToKey(net: Caip2StarknetNetwork): "DEVNET" | "SEPOLIA" | "MAINNET" {
  if (net === "starknet:mainnet") return "MAINNET";
  if (net === "starknet:sepolia") return "SEPOLIA";
  return "DEVNET";
}

/**
 * Signs an x402 payment payload using the agent's scoped session key (compatible with VeilPolicyVault).
 */
export function signX402VaultPayment(params: {
  challenge: X402PaymentRequiredHeader;
  agentPrivateKey: string;
  agentPubkey: string;
  nonce: bigint;
  amountFormatted: string;
  memo?: string;
}): X402PaymentSignatureHeader {
  const netKey = networkToKey(params.challenge.network);
  const amountRaw = BigInt(params.challenge.maxAmountRequired);
  const receipt = createSelectiveDisclosureReceipt({
    network: netKey,
    registryContract: params.challenge.registryContract,
    escrowOrStreamId: `x402:${params.challenge.invoiceId}`,
    invoiceId: params.challenge.invoiceId,
    token: params.challenge.asset,
    symbol: params.challenge.symbol,
    decimals: params.challenge.decimals,
    amountRaw,
    amountFormatted: params.amountFormatted,
    memo: params.memo ?? `x402 ${params.challenge.resource}`,
  });

  const sig = signVaultTransferIntent({
    privateKey: params.agentPrivateKey,
    agentPubkey: params.agentPubkey,
    nonce: params.nonce,
    token: params.challenge.asset,
    recipient: params.challenge.payTo,
    recipientAgentId: BigInt(params.challenge.vendorAgentId),
    amount: amountRaw,
    deadline: params.challenge.expiresAt,
    receiptCommitment: receipt.commitment,
    vaultContract: params.challenge.vaultContract,
    chainId: STARKNET_CHAIN_IDS[netKey],
  });

  return {
    x402Version: 2,
    scheme: params.challenge.scheme,
    network: params.challenge.network,
    agentPubkey: params.agentPubkey,
    nonce: params.nonce.toString(),
    amount: amountRaw.toString(),
    deadline: params.challenge.expiresAt,
    sigR: sig.r,
    sigS: sig.s,
    messageHash: sig.messageHash,
    receipt,
  };
}

export function verifyX402PaymentSignature(
  payment: X402PaymentSignatureHeader,
  challenge: X402PaymentRequiredHeader
): { valid: boolean; reason?: string } {
  if (payment.x402Version !== 2) return { valid: false, reason: "Unsupported x402Version" };
  if (payment.network !== challenge.network) return { valid: false, reason: "Network mismatch" };
  if (BigInt(payment.amount) < BigInt(challenge.maxAmountRequired)) {
    return { valid: false, reason: "Amount below required challenge" };
  }
  if (payment.deadline < Math.floor(Date.now() / 1000)) {
    return { valid: false, reason: "Payment deadline expired" };
  }
  const ok = verifyStarkSignature(
    payment.sigR,
    payment.sigS,
    payment.messageHash,
    payment.agentPubkey
  );
  return ok ? { valid: true } : { valid: false, reason: "Invalid Stark-curve ECDSA signature" };
}
