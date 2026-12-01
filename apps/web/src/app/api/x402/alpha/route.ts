import { NextRequest, NextResponse } from "next/server";
import { num } from "starknet";
import {
  createX402Challenge,
  decodeX402Header,
  encodeX402Header,
  verifyX402PaymentSignature,
  type X402PaymentResponseHeader,
  type X402PaymentSignatureHeader,
} from "@veillink/x402";
import {
  appendLedgerEvent,
  getAccount,
  getBackendProvider,
  loadManifest,
  readLedger,
  writeLedger,
} from "@/lib/server/starknetBackend";

export const dynamic = "force-dynamic";

/**
 * Real HTTP 402 (x402 v2) Protected Starknet BTCfi Alpha Feed.
 * - Without `PAYMENT-SIGNATURE`: returns HTTP 402 + `PAYMENT-REQUIRED` header.
 * - With valid `PAYMENT-SIGNATURE`: settles on-chain via `VeilPolicyVault.execute_authorized_transfer`,
 *   anchors Poseidon receipt in `ReceiptRegistry`, and returns HTTP 200 + `PAYMENT-RESPONSE`.
 */
export async function POST(req: NextRequest) {
  try {
    const manifest = loadManifest();
    const priceRaw = 5_000_000n; // 5.00 USDC fixed denomination tier

    const challenge = createX402Challenge({
      network: manifest.network === "MAINNET" ? "starknet:mainnet" : manifest.network === "SEPOLIA" ? "starknet:sepolia" : "starknet:devnet",
      asset: manifest.contracts.usdc,
      symbol: "USDC",
      decimals: 6,
      amountRaw: priceRaw,
      payTo: manifest.accounts.vendor.address,
      vendorAgentId: BigInt(manifest.accounts.vendor.agentId),
      vaultContract: manifest.contracts.veilPolicyVault,
      registryContract: manifest.contracts.receiptRegistry,
      resource: "/api/x402/alpha",
      description: "Live Starknet BTCfi & strkBTC liquidity orderflow feed",
    });

    const sigHeader = req.headers.get("payment-signature");
    if (!sigHeader) {
      return NextResponse.json(
        {
          error: "Payment Required (x402 v2)",
          challenge,
        },
        {
          status: 402,
          headers: {
            "PAYMENT-REQUIRED": encodeX402Header(challenge),
          },
        }
      );
    }

    const payment = decodeX402Header<X402PaymentSignatureHeader>(sigHeader);
    const check = verifyX402PaymentSignature(payment, challenge);
    if (!check.valid) {
      return NextResponse.json({ error: check.reason }, { status: 402 });
    }

    // Settle on-chain via VeilPolicyVault.execute_authorized_transfer (relayed by facilitator/vendor!)
    const provider = getBackendProvider(manifest);
    const facilitator = getAccount("vendor", manifest);
    const tx = await facilitator.execute([
      {
        contractAddress: manifest.contracts.veilPolicyVault,
        entrypoint: "execute_authorized_transfer",
        calldata: [
          payment.agentPubkey,
          manifest.contracts.usdc,
          manifest.accounts.vendor.address,
          num.toHex(BigInt(manifest.accounts.vendor.agentId)),
          "0x0",
          num.toHex(BigInt(payment.amount)),
          num.toHex(BigInt(payment.deadline)),
          payment.receipt.commitment,
          payment.sigR,
          payment.sigS,
        ],
      },
    ]);
    await provider.waitForTransaction(tx.transaction_hash);
    const blockNumber = await provider.getBlockNumber();

    const receiptWithTx = { ...payment.receipt, txHash: tx.transaction_hash };
    const ledger = readLedger();
    ledger.receipts.unshift(receiptWithTx as unknown as Record<string, unknown>);
    writeLedger(ledger);

    appendLedgerEvent({
      type: "X402_SETTLED",
      txHash: tx.transaction_hash,
      status: "CONFIRMED",
      summary: `HTTP 402 settled on-chain ($5.00 USDC) + Receipt anchored at Block #${blockNumber}`,
      details: {
        resource: "/api/x402/alpha",
        commitment: payment.receipt.commitment,
        blockNumber,
      },
    });

    const paymentResponse: X402PaymentResponseHeader = {
      settled: true,
      network: challenge.network,
      txHash: tx.transaction_hash,
      receiptCommitment: payment.receipt.commitment,
      blockNumber,
    };

    return NextResponse.json(
      {
        unlocked: true,
        txHash: tx.transaction_hash,
        blockNumber,
        receipt: receiptWithTx,
        alphaData: {
          timestamp: new Date().toISOString(),
          starknetBtcFiSignals: [
            { pool: "Ekubo strkBTC/USDC", netFlow24h: "+42.8 strkBTC", skew: "Bullish" },
            { pool: "Vesu strkBTC Borrow Rate", apr: "1.84%", utilization: "68.2%" },
            { pool: "Endur xstrkBTC Staking", yield: "4.62% STRK", tvlDelta: "+6.4%" },
          ],
        },
      },
      {
        status: 200,
        headers: {
          "PAYMENT-RESPONSE": encodeX402Header(paymentResponse),
        },
      }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 400 }
    );
  }
}
