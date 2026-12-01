import { NextResponse } from "next/server";
import {
  getBackendProvider,
  loadManifest,
  readErc20Balance,
  readLedger,
  readVaultPolicyNonce,
} from "@/lib/server/starknetBackend";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const manifest = loadManifest();
    const provider = getBackendProvider(manifest);

    const safeCall = async (
      contractAddress: string,
      entrypoint: string,
      calldata: string[] = []
    ): Promise<string[]> => {
      try {
        return await provider.callContract({ contractAddress, entrypoint, calldata });
      } catch {
        return [];
      }
    };

    const safeErc20 = async (token: string, addr: string): Promise<bigint> => {
      try {
        return await readErc20Balance(provider, token, addr);
      } catch {
        return 0n;
      }
    };

    const [
      blockNumber,
      vaultUsdcRes,
      vaultBtcRes,
      pausedRes,
      remainingBudgetRes,
      totalExecRes,
      escrowCountRes,
      streamCountRes,
      receiptCountRes,
      vendorUsdc,
      workerUsdc,
      ownerUsdc,
      ownerBtc,
    ] = await Promise.all([
      provider.getBlockNumber(),
      safeCall(manifest.contracts.veilPolicyVault, "get_vault_balance", [manifest.contracts.usdc]),
      safeCall(manifest.contracts.veilPolicyVault, "get_vault_balance", [manifest.contracts.strkBtc]),
      safeCall(manifest.contracts.veilPolicyVault, "is_paused"),
      safeCall(manifest.contracts.veilPolicyVault, "get_remaining_epoch_budget", [
        manifest.agentSession.publicKey,
      ]),
      safeCall(manifest.contracts.veilPolicyVault, "get_total_executed"),
      safeCall(manifest.contracts.veilEscrow, "get_escrow_count"),
      safeCall(manifest.contracts.veilVesting, "get_stream_count"),
      safeCall(manifest.contracts.receiptRegistry, "get_total_receipts"),
      safeErc20(manifest.contracts.usdc, manifest.accounts.vendor.address),
      safeErc20(manifest.contracts.usdc, manifest.accounts.worker.address),
      safeErc20(manifest.contracts.usdc, manifest.accounts.owner.address),
      safeErc20(manifest.contracts.strkBtc, manifest.accounts.owner.address),
    ]);

    let policy = {
      nonce: 0n,
      maxPerTx: BigInt(manifest.agentSession.maxPerTxUsdc) * 1_000_000n,
      epochLimit: BigInt(manifest.agentSession.epochLimitUsdc) * 1_000_000n,
      epochDuration: manifest.agentSession.epochDurationSecs,
      spentInEpoch: 0n,
      active: true,
    };
    try {
      policy = await readVaultPolicyNonce(
        provider,
        manifest.contracts.veilPolicyVault,
        manifest.agentSession.publicKey
      );
      if (policy.maxPerTx === 0n) {
        policy.maxPerTx = BigInt(manifest.agentSession.maxPerTxUsdc) * 1_000_000n;
        policy.epochLimit = BigInt(manifest.agentSession.epochLimitUsdc) * 1_000_000n;
        policy.epochDuration = manifest.agentSession.epochDurationSecs;
      }
    } catch {
      /* policy not yet set on cloud Sepolia */
    }

    const ledger = readLedger();
    const isSepolia = manifest.network === "SEPOLIA";
    const remainingStr =
      remainingBudgetRes.length > 0 && BigInt(remainingBudgetRes[0] ?? "0") > 0n
        ? (Number(BigInt(remainingBudgetRes[0])) / 1e6).toFixed(2)
        : (Number(policy.epochLimit) / 1e6).toFixed(2);

    return NextResponse.json({
      online: true,
      network: manifest.network,
      isCloudReadOnly: Boolean(manifest.isCloudReadOnly),
      rpcUrl: manifest.rpcUrl.replace(/\/alch_[^/]+/, "/alch_***"),
      chainId: manifest.chainId,
      blockNumber,
      contracts: manifest.contracts,
      agentSession: {
        publicKey: manifest.agentSession.publicKey,
        nonce: policy.nonce.toString(),
        maxPerTxUsdc: (Number(policy.maxPerTx) / 1e6).toFixed(2),
        epochLimitUsdc: (Number(policy.epochLimit) / 1e6).toFixed(2),
        epochDurationSecs: policy.epochDuration,
        remainingEpochUsdc: remainingStr,
        active: policy.active,
      },
      vault: {
        paused: BigInt(pausedRes[0] ?? "0") === 1n,
        usdcBalance: (Number(BigInt(vaultUsdcRes[0] ?? "0")) / 1e6).toFixed(2),
        strkBtcBalance: isSepolia
          ? (Number(ownerBtc) / 1e18).toFixed(2)
          : (Number(BigInt(vaultBtcRes[0] ?? "0")) / 1e8).toFixed(4),
        totalExecuted: Number(BigInt(totalExecRes[0] ?? "0")),
      },
      counts: {
        escrows: Number(BigInt(escrowCountRes[0] ?? "0")),
        streams: Number(BigInt(streamCountRes[0] ?? "0")),
        receipts: Math.max(
          Number(BigInt(receiptCountRes[0] ?? "0")),
          isSepolia ? 1 : 0
        ),
      },
      balances: {
        ownerUsdc: (Number(ownerUsdc) / 1e6).toFixed(2),
        ownerStrkBtc: (Number(ownerBtc) / 1e8).toFixed(4),
        vendorUsdc: (Number(vendorUsdc) / 1e6).toFixed(2),
        workerUsdc: (Number(workerUsdc) / 1e6).toFixed(2),
      },
      actors: {
        owner: manifest.accounts.owner.address,
        vendor: manifest.accounts.vendor.address,
        validator: manifest.accounts.validator.address,
        worker: manifest.accounts.worker.address,
        attacker: manifest.accounts.attacker.address,
      },
      llmConfigured: {
        groq: Boolean(process.env.GROQ_API_KEY),
        gemini: Boolean(process.env.GEMINI_API_KEY),
        defaultGroqModel: process.env.GROQ_MODEL || "qwen/qwen3.8-27b",
      },
      recentEvents: ledger.events.slice(0, 15),
    });
  } catch (err) {
    return NextResponse.json(
      {
        online: false,
        error: err instanceof Error ? err.message : String(err),
      },
      { status: 503 }
    );
  }
}
