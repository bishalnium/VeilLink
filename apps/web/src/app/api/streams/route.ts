import { NextRequest, NextResponse } from "next/server";
import { num } from "starknet";
import {
  createSelectiveDisclosureReceipt,
  generateEphemeralKeyPair,
  signMilestoneApproval,
  signVestingPublicClaim,
  SUPPORTED_TOKENS,
  type TokenConfig,
} from "@veillink/widget";
import {
  appendLedgerEvent,
  extractEventKeyFromReceipt,
  getAccount,
  getBackendProvider,
  loadManifest,
  readLedger,
  writeLedger,
} from "@/lib/server/starknetBackend";

export const dynamic = "force-dynamic";

export async function GET() {
  const ledger = readLedger();
  return NextResponse.json({ streams: ledger.streams });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action: "create" | "approve" | "claim";
      title?: string;
      symbol?: TokenConfig["symbol"];
      amountRaw?: string;
      isMilestoneMode?: boolean;
      milestoneCount?: number;
      durationDays?: number;
      streamId?: string;
      recipient?: string;
    };

    const manifest = loadManifest();
    const provider = getBackendProvider(manifest);
    const owner = getAccount("owner", manifest);
    const block = await provider.getBlock("latest");
    const now = Number(block.timestamp || Math.floor(Date.now() / 1000));

    if (body.action === "create") {
      const symbol: TokenConfig["symbol"] = body.symbol === "strkBTC" ? "strkBTC" : "USDC";
      const tokenAddr = symbol === "strkBTC" ? manifest.contracts.strkBtc : manifest.contracts.usdc;
      const decimals = SUPPORTED_TOKENS[symbol].decimals;
      const totalAmount = BigInt(body.amountRaw || "150000000"); // 150 USDC default
      const senderKp = generateEphemeralKeyPair();
      const recipientKp = generateEphemeralKeyPair();
      const isMilestoneMode = body.isMilestoneMode !== false;
      const milestoneCount = isMilestoneMode ? Math.max(1, Math.min(20, body.milestoneCount ?? 3)) : 0;
      const startTime = now;
      const cliffTime = now;
      const endTime = now + (body.durationDays ?? 30) * 86_400;

      const receipt = createSelectiveDisclosureReceipt({
        network: "DEVNET",
        registryContract: manifest.contracts.receiptRegistry,
        escrowOrStreamId: "pending",
        invoiceId: `STREAM-${Date.now().toString().slice(-5)}`,
        token: tokenAddr,
        symbol,
        decimals,
        amountRaw: totalAmount,
        amountFormatted: `${Number(totalAmount) / 10 ** decimals} ${symbol}`,
        memo: body.title || "Confidential DAO Milestone Retainer",
      });

      const tx = await owner.execute([
        {
          contractAddress: tokenAddr,
          entrypoint: "approve",
          calldata: [manifest.contracts.veilVesting, num.toHex(totalAmount), "0x0"],
        },
        {
          contractAddress: manifest.contracts.veilVesting,
          entrypoint: "create_stream_public",
          calldata: [
            tokenAddr,
            num.toHex(totalAmount),
            senderKp.publicKey,
            recipientKp.publicKey,
            num.toHex(BigInt(startTime)),
            num.toHex(BigInt(cliffTime)),
            num.toHex(BigInt(endTime)),
            num.toHex(BigInt(milestoneCount)),
            isMilestoneMode ? "0x1" : "0x0",
            receipt.commitment,
          ],
        },
      ]);

      const txReceipt = await provider.waitForTransaction(tx.transaction_hash);
      const streamId = extractEventKeyFromReceipt(
        txReceipt,
        manifest.contracts.veilVesting,
        "StreamCreated"
      );
      if (!streamId) throw new Error("StreamCreated event missing in tx receipt.");

      const finalReceipt = { ...receipt, escrowOrStreamId: streamId, txHash: tx.transaction_hash };
      const ledger = readLedger();
      ledger.streams.unshift({
        streamId,
        title: body.title || "Confidential DAO Milestone Retainer",
        symbol,
        decimals,
        token: tokenAddr,
        totalAmount: totalAmount.toString(),
        claimedAmount: "0",
        senderSecret: senderKp.privateKey,
        senderPubkey: senderKp.publicKey,
        recipientSecret: recipientKp.privateKey,
        recipientPubkey: recipientKp.publicKey,
        isMilestoneMode,
        milestoneCount,
        approvedMilestones: 0,
        claimNonce: 0,
        cancelled: false,
        txHash: tx.transaction_hash,
        receipt: finalReceipt as unknown as Record<string, unknown>,
      });
      ledger.receipts.unshift(finalReceipt as unknown as Record<string, unknown>);
      writeLedger(ledger);

      appendLedgerEvent({
        type: "STREAM_CREATED",
        txHash: tx.transaction_hash,
        status: "CONFIRMED",
        summary: `Created ${isMilestoneMode ? `${milestoneCount}-milestone` : "linear"} confidential stream (${Number(totalAmount) / 10 ** decimals} ${symbol})`,
        details: { streamId, symbol },
      });

      return NextResponse.json({ ok: true, streamId, txHash: tx.transaction_hash });
    }

    if (body.action === "approve") {
      const ledger = readLedger();
      const s = ledger.streams.find((x) => x.streamId === body.streamId);
      if (!s) return NextResponse.json({ error: "Stream not found" }, { status: 404 });
      const nextCount = s.approvedMilestones + 1;
      const sig = signMilestoneApproval({
        privateKey: s.senderSecret,
        streamId: s.streamId,
        newApprovedCount: nextCount,
        vestingContract: manifest.contracts.veilVesting,
        chainId: manifest.chainId,
      });

      const tx = await owner.execute([
        {
          contractAddress: manifest.contracts.veilVesting,
          entrypoint: "approve_milestones",
          calldata: [s.streamId, num.toHex(BigInt(nextCount)), sig.r, sig.s],
        },
      ]);
      await provider.waitForTransaction(tx.transaction_hash);
      s.approvedMilestones = nextCount;
      writeLedger(ledger);
      return NextResponse.json({ ok: true, approvedMilestones: nextCount, txHash: tx.transaction_hash });
    }

    if (body.action === "claim") {
      const ledger = readLedger();
      const s = ledger.streams.find((x) => x.streamId === body.streamId);
      if (!s) return NextResponse.json({ error: "Stream not found" }, { status: 404 });

      const recipient = body.recipient || manifest.accounts.worker.address;
      const claimableRes = await provider.callContract({
        contractAddress: manifest.contracts.veilVesting,
        entrypoint: "get_claimable_amount",
        calldata: [s.streamId],
      });
      const claimable = BigInt(claimableRes[0] ?? "0");
      if (claimable <= 0n) {
        return NextResponse.json({ error: "No vested/approved funds claimable yet." }, { status: 400 });
      }

      const sig = signVestingPublicClaim({
        privateKey: s.recipientSecret,
        streamId: s.streamId,
        claimNonce: BigInt(s.claimNonce),
        recipient,
        vestingContract: manifest.contracts.veilVesting,
        chainId: manifest.chainId,
      });

      const tx = await owner.execute([
        {
          contractAddress: manifest.contracts.veilVesting,
          entrypoint: "claim_vested_public",
          calldata: [s.streamId, recipient, sig.r, sig.s],
        },
      ]);
      await provider.waitForTransaction(tx.transaction_hash);
      s.claimedAmount = (BigInt(s.claimedAmount) + claimable).toString();
      s.claimNonce += 1;
      writeLedger(ledger);
      return NextResponse.json({ ok: true, claimedRaw: claimable.toString(), txHash: tx.transaction_hash });
    }

    return NextResponse.json({ error: "Unknown stream action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
