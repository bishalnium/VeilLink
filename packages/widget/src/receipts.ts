import { ec, hash, num, ProviderInterface } from "starknet";
import { DOMAINS } from "./constants.js";
import { stringToFelt } from "./crypto.js";

export interface SelectiveDisclosureReceipt {
  version: "veillink-receipt-v1";
  network: "DEVNET" | "SEPOLIA" | "MAINNET";
  registryContract: string;
  escrowOrStreamId: string;
  invoiceId: string;
  invoiceHash: string;
  token: string;
  symbol: string;
  decimals: number;
  amountRaw: string;
  amountFormatted: string;
  memo: string;
  metadataHash: string;
  salt: string;
  commitment: string;
  txHash?: string;
  issuedAt: string;
}

export interface ReceiptVerificationResult {
  localHashValid: boolean;
  recomputedCommitment: string;
  onChainAnchored?: boolean;
  anchorSource?: string;
  anchoredAt?: number;
  blockNumber?: number;
  error?: string;
}

/**
 * Exact mirror of `ReceiptRegistry::compute_commitment` in Cairo.
 */
export function computeReceiptCommitment(params: {
  invoiceHash: string;
  token: string;
  amountRaw: bigint;
  metadataHash: string;
  salt: string;
}): string {
  return num.toHex(
    hash.computePoseidonHashOnElements([
      DOMAINS.RECEIPT_COMMITMENT,
      params.invoiceHash,
      params.token,
      params.amountRaw,
      params.metadataHash,
      params.salt,
    ])
  );
}

export function generateReceiptSalt(): string {
  const bytes = ec.starkCurve.utils.randomPrivateKey();
  return num.toHex(
    BigInt("0x" + Array.from(bytes.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join(""))
  );
}

export function createSelectiveDisclosureReceipt(params: {
  network: "DEVNET" | "SEPOLIA" | "MAINNET";
  registryContract: string;
  escrowOrStreamId: string;
  invoiceId: string;
  token: string;
  symbol: string;
  decimals: number;
  amountRaw: bigint;
  amountFormatted: string;
  memo: string;
  txHash?: string;
  salt?: string;
}): SelectiveDisclosureReceipt {
  const invoiceHash = stringToFelt(params.invoiceId);
  const metadataHash = stringToFelt(params.memo || "VEILLINK_SETTLEMENT");
  const salt = params.salt ?? generateReceiptSalt();
  const commitment = computeReceiptCommitment({
    invoiceHash,
    token: params.token,
    amountRaw: params.amountRaw,
    metadataHash,
    salt,
  });

  return {
    version: "veillink-receipt-v1",
    network: params.network,
    registryContract: params.registryContract,
    escrowOrStreamId: params.escrowOrStreamId,
    invoiceId: params.invoiceId,
    invoiceHash,
    token: params.token,
    symbol: params.symbol,
    decimals: params.decimals,
    amountRaw: params.amountRaw.toString(),
    amountFormatted: params.amountFormatted,
    memo: params.memo,
    metadataHash,
    salt,
    commitment,
    txHash: params.txHash,
    issuedAt: new Date().toISOString(),
  };
}

export function verifyReceiptLocal(
  receipt: SelectiveDisclosureReceipt
): ReceiptVerificationResult {
  try {
    const recomputedInvoiceHash = stringToFelt(receipt.invoiceId);
    const recomputedMetaHash = stringToFelt(receipt.memo || "VEILLINK_SETTLEMENT");
    const recomputedCommitment = computeReceiptCommitment({
      invoiceHash: recomputedInvoiceHash,
      token: receipt.token,
      amountRaw: BigInt(receipt.amountRaw),
      metadataHash: recomputedMetaHash,
      salt: receipt.salt,
    });
    const localHashValid =
      BigInt(recomputedCommitment) === BigInt(receipt.commitment) &&
      BigInt(recomputedInvoiceHash) === BigInt(receipt.invoiceHash) &&
      BigInt(recomputedMetaHash) === BigInt(receipt.metadataHash);

    return { localHashValid, recomputedCommitment };
  } catch (err) {
    return {
      localHashValid: false,
      recomputedCommitment: "0x0",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Recomputes the selective-disclosure Poseidon commitment locally AND verifies
 * on-chain anchoring directly against `ReceiptRegistry.verify_receipt(commitment)`.
 */
export async function verifyReceiptOnChain(
  receipt: SelectiveDisclosureReceipt,
  provider: ProviderInterface
): Promise<ReceiptVerificationResult> {
  const local = verifyReceiptLocal(receipt);
  if (!local.localHashValid) {
    return { ...local, onChainAnchored: false };
  }

  try {
    const res = await provider.callContract({
      contractAddress: receipt.registryContract,
      entrypoint: "verify_receipt",
      calldata: [receipt.commitment],
    });
    // ReceiptRecord Serde order: [anchor_source, anchored_at, block_number, exists]
    const anchorSource = num.toHex(res[0] ?? "0x0");
    const anchoredAt = Number(BigInt(res[1] ?? "0x0"));
    const blockNumber = Number(BigInt(res[2] ?? "0x0"));
    const exists = BigInt(res[3] ?? "0x0") === 1n;

    return {
      ...local,
      onChainAnchored: exists,
      anchorSource,
      anchoredAt,
      blockNumber,
    };
  } catch (err) {
    return {
      ...local,
      onChainAnchored: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
