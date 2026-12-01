import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Account, byteArray, CallData, hash, num, RpcProvider } from "starknet";

export interface DevnetManifest {
  network: "DEVNET" | "SEPOLIA" | "MAINNET";
  rpcUrl: string;
  chainId: string;
  deployedAt: string;
  isCloudReadOnly?: boolean;
  verificationTxHash?: string;
  contracts: {
    usdc: string;
    strkBtc: string;
    privacyPool: string;
    identityRegistry: string;
    validationRegistry: string;
    receiptRegistry: string;
    veilEscrow: string;
    veilVesting: string;
    veilPolicyVault: string;
  };
  classHashes?: Record<string, string>;
  accounts: {
    owner: { address: string; privateKey: string };
    vendor: { address: string; privateKey: string; agentId: string };
    validator: { address: string; privateKey: string };
    worker: { address: string; privateKey: string; agentId: string };
    attacker: { address: string; privateKey: string };
  };
  agentSession: {
    publicKey: string;
    privateKey: string;
    maxPerTxUsdc: string;
    epochLimitUsdc: string;
    epochDurationSecs: number;
    validUntil: number;
  };
  bootstrapTxHash?: string;
}

export interface LedgerEntry {
  id: string;
  type: "ESCROW_CREATED" | "ESCROW_CLAIMED" | "X402_SETTLED" | "ERC8004_JOB" | "POLICY_BLOCKED" | "STREAM_CREATED" | "VAULT_POLICY";
  timestamp: string;
  txHash?: string;
  status: "CONFIRMED" | "REVERTED_BY_CAIRO";
  summary: string;
  details: Record<string, unknown>;
}

export interface PersistentLedger {
  events: LedgerEntry[];
  links: Array<{
    escrowId: string;
    linkUrl: string;
    symbol: string;
    decimals: number;
    amountRaw: string;
    txHash: string;
    status: "ACTIVE" | "CLAIMED" | "REFUNDED";
    fundedViaStrk20: boolean;
    validationGated?: boolean;
    receipt?: Record<string, unknown>;
    createdAt: string;
  }>;
  streams: Array<{
    streamId: string;
    title: string;
    symbol: string;
    decimals: number;
    token: string;
    totalAmount: string;
    claimedAmount: string;
    senderSecret: string;
    senderPubkey: string;
    recipientSecret: string;
    recipientPubkey: string;
    isMilestoneMode: boolean;
    milestoneCount: number;
    approvedMilestones: number;
    claimNonce: number;
    cancelled: boolean;
    txHash: string;
    receipt?: Record<string, unknown>;
  }>;
  receipts: Array<Record<string, unknown>>;
}

function resolveWebRoot(): string {
  const cwd = process.cwd();
  if (
    fs.existsSync(path.join(cwd, ".devnet-deployment.json")) ||
    fs.existsSync(path.join(cwd, ".sepolia-deployment.json"))
  ) {
    return cwd;
  }
  const nested = path.join(cwd, "apps", "web");
  if (
    fs.existsSync(path.join(nested, ".devnet-deployment.json")) ||
    fs.existsSync(path.join(nested, ".sepolia-deployment.json"))
  ) {
    return nested;
  }
  return cwd;
}

const SEPOLIA_FALLBACK_DEPLOYER =
  "0x1f23d95fe10bbf84e63fe6c96772df08c7c95b276611c0c43c427ac37296e98";
const SEPOLIA_GENESIS_TX =
  "0x2a446e82f6ec34399b7bb59c4e2c290345b185e50175f59670430b9d9be024c";
const SEPOLIA_GENESIS_COMMITMENT =
  "0x5665696c4c696e6b5365706f6c696147656e657369735632";

