import { ec, hash, num, shortString } from "starknet";
import { DOMAINS } from "./constants.js";

export interface EphemeralKeyPair {
  privateKey: string;
  publicKey: string;
}

export interface StarkSignature {
  r: string;
  s: string;
  messageHash: string;
}

export interface ClaimLinkPayload {
  v: 1;
  network: "DEVNET" | "SEPOLIA" | "MAINNET";
  escrowContract: string;
  escrowId: string;
  claimSecret: string;
  token: string;
  symbol: string;
  decimals: number;
  amount: string;
  expiry: number;
  invoiceId?: string;
  receiptCommitment?: string;
  fundedViaStrk20?: boolean;
  validationGated?: boolean;
  expectedValidator?: string;
  workerAgentId?: string;
  minValidationScore?: number;
}

function splitU256(val: bigint): [bigint, bigint] {
  const mask = (1n << 128n) - 1n;
  return [val & mask, val >> 128n];
}

export function generateEphemeralKeyPair(): EphemeralKeyPair {
  const privBytes = ec.starkCurve.utils.randomPrivateKey();
  const privateKey = num.toHex(
    BigInt("0x" + Array.from(privBytes, (b) => b.toString(16).padStart(2, "0")).join(""))
  );
  const publicKey = num.toHex(ec.starkCurve.getStarkKey(privateKey));
  return { privateKey, publicKey };
}

export function derivePublicKey(privateKey: string): string {
  return num.toHex(ec.starkCurve.getStarkKey(privateKey));
}

function toFixedHex64(val: string | bigint): string {
  return BigInt(val).toString(16).padStart(64, "0");
}

/**
 * Verifies a Stark-curve ECDSA signature `(r, s)` over `messageHash` against a Starknet X-only `publicKey`,
 * matching Cairo's `core::ecdsa::check_ecdsa_signature` semantics (checking both Y-parities).
 */
export function verifyStarkSignature(
  r: string | bigint,
  s: string | bigint,
  messageHash: string | bigint,
  publicKey: string | bigint
): boolean {
  try {
    const sig = new ec.starkCurve.Signature(BigInt(r), BigInt(s));
    const msgHex = toFixedHex64(messageHash);
    const xHex = toFixedHex64(publicKey);
    return (
      ec.starkCurve.verify(sig, msgHex, `02${xHex}`) ||
      ec.starkCurve.verify(sig, msgHex, `03${xHex}`)
    );
  } catch {
    return false;
  }
}

export function computeEscrowId(
  escrowContract: string,
  token: string,
  amount: bigint,
  claimPubkey: string,
  nonce: bigint
): string {
  return num.toHex(
    hash.computePoseidonHashOnElements([escrowContract, token, amount, claimPubkey, nonce])
  );
}

export function signEscrowPublicClaim(params: {
  privateKey: string;
  escrowId: string;
  recipient: string;
  escrowContract: string;
  chainId: string;
}): StarkSignature {
  const messageHash = num.toHex(
    hash.computePoseidonHashOnElements([
      DOMAINS.ESCROW_CLAIM,
      params.escrowId,
      params.recipient,
      params.escrowContract,
      params.chainId,
    ])
  );
  const sig = ec.starkCurve.sign(messageHash, params.privateKey);
  return { r: num.toHex(sig.r), s: num.toHex(sig.s), messageHash };
}

export function signEscrowPoolClaim(params: {
  privateKey: string;
  escrowId: string;
  noteId: string;
  escrowContract: string;
  chainId: string;
}): StarkSignature {
  const messageHash = num.toHex(
    hash.computePoseidonHashOnElements([
      DOMAINS.ESCROW_CLAIM_POOL,
      params.escrowId,
      params.noteId,
      params.escrowContract,
      params.chainId,
    ])
  );
  const sig = ec.starkCurve.sign(messageHash, params.privateKey);
  return { r: num.toHex(sig.r), s: num.toHex(sig.s), messageHash };
}

/**
 * Mode B Wallet API placeholder signature (solves `${openNoteIds[0]}` signing deadlock).
 */
export function signWalletPoolClaim(params: {
  privateKey: string;
  escrowId: string;
  recipientCommitment: string;
  escrowContract: string;
  chainId: string;
}): StarkSignature {
  const messageHash = num.toHex(
    hash.computePoseidonHashOnElements([
      DOMAINS.ESCROW_CLAIM_WALLET,
      params.escrowId,
      params.recipientCommitment,
      params.escrowContract,
      params.chainId,
    ])
  );
  const sig = ec.starkCurve.sign(messageHash, params.privateKey);
  return { r: num.toHex(sig.r), s: num.toHex(sig.s), messageHash };
}

export function signValidatedEscrowClaim(params: {
  privateKey: string;
  escrowId: string;
  requestHash: bigint;
  recipient: string;
  escrowContract: string;
  chainId: string;
}): StarkSignature {
  const [reqLow, reqHigh] = splitU256(params.requestHash);
  const messageHash = num.toHex(
    hash.computePoseidonHashOnElements([
      DOMAINS.ESCROW_CLAIM_VALIDATED,
      params.escrowId,
      reqLow,
      reqHigh,
      params.recipient,
      params.escrowContract,
      params.chainId,
    ])
  );
  const sig = ec.starkCurve.sign(messageHash, params.privateKey);
  return { r: num.toHex(sig.r), s: num.toHex(sig.s), messageHash };
}

