import assert from "node:assert/strict";
import test from "node:test";
import {
  buildStrk20ClaimToPoolActions,
  buildStrk20DepositEscrowActions,
  computeEscrowId,
  createSelectiveDisclosureReceipt,
  decodeClaimLink,
  encodeClaimLink,
  generateEphemeralKeyPair,
  signEscrowPublicClaim,
  STARKNET_CHAIN_IDS,
  SUPPORTED_TOKENS,
  verifyReceiptLocal,
  verifyStarkSignature,
} from "../dist/index.js";

test("ephemeral keypair + claim link encode/decode roundtrip keeps secret in #fragment", () => {
  const claimKp = generateEphemeralKeyPair();
  const escrowContract = "0x0123456789abcdef";
  const amount = 5_000_000n; // 0.05 strkBTC
  const escrowId = computeEscrowId(
    escrowContract,
    SUPPORTED_TOKENS.strkBTC.sepoliaAddress,
    amount,
    claimKp.publicKey,
    1n
  );

  const link = encodeClaimLink("https://veillink.app", {
    v: 1,
    network: "SEPOLIA",
    escrowContract,
    escrowId,
    claimSecret: claimKp.privateKey,
    token: SUPPORTED_TOKENS.strkBTC.sepoliaAddress,
    symbol: "strkBTC",
    decimals: 8,
    amount: amount.toString(),
    expiry: 1_800_000_000,
    invoiceId: "INV-2026-1042",
    fundedViaStrk20: true,
  });

  assert.ok(link.startsWith("https://veillink.app/claim#vl="));
  const decoded = decodeClaimLink(link);
  assert.ok(decoded);
  assert.equal(decoded.escrowId, escrowId);
  assert.equal(decoded.claimSecret, claimKp.privateKey);
  assert.equal(decoded.symbol, "strkBTC");

  // Sign bound strictly to recipient address and verify Stark curve ECDSA signature
  const recipient = "0x0beef00001";
  const sig = signEscrowPublicClaim({
    privateKey: decoded.claimSecret,
    escrowId: decoded.escrowId,
    recipient,
    escrowContract,
    chainId: STARKNET_CHAIN_IDS.SEPOLIA,
  });

  const valid = verifyStarkSignature(sig.r, sig.s, sig.messageHash, claimKp.publicKey);
  assert.equal(valid, true);

  // Verify front-run attempt (different recipient hash) is cryptographically rejected
  const attackerSig = signEscrowPublicClaim({
    privateKey: decoded.claimSecret,
    escrowId: decoded.escrowId,
    recipient: "0x0666dead",
    escrowContract,
    chainId: STARKNET_CHAIN_IDS.SEPOLIA,
  });
  const frontRunValid = verifyStarkSignature(
    sig.r,
    sig.s,
    attackerSig.messageHash,
    claimKp.publicKey
  );
  assert.equal(frontRunValid, false);
});

test("selective-disclosure audit receipt verifies valid preimage and rejects tampered amount", () => {
  const receipt = createSelectiveDisclosureReceipt({
    network: "SEPOLIA",
    registryContract: "0x0456",
    escrowOrStreamId: "0x0789",
    invoiceId: "INV-2026-1042",
    token: SUPPORTED_TOKENS.USDC.sepoliaAddress,
    symbol: "USDC",
    decimals: 6,
    amountRaw: 2_500_000_000n,
    amountFormatted: "2500.00 USDC",
    memo: "Starknet Q4 Design Audit",
  });

  const ok = verifyReceiptLocal(receipt);
  assert.equal(ok.localHashValid, true);

  const tampered = { ...receipt, amountRaw: "9999000000" };
  const bad = verifyReceiptLocal(tampered);
  assert.equal(bad.localHashValid, false);
});

test("STRK20 action builders preserve literal wallet placeholders", () => {
  const depositActions = buildStrk20DepositEscrowActions({
    veilEscrowAddress: "0x0111",
    token: SUPPORTED_TOKENS.strkBTC.sepoliaAddress,
    amount: 5_000_000n,
    claimPubkey: "0x0222",
    clawbackPubkey: "0x0333",
    expiry: 1_800_000_000,
    receiptCommitment: "0x0444",
  });

  assert.equal(depositActions.length, 2);
  assert.equal(depositActions[1].type, "invoke");
  if (depositActions[1].type === "invoke") {
    assert.equal(depositActions[1].calldata[2], "${poolAddress}");
  }

  const claimActions = buildStrk20ClaimToPoolActions({
    veilEscrowAddress: "0x0111",
    token: SUPPORTED_TOKENS.strkBTC.sepoliaAddress,
    recipientAddress: "0x0999",
    escrowId: "0x0555",
    sigR: "0x0666",
    sigS: "0x0777",
  });
  assert.equal(claimActions[0].type, "transfer");
  if (claimActions[0].type === "transfer") {
    assert.equal(claimActions[0].amount, "OPEN");
  }
  if (claimActions[1].type === "invoke") {
    assert.equal(claimActions[1].calldata[3], "${openNoteIds[0]}");
  }
});