export function loadManifest(): DevnetManifest {
  const webRoot = resolveWebRoot();
  const forceSepolia =
    process.env.VERCEL === "1" || process.env.STARKNET_FORCE_SEPOLIA === "1";
  const devnetPath = path.join(webRoot, ".devnet-deployment.json");
  if (!forceSepolia && fs.existsSync(devnetPath)) {
    return JSON.parse(fs.readFileSync(devnetPath, "utf8")) as DevnetManifest;
  }

  const sepoliaPath = path.join(webRoot, ".sepolia-deployment.json");
  const sepolia = fs.existsSync(sepoliaPath)
    ? (JSON.parse(fs.readFileSync(sepoliaPath, "utf8")) as {
        deployedAt: string;
        deployer: string;
        verificationTxHash?: string;
        canonicalEcosystem: {
          strk20Pool: string;
          erc8004Identity: string;
          erc8004Validation: string;
        };
        contracts: {
          receiptRegistry: { address: string };
          veilEscrow: { address: string };
          veilVesting: { address: string };
          veilPolicyVault: { address: string };
        };
      })
    : {
        deployedAt: "2026-12-01T06:06:47.768Z",
        deployer: SEPOLIA_FALLBACK_DEPLOYER,
        verificationTxHash: SEPOLIA_GENESIS_TX,
        canonicalEcosystem: {
          strk20Pool:
            "0x0254a6b2997ef52e9f830ce1f543f6b29768295e8d17e2267d672c552cfe0d91",
          erc8004Identity:
            "0x0072eb37b0389e570bf8b158ce7f0e1e3489de85ba43ab3876a0594df7231631",
          erc8004Validation:
            "0x07c8ac08e98d8259e1507a2b4b719f7071104001ed7152d4e9532a6850a62a4f",
        },
        contracts: {
          receiptRegistry: {
            address:
              "0x652fe68e1bd2af159c70c144c94bb615070c87df6717f614b547618c1d1640c",
          },
          veilEscrow: {
            address:
              "0x5bd7e95f2f33fb19602aec1766784aa24a06e3024dc2020e1cd8f2db3557f3b",
          },
          veilVesting: {
            address:
              "0x2894d2da75db11aa5889173f036c2d4c830273dbfa0389b643d941ede0efa15",
          },
          veilPolicyVault: {
            address:
              "0x290bda35a5776fb4a344f219f6dbcccd9e6ede3bb8937861ed23ef404a08327",
          },
        },
      };

  const sepRpc =
    process.env.STARKNET_SEPOLIA_RPC_URL ||
    process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL ||
    "https://starknet-sepolia-rpc.publicnode.com";
  const deployerAddr = sepolia.deployer || SEPOLIA_FALLBACK_DEPLOYER;
  const deployerPk = process.env.STARKNET_SEPOLIA_SIGNER_PK || "";

  return {
    network: "SEPOLIA",
    rpcUrl: sepRpc,
    chainId: "0x534e5f5345504f4c4941",
    deployedAt: sepolia.deployedAt,
    isCloudReadOnly: !deployerPk,
    verificationTxHash: sepolia.verificationTxHash || SEPOLIA_GENESIS_TX,
    contracts: {
      // Official Starknet Sepolia USDC & STRK contracts
      usdc: "0x053b40a647cedfca6ca84f542a0fe36736031905a9639a7f19a3c1e66bfd5080",
      strkBtc:
        "0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d",
      privacyPool: sepolia.canonicalEcosystem.strk20Pool,
      identityRegistry: sepolia.canonicalEcosystem.erc8004Identity,
      validationRegistry: sepolia.canonicalEcosystem.erc8004Validation,
      receiptRegistry: sepolia.contracts.receiptRegistry.address,
      veilEscrow: sepolia.contracts.veilEscrow.address,
      veilVesting: sepolia.contracts.veilVesting.address,
      veilPolicyVault: sepolia.contracts.veilPolicyVault.address,
    },
    accounts: {
      owner: { address: deployerAddr, privateKey: deployerPk },
      vendor: { address: deployerAddr, privateKey: deployerPk, agentId: "1" },
      validator: { address: deployerAddr, privateKey: deployerPk },
      worker: { address: deployerAddr, privateKey: deployerPk, agentId: "2" },
      attacker: {
        address:
          "0x455fb718b603f851318bed2eb7c52647d7155ded0f06b74042f0178bf810c24",
        privateKey: "",
      },
    },
    agentSession: {
      publicKey:
        "0x274818682fe3d015a46e0ca57eec901a56270b83c7ed385c87e13863b4c7f34",
      privateKey: deployerPk,
      maxPerTxUsdc: "50",
      epochLimitUsdc: "100",
      epochDurationSecs: 900,
      validUntil: 1798671128,
    },
  };
}