export function signVaultTransferIntent(params: {
  privateKey: string;
  agentPubkey: string;
  nonce: bigint;
  token: string;
  recipient: string;
  recipientAgentId: bigint;
  amount: bigint;
  deadline: number;
  receiptCommitment: string;
  vaultContract: string;
  chainId: string;
}): StarkSignature {
  const [idLow, idHigh] = splitU256(params.recipientAgentId);
  const messageHash = num.toHex(
    hash.computePoseidonHashOnElements([
      DOMAINS.VAULT_TRANSFER_INTENT,
      params.agentPubkey,
      params.nonce,
      params.token,
      params.recipient,
      idLow,
      idHigh,
      params.amount,
      BigInt(params.deadline),
      params.receiptCommitment,
      params.vaultContract,
      params.chainId,
    ])
  );
  const sig = ec.starkCurve.sign(messageHash, params.privateKey);
  return { r: num.toHex(sig.r), s: num.toHex(sig.s), messageHash };
}

export function signVaultEscrowIntent(params: {
  privateKey: string;
  agentPubkey: string;
  nonce: bigint;
  veilEscrow: string;
  token: string;
  amount: bigint;
  claimPubkey: string;
  expectedValidator: string;
  workerAgentId: bigint;
  minValidationScore: number;
  deadline: number;
  vaultContract: string;
  chainId: string;
}): StarkSignature {
  const [idLow, idHigh] = splitU256(params.workerAgentId);
  const messageHash = num.toHex(
    hash.computePoseidonHashOnElements([
      DOMAINS.VAULT_ESCROW_INTENT,
      params.agentPubkey,
      params.nonce,
      params.veilEscrow,
      params.token,
      params.amount,
      params.claimPubkey,
      params.expectedValidator,
      idLow,
      idHigh,
      BigInt(params.minValidationScore),
      BigInt(params.deadline),
      params.vaultContract,
      params.chainId,
    ])
  );
  const sig = ec.starkCurve.sign(messageHash, params.privateKey);
  return { r: num.toHex(sig.r), s: num.toHex(sig.s), messageHash };
}

export function signEscrowClawback(params: {
  privateKey: string;
  escrowId: string;
  refundRecipient: string;
  escrowContract: string;
  chainId: string;
}): StarkSignature {
  const messageHash = num.toHex(
    hash.computePoseidonHashOnElements([
      DOMAINS.ESCROW_CLAWBACK,
      params.escrowId,
      params.refundRecipient,
      params.escrowContract,
      params.chainId,
    ])
  );
  const sig = ec.starkCurve.sign(messageHash, params.privateKey);
  return { r: num.toHex(sig.r), s: num.toHex(sig.s), messageHash };
}

export function signVestingPublicClaim(params: {
  privateKey: string;
  streamId: string;
  claimNonce: bigint;
  recipient: string;
  vestingContract: string;
  chainId: string;
}): StarkSignature {
  const messageHash = num.toHex(
    hash.computePoseidonHashOnElements([
      DOMAINS.VESTING_CLAIM,
      params.streamId,
      params.claimNonce,
      params.recipient,
      params.vestingContract,
      params.chainId,
    ])
  );
  const sig = ec.starkCurve.sign(messageHash, params.privateKey);
  return { r: num.toHex(sig.r), s: num.toHex(sig.s), messageHash };
}

export function signMilestoneApproval(params: {
  privateKey: string;
  streamId: string;
  newApprovedCount: number;
  vestingContract: string;
  chainId: string;
}): StarkSignature {
  const messageHash = num.toHex(
    hash.computePoseidonHashOnElements([
      DOMAINS.VESTING_APPROVE,
      params.streamId,
      BigInt(params.newApprovedCount),
      params.vestingContract,
      params.chainId,
    ])
  );
  const sig = ec.starkCurve.sign(messageHash, params.privateKey);
  return { r: num.toHex(sig.r), s: num.toHex(sig.s), messageHash };
}

export function stringToFelt(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "0x0";
  if (trimmed.length <= 31 && /^[\x20-\x7E]+$/.test(trimmed)) {
    return num.toHex(shortString.encodeShortString(trimmed));
  }
  const bytes = new TextEncoder().encode(trimmed);
  const chunks: bigint[] = [];
  for (let i = 0; i < bytes.length; i += 31) {
    let val = 0n;
    for (let j = i; j < Math.min(i + 31, bytes.length); j++) {
      val = (val << 8n) | BigInt(bytes[j]);
    }
    chunks.push(val);
  }
  return num.toHex(hash.computePoseidonHashOnElements(chunks));
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  const b64 = typeof btoa === "function" ? btoa(binary) : Buffer.from(bytes).toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(b64url: string): string {
  const b64 = b64url
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(b64url.length / 4) * 4, "=");
  if (typeof atob === "function") {
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(b64, "base64").toString("utf8");
}

export function encodeClaimLink(baseUrl: string, payload: ClaimLinkPayload): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const encoded = toBase64Url(JSON.stringify(payload));
  return `${cleanBase}/claim#vl=${encoded}`;
}

export function decodeClaimLink(hashOrUrl: string): ClaimLinkPayload | null {
  try {
    const hashIdx = hashOrUrl.indexOf("#");
    const fragment = hashIdx >= 0 ? hashOrUrl.slice(hashIdx + 1) : hashOrUrl;
    const match = fragment.match(/(?:^|&)vl=([A-Za-z0-9\-_]+)/);
    if (!match) return null;
    const parsed = JSON.parse(fromBase64Url(match[1])) as ClaimLinkPayload;
    if (parsed.v !== 1 || !parsed.escrowId || !parsed.claimSecret) return null;
    return parsed;
  } catch {
    return null;
  }
}
