#!/usr/bin/env node
import * as readline from "node:readline";
import { RpcProvider, num } from "starknet";
import {
  buildStrk20DepositEscrowActions,
  CANONICAL_STARKNET_ADDRESSES,
  computeReceiptCommitment,
  createSelectiveDisclosureReceipt,
  generateEphemeralKeyPair,
  signVaultEscrowIntent,
  signVaultTransferIntent,
  STARKNET_CHAIN_IDS,
  verifyReceiptLocal,
  verifyReceiptOnChain,
} from "@veillink/widget";
import { createX402Challenge, signX402VaultPayment } from "@veillink/x402";

/**
 * VeilLink Stdio JSON-RPC 2.0 MCP Server
 * Designed with strict custody isolation: only scoped ephemeral agent session keys
 * (`VEILLINK_AGENT_SESSION_KEY`) are ever read; master DAO/owner treasury keys NEVER touch the LLM runtime.
 */

const TOOLS = [
  {
    name: "veillink_get_canonical_addresses",
    description:
      "Returns verified Starknet Sepolia and Mainnet addresses for the STRK20 Privacy Pool and canonical ERC-8004 Identity/Reputation/Validation registries.",
    inputSchema: {
      type: "object",
      properties: { network: { type: "string", enum: ["SEPOLIA", "MAINNET"] } },
      required: ["network"],
    },
  },
  {
    name: "veillink_check_policy_budget",
    description:
      "Reads live on-chain remaining epoch budget, per-tx cap, and pause status for an agent pubkey from VeilPolicyVault.",
    inputSchema: {
      type: "object",
      properties: {
        rpcUrl: { type: "string" },
        vaultAddress: { type: "string" },
        agentPubkey: { type: "string" },
      },
      required: ["rpcUrl", "vaultAddress", "agentPubkey"],
    },
  },
  {
    name: "veillink_sign_vault_transfer",
    description:
      "Signs a gasless-relayable VeilPolicyVault spend intent using the scoped agent session key (enforced on-chain by Cairo policy caps & allowlists).",
    inputSchema: {
      type: "object",
      properties: {
        network: { type: "string", enum: ["DEVNET", "SEPOLIA", "MAINNET"] },
        vaultContract: { type: "string" },
        token: { type: "string" },
        recipient: { type: "string" },
        recipientAgentId: { type: "string" },
        amountRaw: { type: "string" },
        nonce: { type: "string" },
        deadline: { type: "number" },
        receiptCommitment: { type: "string" },
      },
      required: ["network", "vaultContract", "token", "recipient", "amountRaw", "nonce"],
    },
  },
  {
    name: "veillink_sign_validated_escrow",
    description:
      "Signs a VeilPolicyVault intent to fund an ERC-8004 ValidationRegistry-gated VeilEscrow job (ERC-8183 semantics).",
    inputSchema: {
      type: "object",
      properties: {
        network: { type: "string", enum: ["DEVNET", "SEPOLIA", "MAINNET"] },
        vaultContract: { type: "string" },
        veilEscrow: { type: "string" },
        token: { type: "string" },
        amountRaw: { type: "string" },
        claimPubkey: { type: "string" },
        expectedValidator: { type: "string" },
        workerAgentId: { type: "string" },
        minValidationScore: { type: "number" },
        nonce: { type: "string" },
        deadline: { type: "number" },
      },
      required: [
        "network",
        "vaultContract",
        "veilEscrow",
        "token",
        "amountRaw",
        "claimPubkey",
        "expectedValidator",
        "workerAgentId",
        "minValidationScore",
        "nonce",
      ],
    },
  },
  {
    name: "veillink_build_strk20_deposit",
    description:
      "Builds atomic WalletAccountV6 STRK20 privacy_invoke calldata to lock strkBTC/USDC into VeilEscrow from shielded notes.",
    inputSchema: {
      type: "object",
      properties: {
        veilEscrowAddress: { type: "string" },
        token: { type: "string" },
        amountRaw: { type: "string" },
        expiry: { type: "number" },
        receiptCommitment: { type: "string" },
      },
      required: ["veilEscrowAddress", "token", "amountRaw", "expiry"],
    },
  },
  {
    name: "veillink_create_x402_payment",
    description:
      "Creates and signs a private VeilLink x402 v2 payment header + selective-disclosure audit receipt for an HTTP 402 resource.",
    inputSchema: {
      type: "object",
      properties: {
        network: { type: "string", enum: ["starknet:devnet", "starknet:sepolia", "starknet:mainnet"] },
        asset: { type: "string" },
        symbol: { type: "string" },
        decimals: { type: "number" },
        amountRaw: { type: "string" },
        payTo: { type: "string" },
        vaultContract: { type: "string" },
        registryContract: { type: "string" },
        resource: { type: "string" },
        nonce: { type: "string" },
      },
      required: [
        "network",
        "asset",
        "symbol",
        "decimals",
        "amountRaw",
        "payTo",
        "vaultContract",
        "registryContract",
        "resource",
      ],
    },
  },
  {
    name: "veillink_create_audit_receipt",
    description:
      "Generates a selective-disclosure Poseidon audit receipt (JSON + commitment) matching ReceiptRegistry.cairo.",
    inputSchema: {
      type: "object",
      properties: {
        network: { type: "string", enum: ["DEVNET", "SEPOLIA", "MAINNET"] },
        registryContract: { type: "string" },
        escrowOrStreamId: { type: "string" },
        invoiceId: { type: "string" },
        token: { type: "string" },
        symbol: { type: "string" },
        decimals: { type: "number" },
        amountRaw: { type: "string" },
        amountFormatted: { type: "string" },
        memo: { type: "string" },
      },
      required: [
        "network",
        "registryContract",
        "escrowOrStreamId",
        "invoiceId",
        "token",
        "symbol",
        "decimals",
        "amountRaw",
        "amountFormatted",
        "memo",
      ],
    },
  },
  {
    name: "veillink_verify_receipt",
    description:
      "Verifies a selective-disclosure VeilLink audit receipt locally (Poseidon recomputation) and optionally against live Starknet RPC ReceiptRegistry.",
    inputSchema: {
      type: "object",
      properties: {
        receiptJson: { type: "string" },
        rpcUrl: { type: "string" },
      },
      required: ["receiptJson"],
    },
  },
];