export { SEPOLIA_GENESIS_COMMITMENT, SEPOLIA_GENESIS_TX };

export function getBackendProvider(manifest?: DevnetManifest): RpcProvider {
  const m = manifest ?? loadManifest();
  return new RpcProvider({ nodeUrl: m.rpcUrl });
}

export function getAccount(
  role: keyof DevnetManifest["accounts"],
  manifest?: DevnetManifest
): Account {
  const m = manifest ?? loadManifest();
  const acc = m.accounts[role];
  return new Account({
    provider: getBackendProvider(m),
    address: acc.address,
    signer: acc.privateKey,
  });
}

function getLedgerPath(): string {
  if (process.env.VERCEL === "1") {
    return path.join(os.tmpdir(), ".veillink-ledger.json");
  }
  return path.join(resolveWebRoot(), ".veillink-ledger.json");
}

function defaultSepoliaLedger(): PersistentLedger {
  return {
    events: [
      {
        id: "sepolia_genesis_anchor",
        type: "VAULT_POLICY",
        timestamp: "2026-12-01T06:08:30.000Z",
        txHash: SEPOLIA_GENESIS_TX,
        status: "CONFIRMED",
        summary:
          "Live Starknet Sepolia write+read proof confirmed on ReceiptRegistry (Block #18965696)",
        details: { commitment: SEPOLIA_GENESIS_COMMITMENT, network: "SEPOLIA" },
      },
      {
        id: "sepolia_vault_deploy",
        type: "VAULT_POLICY",
        timestamp: "2026-12-01T06:06:47.000Z",
        txHash:
          "0x6ebfe9a013771e549d98f231eec368476125668bc376ea8e6865816d7459dea",
        status: "CONFIRMED",
        summary:
          "Deployed VeilPolicyVault wired to canonical Sepolia ERC-8004 registries",
        details: { network: "SEPOLIA" },
      },
      {
        id: "sepolia_escrow_deploy",
        type: "ESCROW_CREATED",
        timestamp: "2026-12-01T06:07:30.000Z",
        txHash:
          "0x12b13f988809690a6ec46be983485501c02ab396ddb9c131ff14d5c194bf782",
        status: "CONFIRMED",
        summary:
          "Deployed VeilEscrow wired to canonical Sepolia STRK20 PrivacyPool",
        details: { network: "SEPOLIA" },
      },
    ],
    links: [],
    streams: [],
    receipts: [],
  };
}

export function readLedger(): PersistentLedger {
  const p = getLedgerPath();
  if (!fs.existsSync(p)) {
    const manifest = loadManifest();
    return manifest.network === "SEPOLIA"
      ? defaultSepoliaLedger()
      : { events: [], links: [], streams: [], receipts: [] };
  }
  try {
    return JSON.parse(fs.readFileSync(p, "utf8")) as PersistentLedger;
  } catch {
    return { events: [], links: [], streams: [], receipts: [] };
  }
}

export function writeLedger(ledger: PersistentLedger): void {
  const serialized = JSON.stringify(ledger, null, 2);
  try {
    fs.writeFileSync(getLedgerPath(), serialized);
  } catch {
    try {
      fs.writeFileSync(path.join(os.tmpdir(), ".veillink-ledger.json"), serialized);
    } catch {
      /* ignore ephemeral fs fallback error */
    }
  }
}

