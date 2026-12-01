import { NextRequest, NextResponse } from "next/server";
import { num } from "starknet";
import {
  ACTIONS,
  createSelectiveDisclosureReceipt,
  encodeClaimLink,
  generateEphemeralKeyPair,
  signEscrowPublicClaim,
  STARKNET_CHAIN_IDS,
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
  return NextResponse.json({ links: ledger.links, receipts: ledger.receipts });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action: "create" | "claim";
      symbol?: TokenConfig["symbol"];
      amountRaw?: string;
      amountFormatted?: string;
      fundingMode?: "STRK20" | "PUBLIC";
      expirySecs?: number;
      invoiceId?: string;
      memo?: string;
      attachReceipt?: boolean;
      origin?: string;
      // claim fields
      escrowId?: string;
      claimSecret?: string;
      recipient?: string;
      simulateFrontRun?: boolean;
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
      const amountRaw = BigInt(body.amountRaw || (symbol === "strkBTC" ? "5000000" : "25000000"));
      const amountFormatted = body.amountFormatted || `${Number(amountRaw) / 10 ** decimals} ${symbol}`;
      const expiry = now + (body.expirySecs ?? 7 * 86_400);
      const claimKp = generateEphemeralKeyPair();
      const clawbackKp = generateEphemeralKeyPair();

      const receipt =
        body.attachReceipt !== false && body.invoiceId
          ? createSelectiveDisclosureReceipt({
              network: "DEVNET",
              registryContract: manifest.contracts.receiptRegistry,
              escrowOrStreamId: "pending",
              invoiceId: body.invoiceId,
              token: tokenAddr,
              symbol,
              decimals,
              amountRaw,
              amountFormatted,
              memo: body.memo || "VeilLink Settlement",
            })
          : undefined;

      const commitment = receipt?.commitment ?? "0x0";
      let txHash: string;

      if (body.fundingMode === "STRK20") {
        // Real on-chain STRK20 PrivacyPool -> VeilEscrow.privacy_invoke(DEPOSIT_ESCROW)
        const tx = await owner.execute([
          {
            contractAddress: manifest.contracts.privacyPool,
            entrypoint: "execute_strk20_invoke",
            calldata: [
              manifest.contracts.veilEscrow,
              ACTIONS.DEPOSIT_ESCROW,
              tokenAddr,
              num.toHex(amountRaw),
              "0x0",
              "0x4",
              claimKp.publicKey,
              clawbackKp.publicKey,
              num.toHex(BigInt(expiry)),
              commitment,
            ],
          },
        ]);
        txHash = tx.transaction_hash;
      } else {
        const tx = await owner.execute([
          {
            contractAddress: tokenAddr,
            entrypoint: "approve",
            calldata: [manifest.contracts.veilEscrow, num.toHex(amountRaw), "0x0"],
          },
          {
            contractAddress: manifest.contracts.veilEscrow,
            entrypoint: "create_escrow_public",
            calldata: [
              tokenAddr,
              num.toHex(amountRaw),
              claimKp.publicKey,
              clawbackKp.publicKey,
              num.toHex(BigInt(expiry)),
              commitment,
            ],
          },
        ]);
        txHash = tx.transaction_hash;
      }

      const txReceipt = await provider.waitForTransaction(txHash);
      const escrowId = extractEventKeyFromReceipt(
        txReceipt,
        manifest.contracts.veilEscrow,
        "EscrowCreated"
      );
      if (!escrowId) {
        throw new Error("EscrowCreated event not found in confirmed transaction receipt.");
      }

      const finalizedReceipt = receipt
        ? { ...receipt, escrowOrStreamId: escrowId, txHash }
        : undefined;

      const linkUrl = encodeClaimLink(body.origin || "http://localhost:3000", {
        v: 1,
        network: "DEVNET",
        escrowContract: manifest.contracts.veilEscrow,
        escrowId,
        claimSecret: claimKp.privateKey,
        token: tokenAddr,
        symbol,
        decimals,
        amount: amountRaw.toString(),
        expiry,
        invoiceId: finalizedReceipt?.invoiceId,
        receiptCommitment: finalizedReceipt?.commitment,
        fundedViaStrk20: body.fundingMode === "STRK20",
      });

      const ledger = readLedger();
      ledger.links.unshift({
        escrowId,
        linkUrl,
        symbol,
        decimals,
        amountRaw: amountRaw.toString(),
        txHash,
        status: "ACTIVE",
        fundedViaStrk20: body.fundingMode === "STRK20",
        receipt: finalizedReceipt as unknown as Record<string, unknown>,
        createdAt: new Date().toISOString(),
      });
      if (finalizedReceipt) {
        ledger.receipts.unshift(finalizedReceipt as unknown as Record<string, unknown>);
      }
      writeLedger(ledger);

      appendLedgerEvent({
        type: "ESCROW_CREATED",
        txHash,
        status: "CONFIRMED",
        summary: `Locked ${amountFormatted} in VeilEscrow (${body.fundingMode === "STRK20" ? "STRK20 Pool" : "Public ERC-20"})`,
        details: { escrowId, symbol, amountFormatted },
      });

      return NextResponse.json({
        ok: true,
        escrowId,
        linkUrl,
        claimPubkey: claimKp.publicKey,
        clawbackSecret: clawbackKp.privateKey,
        txHash,
        receipt: finalizedReceipt,
      });
    }

    if (body.action === "claim") {
      if (!body.escrowId || !body.claimSecret || !body.recipient) {
        return NextResponse.json(
          { error: "escrowId, claimSecret, and recipient are required." },
          { status: 400 }
        );
      }

      const honestSig = signEscrowPublicClaim({
        privateKey: body.claimSecret,
        escrowId: body.escrowId,
        recipient: body.recipient,
        escrowContract: manifest.contracts.veilEscrow,
        chainId: manifest.chainId || STARKNET_CHAIN_IDS.DEVNET,
      });

      const relayer = getAccount("vendor", manifest); // Relayed by third-party paymaster account!
      const targetRecipient = body.simulateFrontRun
        ? manifest.accounts.attacker.address
        : body.recipient;

      try {
        const tx = await relayer.execute([
          {
            contractAddress: manifest.contracts.veilEscrow,
            entrypoint: "claim_escrow_public",
            calldata: [body.escrowId, targetRecipient, honestSig.r, honestSig.s],
          },
        ]);
        await provider.waitForTransaction(tx.transaction_hash);

        const ledger = readLedger();
        const found = ledger.links.find((l) => l.escrowId === body.escrowId);
        if (found) found.status = "CLAIMED";
        writeLedger(ledger);

        appendLedgerEvent({
          type: "ESCROW_CLAIMED",
          txHash: tx.transaction_hash,
          status: "CONFIRMED",
          summary: `Gasless relayed claim settled on-chain for ${body.recipient.slice(0, 10)}…`,
          details: { escrowId: body.escrowId, recipient: body.recipient },
        });

        return NextResponse.json({
          ok: true,
          txHash: tx.transaction_hash,
          sigR: honestSig.r,
          sigS: honestSig.s,
          msgHash: honestSig.messageHash,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (body.simulateFrontRun) {
          appendLedgerEvent({
            type: "POLICY_BLOCKED",
            status: "REVERTED_BY_CAIRO",
            summary: "Real Cairo revert: Relayer front-run attempt blocked (INVALID_SIGNATURE)",
            details: { escrowId: body.escrowId, attacker: targetRecipient, revertReason: msg.slice(0, 260) },
          });
        }
        return NextResponse.json(
          {
            ok: false,
            cairoReverted: true,
            error: msg,
            sigR: honestSig.r,
            sigS: honestSig.s,
            msgHash: honestSig.messageHash,
          },
          { status: 400 }
        );
      }
    }

    return NextResponse.json({ error: "Unknown escrow action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
