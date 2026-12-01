import { num } from "starknet";
import { ACTIONS } from "./constants.js";

/**
 * Compatible with `@starknet-io/types-js` `WALLET_API.STRK20_ACTION` used by
 * `WalletAccountV6.strk20InvokeTransaction(...)` (starknet.js v10+).
 *
 * IMPORTANT: Literal placeholders `"OPEN"`, `"${poolAddress}"`, and `"${openNoteIds[0]}"`
 * are substituted by Ready/Xverse privacy wallets during STARK proof assembly — NEVER hex-normalize them.
 */
export type Strk20Action =
  | { type: "deposit"; token: string; amount: string }
  | { type: "withdraw"; token: string; amount: string; recipient: string }
  | { type: "transfer"; token: string; amount: string | "OPEN"; recipient: string }
  | { type: "invoke"; contract: string; calldata: string[] };

export function buildStrk20DepositEscrowActions(params: {
  veilEscrowAddress: string;
  token: string;
  amount: bigint;
  claimPubkey: string;
  clawbackPubkey: string;
  expiry: number;
  receiptCommitment?: string;
}): Strk20Action[] {
  const escrow = num.toHex(params.veilEscrowAddress);
  const token = num.toHex(params.token);
  const commitment = params.receiptCommitment ? num.toHex(params.receiptCommitment) : "0x0";

  const calldata = [
    ACTIONS.DEPOSIT_ESCROW,
    token,
    "${poolAddress}",
    "0x0",
    "0x4",
    num.toHex(params.claimPubkey),
    num.toHex(params.clawbackPubkey),
    num.toHex(BigInt(params.expiry)),
    commitment,
  ];

  return [
    { type: "withdraw", token, amount: num.toHex(params.amount), recipient: escrow },
    { type: "invoke", contract: escrow, calldata },
  ];
}

/**
 * Builds the atomic STRK20 wallet action sequence to claim a VeilEscrow link
 * directly into the recipient's shielded STRK20 balance (`OpenNoteDeposit` fill).
 *
 * Supports two verified modes:
 * - Wallet API Placeholder Mode (`recipientCommitment` supplied): 4-felt payload `[escrowId, recipientCommitment, sigR, sigS]`
 *   solving the `${openNoteIds[0]}` signing deadlock cleanly!
 * - Deterministic SDK/MCP Mode (no `recipientCommitment`): 3-felt payload `[escrowId, sigR, sigS]` signed over known `noteId`.
 */
export function buildStrk20ClaimToPoolActions(params: {
  veilEscrowAddress: string;
  token: string;
  recipientAddress: string;
  escrowId: string;
  sigR: string;
  sigS: string;
  recipientCommitment?: string;
}): Strk20Action[] {
  const escrow = num.toHex(params.veilEscrowAddress);
  const token = num.toHex(params.token);

  const calldata = params.recipientCommitment
    ? [
        ACTIONS.CLAIM_TO_POOL,
        token,
        "${poolAddress}",
        "${openNoteIds[0]}",
        "0x4",
        num.toHex(params.escrowId),
        num.toHex(params.recipientCommitment),
        num.toHex(params.sigR),
        num.toHex(params.sigS),
      ]
    : [
        ACTIONS.CLAIM_TO_POOL,
        token,
        "${poolAddress}",
        "${openNoteIds[0]}",
        "0x3",
        num.toHex(params.escrowId),
        num.toHex(params.sigR),
        num.toHex(params.sigS),
      ];

  return [
    { type: "transfer", token, amount: "OPEN", recipient: num.toHex(params.recipientAddress) },
    { type: "invoke", contract: escrow, calldata },
  ];
}

export function buildStrk20FundVestingActions(params: {
  veilVestingAddress: string;
  token: string;
  totalAmount: bigint;
  senderPubkey: string;
  recipientPubkey: string;
  startTime: number;
  cliffTime: number;
  endTime: number;
  milestoneCount: number;
  isMilestoneMode: boolean;
  receiptCommitment?: string;
}): Strk20Action[] {
  const vesting = num.toHex(params.veilVestingAddress);
  const token = num.toHex(params.token);
  const commitment = params.receiptCommitment ? num.toHex(params.receiptCommitment) : "0x0";

  const calldata = [
    ACTIONS.FUND_VESTING,
    token,
    "${poolAddress}",
    "0x0",
    "0x8",
    num.toHex(params.senderPubkey),
    num.toHex(params.recipientPubkey),
    num.toHex(BigInt(params.startTime)),
    num.toHex(BigInt(params.cliffTime)),
    num.toHex(BigInt(params.endTime)),
    num.toHex(BigInt(params.milestoneCount)),
    params.isMilestoneMode ? "0x1" : "0x0",
    commitment,
  ];

  return [
    { type: "withdraw", token, amount: num.toHex(params.totalAmount), recipient: vesting },
    { type: "invoke", contract: vesting, calldata },
  ];
}