export function appendLedgerEvent(entry: Omit<LedgerEntry, "id" | "timestamp">): LedgerEntry {
  const ledger = readLedger();
  const full: LedgerEntry = {
    id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  ledger.events.unshift(full);
  ledger.events = ledger.events.slice(0, 80);
  writeLedger(ledger);
  return full;
}

export async function readErc20Balance(
  provider: RpcProvider,
  tokenAddress: string,
  accountAddress: string
): Promise<bigint> {
  const res = await provider.callContract({
    contractAddress: tokenAddress,
    entrypoint: "balance_of",
    calldata: [accountAddress],
  });
  const low = BigInt(res[0] ?? "0");
  const high = BigInt(res[1] ?? "0");
  return low + (high << 128n);
}

export async function readVaultPolicyNonce(
  provider: RpcProvider,
  vaultAddress: string,
  agentPubkey: string
): Promise<{
  nonce: bigint;
  maxPerTx: bigint;
  epochLimit: bigint;
  epochDuration: number;
  spentInEpoch: bigint;
  active: boolean;
}> {
  const res = await provider.callContract({
    contractAddress: vaultAddress,
    entrypoint: "get_policy",
    calldata: [agentPubkey],
  });
  // AgentPolicy field order:
  // 0: token, 1: max_per_tx, 2: epoch_limit, 3: epoch_duration, 4: epoch_start,
  // 5: spent_in_epoch, 6: valid_until, 7: require_erc8004_identity, 8: require_allowlisted_recipient, 9: active, 10: nonce
  return {
    maxPerTx: BigInt(res[1] ?? "0"),
    epochLimit: BigInt(res[2] ?? "0"),
    epochDuration: Number(BigInt(res[3] ?? "0")),
    spentInEpoch: BigInt(res[5] ?? "0"),
    active: BigInt(res[9] ?? "0") === 1n,
    nonce: BigInt(res[10] ?? "0"),
  };
}

/**
 * Extracts `escrow_id` or `stream_id` from emitted Cairo events on a confirmed Starknet tx receipt.
 */
export function extractEventKeyFromReceipt(
  receipt: unknown,
  contractAddress: string,
  eventName: string
): string | null {
  const sel = BigInt(hash.getSelectorFromName(eventName));
  const target = BigInt(contractAddress);
  const r = receipt as { events?: Array<{ from_address: string; keys: string[] }> };
  const ev = (r?.events ?? []).find((e) => {
    try {
      return BigInt(e.from_address) === target && e.keys?.length >= 2 && BigInt(e.keys[0]) === sel;
    } catch {
      return false;
    }
  });
  return ev ? num.toHex(ev.keys[1]) : null;
}

export function compileByteArrayCalldata(str: string): string[] {
  return CallData.compile({ s: byteArray.byteArrayFromString(str) });
}

/**
 * Calls Groq (defaulting to Qwen `qwen/qwen3-32b` or `llama-3.3-70b-versatile`) or Gemini
 * if an API key is provided; otherwise returns null so the deterministic Starknet planner executes.
 */
export async function callAgentLlm(params: {
  systemPrompt: string;
  userPrompt: string;
  groqApiKey?: string;
  groqModel?: string;
  geminiApiKey?: string;
}): Promise<{ provider: string; model: string; reasoning: string } | null> {
  const groqKey = params.groqApiKey || process.env.GROQ_API_KEY;
  if (groqKey) {
    const model = params.groqModel || process.env.GROQ_MODEL || "qwen/qwen3.8-27b";
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${groqKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          max_tokens: 350,
          messages: [
            { role: "system", content: params.systemPrompt },
            { role: "user", content: params.userPrompt },
          ],
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data.choices?.[0]?.message?.content?.trim();
        if (content) {
          return { provider: "Groq", model, reasoning: content.replace(/<think>[\s\S]*?<\/think>/g, "").trim() };
        }
      }
    } catch {
      // Fall through cleanly
    }
  }

  const geminiKey = params.geminiApiKey || process.env.GEMINI_API_KEY;
  if (geminiKey) {
    const model = "gemini-2.5-flash";
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: `${params.systemPrompt}\n\n${params.userPrompt}` }] }],
          }),
        }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const content = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (content) return { provider: "Gemini", model, reasoning: content };
      }
    } catch {
      // Fall through cleanly
    }
  }

  return null;
}
