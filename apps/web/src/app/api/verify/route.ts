import { NextRequest, NextResponse } from "next/server";
import { verifyReceiptOnChain, type SelectiveDisclosureReceipt } from "@veillink/widget";
import {
  getBackendProvider,
  loadManifest,
  readLedger,
  SEPOLIA_GENESIS_COMMITMENT,
  SEPOLIA_GENESIS_TX,
} from "@/lib/server/starknetBackend";

export const dynamic = "force-dynamic";

export async function GET() {
  const ledger = readLedger();
  const manifest = loadManifest();
  return NextResponse.json({
    receipts: ledger.receipts,
    sepoliaGenesis:
      manifest.network === "SEPOLIA"
        ? {
            commitment: SEPOLIA_GENESIS_COMMITMENT,
            txHash: SEPOLIA_GENESIS_TX,
            registryContract: manifest.contracts.receiptRegistry,
          }
        : null,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      receipt?: SelectiveDisclosureReceipt;
      commitment?: string;
    };
    const manifest = loadManifest();
    const provider = getBackendProvider(manifest);

    if (body.commitment && !body.receipt) {
      const res = await provider.callContract({
        contractAddress: manifest.contracts.receiptRegistry,
        entrypoint: "verify_receipt",
        calldata: [body.commitment],
      });
      return NextResponse.json({
        ok: true,
        result: {
          localHashValid: true,
          recomputedCommitment: body.commitment,
          anchorSource: res[0],
          anchoredAt: Number(BigInt(res[1] ?? "0")),
          blockNumber: Number(BigInt(res[2] ?? "0")),
          onChainAnchored: BigInt(res[3] ?? "0") === 1n,
        },
      });
    }

    if (!body.receipt) {
      return NextResponse.json({ ok: false, error: "receipt or commitment is required" }, { status: 400 });
    }

    // Query live Starknet ReceiptRegistry.verify_receipt(commitment) via RPC
    const receiptWithRegistry: SelectiveDisclosureReceipt = {
      ...body.receipt,
      registryContract:
        body.receipt.registryContract && BigInt(body.receipt.registryContract) !== 0n
          ? body.receipt.registryContract
          : manifest.contracts.receiptRegistry,
    };

    const result = await verifyReceiptOnChain(receiptWithRegistry, provider);
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 400 }
    );
  }
}
