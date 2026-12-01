import { NextRequest, NextResponse } from "next/server";
import { num } from "starknet";
import {
  appendLedgerEvent,
  getAccount,
  getBackendProvider,
  loadManifest,
} from "@/lib/server/starknetBackend";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action: "pause" | "unpause" | "update_cap" | "faucet";
      maxPerTxUsdc?: number;
      epochLimitUsdc?: number;
    };
    const manifest = loadManifest();
    const provider = getBackendProvider(manifest);
    const owner = getAccount("owner", manifest);

    if (body.action === "pause" || body.action === "unpause") {
      const paused = body.action === "pause";
      const tx = await owner.execute([
        {
          contractAddress: manifest.contracts.veilPolicyVault,
          entrypoint: "set_paused",
          calldata: [paused ? "0x1" : "0x0"],
        },
      ]);
      await provider.waitForTransaction(tx.transaction_hash);
      appendLedgerEvent({
        type: "VAULT_POLICY",
        txHash: tx.transaction_hash,
        status: "CONFIRMED",
        summary: paused
          ? "Owner triggered Emergency Kill Switch (VeilPolicyVault PAUSED)"
          : "Owner resumed VeilPolicyVault operations",
        details: { paused },
      });
      return NextResponse.json({ ok: true, txHash: tx.transaction_hash, paused });
    }

    if (body.action === "update_cap") {
      const maxTx = BigInt(Math.max(1, Math.round((body.maxPerTxUsdc ?? 50) * 1e6)));
      const epochCap = BigInt(
        Math.max(Number(maxTx), Math.round((body.epochLimitUsdc ?? 100) * 1e6))
      );
      const block = await provider.getBlock("latest");
      const now = Number(block.timestamp || Math.floor(Date.now() / 1000));
      const tx = await owner.execute([
        {
          contractAddress: manifest.contracts.veilPolicyVault,
          entrypoint: "set_agent_policy",
          calldata: [
            manifest.agentSession.publicKey,
            manifest.contracts.usdc,
            num.toHex(maxTx),
            num.toHex(epochCap),
            num.toHex(900n),
            num.toHex(BigInt(now + 30 * 86_400)),
            "0x1",
            "0x1",
          ],
        },
      ]);
      await provider.waitForTransaction(tx.transaction_hash);
      appendLedgerEvent({
        type: "VAULT_POLICY",
        txHash: tx.transaction_hash,
        status: "CONFIRMED",
        summary: `Owner updated Cairo cap: $${(Number(maxTx) / 1e6).toFixed(0)}/tx, $${(Number(epochCap) / 1e6).toFixed(0)}/15m epoch`,
        details: { maxPerTxUsdc: Number(maxTx) / 1e6, epochLimitUsdc: Number(epochCap) / 1e6 },
      });
      return NextResponse.json({ ok: true, txHash: tx.transaction_hash });
    }

    if (body.action === "faucet") {
      const usdcAmt = 5_000_000_000n; // 5,000 USDC
      const btcAmt = 100_000_000n; // 1 strkBTC
      const tx = await owner.execute([
        {
          contractAddress: manifest.contracts.usdc,
          entrypoint: "mint",
          calldata: [manifest.accounts.owner.address, num.toHex(usdcAmt), "0x0"],
        },
        {
          contractAddress: manifest.contracts.usdc,
          entrypoint: "approve",
          calldata: [manifest.contracts.veilPolicyVault, num.toHex(usdcAmt), "0x0"],
        },
        {
          contractAddress: manifest.contracts.veilPolicyVault,
          entrypoint: "deposit",
          calldata: [manifest.contracts.usdc, num.toHex(usdcAmt)],
        },
        {
          contractAddress: manifest.contracts.strkBtc,
          entrypoint: "mint",
          calldata: [manifest.accounts.owner.address, num.toHex(btcAmt), "0x0"],
        },
        {
          contractAddress: manifest.contracts.strkBtc,
          entrypoint: "approve",
          calldata: [manifest.contracts.veilPolicyVault, num.toHex(btcAmt), "0x0"],
        },
        {
          contractAddress: manifest.contracts.veilPolicyVault,
          entrypoint: "deposit",
          calldata: [manifest.contracts.strkBtc, num.toHex(btcAmt)],
        },
      ]);
      await provider.waitForTransaction(tx.transaction_hash);
      appendLedgerEvent({
        type: "VAULT_POLICY",
        txHash: tx.transaction_hash,
        status: "CONFIRMED",
        summary: "Minted & deposited +5,000 USDC & +1.0 strkBTC into VeilPolicyVault on-chain",
        details: { usdcAdded: "5000", strkBtcAdded: "1.0" },
      });
      return NextResponse.json({ ok: true, txHash: tx.transaction_hash });
    }

    return NextResponse.json({ error: "Unknown vault action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
