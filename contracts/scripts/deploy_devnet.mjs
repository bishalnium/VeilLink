#!/usr/bin/env node
/**
 * Deploys the complete VeilLink v2.0 Cairo contract suite to a live starknet-devnet
 * (http://127.0.0.1:5050/rpc), bootstraps DAO treasury funding, registers ERC-8004 agents,
 * configures an on-chain VeilPolicyVault agent session, and writes `apps/web/.devnet-deployment.json`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Account, byteArray, CallData, json, num, RpcProvider } from "starknet";
import { generateEphemeralKeyPair } from "../../packages/widget/dist/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const TARGET_DEV = path.join(ROOT, "contracts", "target", "dev");
const MANIFEST_PATH = path.join(ROOT, "apps", "web", ".devnet-deployment.json");
const RPC_URL = process.env.STARKNET_DEVNET_RPC_URL || "http://127.0.0.1:5050/rpc";

async function rpc(method, params = {}) {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const data = await res.json();
  if (data.error) throw new Error(`${method} failed: ${JSON.stringify(data.error)}`);
  return data.result;
}

function loadArtifacts(contractName) {
  const sierraPath = path.join(TARGET_DEV, `veillink_${contractName}.contract_class.json`);
  const casmPath = path.join(TARGET_DEV, `veillink_${contractName}.compiled_contract_class.json`);
  return {
    sierra: json.parse(fs.readFileSync(sierraPath, "utf8")),
    casm: json.parse(fs.readFileSync(casmPath, "utf8")),
  };
}

async function declareAndDeploy(account, provider, name, constructorCalldata = []) {
  const { sierra, casm } = loadArtifacts(name);
  const res = await account.declareAndDeploy({
    contract: sierra,
    casm,
    constructorCalldata,
  });
  await provider.waitForTransaction(res.deploy.transaction_hash);
  const addr = num.toHex(res.deploy.contract_address);
  console.log(`  ✓ ${name.padEnd(24)} -> ${addr} (class ${num.toHex(res.declare.class_hash).slice(0, 12)}…)`);
  return {
    address: addr,
    classHash: num.toHex(res.declare.class_hash),
    txHash: num.toHex(res.deploy.transaction_hash),
  };
}

async function main() {
  console.log(`Connecting to Starknet Devnet at ${RPC_URL}...`);
  const accounts = await rpc("devnet_getPredeployedAccounts", { with_balance: true });
  if (!accounts || accounts.length < 5) {
    throw new Error("Expected at least 5 predeployed accounts on starknet-devnet.");
  }

  const provider = new RpcProvider({ nodeUrl: RPC_URL });
  const chainId = await provider.getChainId();

  const ownerAcc = accounts[0];
  const vendorAcc = accounts[1];
  const validatorAcc = accounts[2];
  const workerAcc = accounts[3];
  const attackerAcc = accounts[4];

  const owner = new Account({
    provider,
    address: ownerAcc.address,
    signer: ownerAcc.private_key,
  });
  const vendor = new Account({
    provider,
    address: vendorAcc.address,
    signer: vendorAcc.private_key,
  });
  const worker = new Account({
    provider,
    address: workerAcc.address,
    signer: workerAcc.private_key,
  });

  console.log("\n1. Declaring & deploying VeilLink v2.0 Cairo contracts...");
  const usdc = await declareAndDeploy(
    owner,
    provider,
    "MockErc20",
    CallData.compile({
      name: byteArray.byteArrayFromString("USD Coin"),
      symbol: byteArray.byteArrayFromString("USDC"),
      decimals: 6,
    })
  );
  const strkBtc = await declareAndDeploy(
    owner,
    provider,
    "MockErc20",
    CallData.compile({
      name: byteArray.byteArrayFromString("Shielded Bitcoin"),
      symbol: byteArray.byteArrayFromString("strkBTC"),
      decimals: 8,
    })
  );
  const privacyPool = await declareAndDeploy(owner, provider, "MockPrivacyPool", []);
  const identityRegistry = await declareAndDeploy(owner, provider, "MockIdentityRegistry", []);
  const validationRegistry = await declareAndDeploy(owner, provider, "MockValidationRegistry", []);
  const receiptRegistry = await declareAndDeploy(owner, provider, "ReceiptRegistry", []);
  const veilEscrow = await declareAndDeploy(owner, provider, "VeilEscrow", [
    privacyPool.address,
    receiptRegistry.address,
  ]);
  const veilVesting = await declareAndDeploy(owner, provider, "VeilVesting", [
    privacyPool.address,
    receiptRegistry.address,
  ]);
  const veilPolicyVault = await declareAndDeploy(owner, provider, "VeilPolicyVault", [
    ownerAcc.address,
    identityRegistry.address,
    validationRegistry.address,
    receiptRegistry.address,
  ]);

  console.log("\n2. Bootstrapping DAO Treasury, ERC-8004 Agents & On-Chain Policy...");
  const agentSession = generateEphemeralKeyPair();
  const block = await provider.getBlock("latest");
  const now = Number(block.timestamp || Math.floor(Date.now() / 1000));
  const validUntil = now + 30 * 86_400; // 30 days

  const usdcMint = 100_000_000_000n; // 100,000 USDC
  const usdcDeposit = 10_000_000_000n; // 10,000 USDC in VeilPolicyVault
  const btcMint = 1_000_000_000n; // 10 strkBTC
  const btcDeposit = 200_000_000n; // 2 strkBTC in VeilPolicyVault

  const setupTx = await owner.execute([
    {
      contractAddress: usdc.address,
      entrypoint: "mint",
      calldata: [ownerAcc.address, num.toHex(usdcMint), "0x0"],
    },
    {
      contractAddress: usdc.address,
      entrypoint: "mint",
      calldata: [privacyPool.address, num.toHex(usdcMint), "0x0"],
    },
    {
      contractAddress: strkBtc.address,
      entrypoint: "mint",
      calldata: [ownerAcc.address, num.toHex(btcMint), "0x0"],
    },
    {
      contractAddress: strkBtc.address,
      entrypoint: "mint",
      calldata: [privacyPool.address, num.toHex(btcMint), "0x0"],
    },
    {
      contractAddress: usdc.address,
      entrypoint: "approve",
      calldata: [veilPolicyVault.address, num.toHex(usdcDeposit), "0x0"],
    },
    {
      contractAddress: veilPolicyVault.address,
      entrypoint: "deposit",
      calldata: [usdc.address, num.toHex(usdcDeposit)],
    },
    {
      contractAddress: strkBtc.address,
      entrypoint: "approve",
      calldata: [veilPolicyVault.address, num.toHex(btcDeposit), "0x0"],
    },
    {
      contractAddress: veilPolicyVault.address,
      entrypoint: "deposit",
      calldata: [strkBtc.address, num.toHex(btcDeposit)],
    },
    {
      contractAddress: veilPolicyVault.address,
      entrypoint: "set_recipient_allowed",
      calldata: [vendorAcc.address, "0x1"],
    },
    {
      contractAddress: veilPolicyVault.address,
      entrypoint: "set_validator_allowed",
      calldata: [validatorAcc.address, "0x1"],
    },
    {
      contractAddress: veilPolicyVault.address,
      entrypoint: "set_agent_policy",
      calldata: [
        agentSession.publicKey,
        usdc.address,
        num.toHex(50_000_000n), // max 50 USDC per tx
        num.toHex(100_000_000n), // max 100 USDC per 15-min epoch
        num.toHex(900n), // 15-minute sub-hour rolling window
        num.toHex(BigInt(validUntil)),
        "0x1", // require_erc8004_identity = true
        "0x1", // require_allowlisted_recipient = true
      ],
    },
  ]);
  await provider.waitForTransaction(setupTx.transaction_hash);
  console.log(`  ✓ Treasury funded & AgentPolicy set (tx ${setupTx.transaction_hash})`);

  // Register Vendor Agent (#1) and Worker Agent (#2) on ERC-8004 IdentityRegistry
  const regVendorTx = await vendor.execute([
    {
      contractAddress: identityRegistry.address,
      entrypoint: "register_with_token_uri",
      calldata: CallData.compile({
        token_uri: byteArray.byteArrayFromString("ipfs://veillink-x402-alpha-vendor"),
      }),
    },
  ]);
  await provider.waitForTransaction(regVendorTx.transaction_hash);

  const regWorkerTx = await worker.execute([
    {
      contractAddress: identityRegistry.address,
      entrypoint: "register_with_token_uri",
      calldata: CallData.compile({
        token_uri: byteArray.byteArrayFromString("ipfs://veillink-cairo-auditor-agent"),
      }),
    },
  ]);
  await provider.waitForTransaction(regWorkerTx.transaction_hash);
  console.log("  ✓ Registered ERC-8004 Vendor Agent (#1) & Worker Agent (#2)");

  const manifest = {
    network: "DEVNET",
    rpcUrl: RPC_URL,
    chainId: num.toHex(chainId),
    deployedAt: new Date().toISOString(),
    contracts: {
      usdc: usdc.address,
      strkBtc: strkBtc.address,
      privacyPool: privacyPool.address,
      identityRegistry: identityRegistry.address,
      validationRegistry: validationRegistry.address,
      receiptRegistry: receiptRegistry.address,
      veilEscrow: veilEscrow.address,
      veilVesting: veilVesting.address,
      veilPolicyVault: veilPolicyVault.address,
    },
    classHashes: {
      receiptRegistry: receiptRegistry.classHash,
      veilEscrow: veilEscrow.classHash,
      veilVesting: veilVesting.classHash,
      veilPolicyVault: veilPolicyVault.classHash,
    },
    accounts: {
      owner: { address: ownerAcc.address, privateKey: ownerAcc.private_key },
      vendor: { address: vendorAcc.address, privateKey: vendorAcc.private_key, agentId: "1" },
      validator: { address: validatorAcc.address, privateKey: validatorAcc.private_key },
      worker: { address: workerAcc.address, privateKey: workerAcc.private_key, agentId: "2" },
      attacker: { address: attackerAcc.address, privateKey: attackerAcc.private_key },
    },
    agentSession: {
      publicKey: agentSession.publicKey,
      privateKey: agentSession.privateKey,
      maxPerTxUsdc: "50",
      epochLimitUsdc: "100",
      epochDurationSecs: 900,
      validUntil,
    },
    bootstrapTxHash: setupTx.transaction_hash,
  };

  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
  console.log(`\n✓ Wrote live Devnet manifest to ${MANIFEST_PATH}`);
}

main().catch((err) => {
  console.error("Deploy failed:", err);
  process.exit(1);
});
