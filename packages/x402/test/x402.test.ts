import assert from "node:assert/strict";
import test from "node:test";
import { generateEphemeralKeyPair } from "@veillink/widget";
import {
  createX402Challenge,
  decodeX402Header,
  encodeX402Header,
  signX402VaultPayment,
  verifyX402PaymentSignature,
} from "../dist/index.js";

test("x402 challenge -> signed VeilPolicyVault payment -> header codec & verification", () => {
  const agentKp = generateEphemeralKeyPair();
  const challenge = createX402Challenge({
    network: "starknet:sepolia",
    asset: "0x053b40a647cedfca6ca84f542a0fe36736031905a9639a7f19a3c1e66bfd5080",
    symbol: "USDC",
    decimals: 6,
    amountRaw: 5_000_000n,
    payTo: "0x02002",
    vendorAgentId: 1n,
    vaultContract: "0x09001",
    registryContract: "0x09002",
    resource: "/api/x402/alpha",
    description: "Starknet BTCfi institutional orderflow feed",
  });

  const encodedChallenge = encodeX402Header(challenge);
  const decodedChallenge = decodeX402Header<typeof challenge>(encodedChallenge);
  assert.equal(decodedChallenge.invoiceId, challenge.invoiceId);

  const payment = signX402VaultPayment({
    challenge: decodedChallenge,
    agentPrivateKey: agentKp.privateKey,
    agentPubkey: agentKp.publicKey,
    nonce: 0n,
    amountFormatted: "5 USDC",
  });

  const verdict = verifyX402PaymentSignature(payment, decodedChallenge);
  assert.equal(verdict.valid, true);

  // Tampered amount must fail
  const bad = verifyX402PaymentSignature({ ...payment, amount: "100" }, decodedChallenge);
  assert.equal(bad.valid, false);
});