function getSessionKey(): { privateKey: string; publicKey: string } {
  const envKey = process.env.VEILLINK_AGENT_SESSION_KEY;
  if (envKey) {
    const kp = generateEphemeralKeyPair();
    return { privateKey: envKey, publicKey: process.env.VEILLINK_AGENT_SESSION_PUBKEY ?? kp.publicKey };
  }
  return generateEphemeralKeyPair();
}

async function handleToolCall(name: string, args: Record<string, unknown>) {
  switch (name) {
    case "veillink_get_canonical_addresses": {
      const net = args.network === "MAINNET" ? "MAINNET" : "SEPOLIA";
      return CANONICAL_STARKNET_ADDRESSES[net];
    }
    case "veillink_check_policy_budget": {
      const provider = new RpcProvider({ nodeUrl: String(args.rpcUrl) });
      const vault = String(args.vaultAddress);
      const pubkey = String(args.agentPubkey);
      const [budgetRes, pausedRes] = await Promise.all([
        provider.callContract({
          contractAddress: vault,
          entrypoint: "get_remaining_epoch_budget",
          calldata: [pubkey],
        }),
        provider.callContract({
          contractAddress: vault,
          entrypoint: "is_paused",
          calldata: [],
        }),
      ]);
      return {
        vaultAddress: vault,
        agentPubkey: pubkey,
        remainingEpochBudget: BigInt(budgetRes[0] ?? "0").toString(),
        paused: BigInt(pausedRes[0] ?? "0") === 1n,
      };
    }
    case "veillink_sign_vault_transfer": {
      const kp = getSessionKey();
      const net = (args.network as "DEVNET" | "SEPOLIA" | "MAINNET") || "SEPOLIA";
      const deadline = Number(args.deadline ?? Math.floor(Date.now() / 1000) + 300);
      const sig = signVaultTransferIntent({
        privateKey: kp.privateKey,
        agentPubkey: kp.publicKey,
        nonce: BigInt(String(args.nonce)),
        token: String(args.token),
        recipient: String(args.recipient),
        recipientAgentId: BigInt(String(args.recipientAgentId ?? "0")),
        amount: BigInt(String(args.amountRaw)),
        deadline,
        receiptCommitment: String(args.receiptCommitment ?? "0x0"),
        vaultContract: String(args.vaultContract),
        chainId: STARKNET_CHAIN_IDS[net],
      });
      return { agentPubkey: kp.publicKey, deadline, ...sig };
    }
    case "veillink_sign_validated_escrow": {
      const kp = getSessionKey();
      const net = (args.network as "DEVNET" | "SEPOLIA" | "MAINNET") || "SEPOLIA";
      const deadline = Number(args.deadline ?? Math.floor(Date.now() / 1000) + 300);
      const sig = signVaultEscrowIntent({
        privateKey: kp.privateKey,
        agentPubkey: kp.publicKey,
        nonce: BigInt(String(args.nonce)),
        veilEscrow: String(args.veilEscrow),
        token: String(args.token),
        amount: BigInt(String(args.amountRaw)),
        claimPubkey: String(args.claimPubkey),
        expectedValidator: String(args.expectedValidator),
        workerAgentId: BigInt(String(args.workerAgentId)),
        minValidationScore: Number(args.minValidationScore),
        deadline,
        vaultContract: String(args.vaultContract),
        chainId: STARKNET_CHAIN_IDS[net],
      });
      return { agentPubkey: kp.publicKey, deadline, ...sig };
    }
    case "veillink_build_strk20_deposit": {
      const claimKp = generateEphemeralKeyPair();
      const clawbackKp = generateEphemeralKeyPair();
      const actions = buildStrk20DepositEscrowActions({
        veilEscrowAddress: String(args.veilEscrowAddress),
        token: String(args.token),
        amount: BigInt(String(args.amountRaw)),
        claimPubkey: claimKp.publicKey,
        clawbackPubkey: clawbackKp.publicKey,
        expiry: Number(args.expiry),
        receiptCommitment: args.receiptCommitment ? String(args.receiptCommitment) : undefined,
      });
      return {
        actions,
        claimPubkey: claimKp.publicKey,
        clawbackPubkey: clawbackKp.publicKey,
        note: "Store ephemeral claimPrivateKey & clawbackPrivateKey strictly client-side.",
      };
    }
    case "veillink_create_x402_payment": {
      const kp = getSessionKey();
      const challenge = createX402Challenge({
        network: args.network as "starknet:devnet" | "starknet:sepolia" | "starknet:mainnet",
        asset: String(args.asset),
        symbol: String(args.symbol),
        decimals: Number(args.decimals),
        amountRaw: BigInt(String(args.amountRaw)),
        payTo: String(args.payTo),
        vaultContract: String(args.vaultContract),
        registryContract: String(args.registryContract),
        resource: String(args.resource),
        description: `MCP x402 call to ${String(args.resource)}`,
      });
      const payment = signX402VaultPayment({
        challenge,
        agentPrivateKey: kp.privateKey,
        agentPubkey: kp.publicKey,
        nonce: BigInt(String(args.nonce ?? "0")),
        amountFormatted: `${String(args.amountRaw)} raw ${String(args.symbol)}`,
      });
      return { challenge, payment };
    }
    case "veillink_create_audit_receipt": {
      return createSelectiveDisclosureReceipt({
        network: args.network as "DEVNET" | "SEPOLIA" | "MAINNET",
        registryContract: String(args.registryContract),
        escrowOrStreamId: String(args.escrowOrStreamId),
        invoiceId: String(args.invoiceId),
        token: String(args.token),
        symbol: String(args.symbol),
        decimals: Number(args.decimals),
        amountRaw: BigInt(String(args.amountRaw)),
        amountFormatted: String(args.amountFormatted),
        memo: String(args.memo),
      });
    }
    case "veillink_verify_receipt": {
      const receipt = JSON.parse(String(args.receiptJson));
      if (args.rpcUrl) {
        const provider = new RpcProvider({ nodeUrl: String(args.rpcUrl) });
        return await verifyReceiptOnChain(receipt, provider);
      }
      return {
        ...verifyReceiptLocal(receipt),
        recomputedHex: num.toHex(
          computeReceiptCommitment({
            invoiceHash: receipt.invoiceHash,
            token: receipt.token,
            amountRaw: BigInt(receipt.amountRaw),
            metadataHash: receipt.metadataHash,
            salt: receipt.salt,
          })
        ),
      };
    }
    default:
      throw new Error(`Unknown VeilLink MCP tool: ${name}`);
  }
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on("line", async (line) => {
  if (!line.trim()) return;
  let req: { jsonrpc?: string; id?: unknown; method?: string; params?: Record<string, unknown> };
  try {
    req = JSON.parse(line);
  } catch {
    return;
  }

  const send = (res: Record<string, unknown>) => {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: req.id ?? null, ...res }) + "\n");
  };

  try {
    if (req.method === "initialize") {
      send({
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "@veillink/mcp-server", version: "0.1.0" },
        },
      });
    } else if (req.method === "tools/list") {
      send({ result: { tools: TOOLS } });
    } else if (req.method === "tools/call") {
      const name = String(req.params?.name ?? "");
      const args = (req.params?.arguments ?? {}) as Record<string, unknown>;
      const data = await handleToolCall(name, args);
      send({
        result: {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
        },
      });
    } else {
      send({ error: { code: -32601, message: `Method not found: ${req.method}` } });
    }
  } catch (err) {
    send({
      error: {
        code: -32000,
        message: err instanceof Error ? err.message : String(err),
      },
    });
  }
});
