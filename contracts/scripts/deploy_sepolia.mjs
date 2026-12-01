import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Account, CallData, RpcProvider, json } from "starknet";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TARGET_DIR = path.resolve(__dirname, "../target/dev");
const MANIFEST_OUT = path.resolve(__dirname, "../../apps/web/.sepolia-deployment.json");

const RPC_URL =
  process.env.STARKNET_SEPOLIA_RPC_URL ||
  "https://starknet-sepolia-rpc.publicnode.com";
const DEPLOYER_ADDRESS =
  process.env.STARKNET_DEPLOYER_ADDRESS ||
  "0x1f23d95fe10bbf84e63fe6c96772df08c7c95b276611c0c43c427ac37296e98";
const DEPLOYER_PK = process.env.STARKNET_DEPLOYER_PK;

if (!DEPLOYER_PK) {
  console.error("Set STARKNET_DEPLOYER_PK env var before running.");
  process.exit(1);
}

// Verified live canonical Starknet Sepolia ecosystem contracts
const CANONICAL = {
  strk20Pool: "0x0254a6b2997ef52e9f830ce1f543f6b29768295e8d17e2267d672c552cfe0d91",
  erc8004Identity: "0x0072eb37b0389e570bf8b158ce7f0e1e3489de85ba43ab3876a0594df7231631",
  erc8004Validation: "0x07c8ac08e98d8259e1507a2b4b719f7071104001ed7152d4e9532a6850a62a4f",
};

function loadArtifacts(name) {
  const sierra = json.parse(
    fs.readFileSync(path.join(TARGET_DIR, `veillink_${name}.contract_class.json`), "utf8")
  );
  const casm = json.parse(
    fs.readFileSync(path.join(TARGET_DIR, `veillink_${name}.compiled_contract_class.json`), "utf8")
  );
  return { sierra, casm };
}

async function getSafeBounds(provider, l2Max = 350_000_000n) {
  const block = await provider.getBlockWithTxHashes("latest");
  const l1p = BigInt(block.l1_gas_price?.price_in_fri || "0x350000000000") * 3n;
  const l2p = BigInt(block.l2_gas_price?.price_in_fri || "0x800000000") * 3n;
  const l1dp = BigInt(block.l1_data_gas_price?.price_in_fri || "0x80000000000") * 3n;
  return {
    resourceBounds: {
      l1_gas: { max_amount: 5000n, max_price_per_unit: l1p },
      l2_gas: { max_amount: l2Max, max_price_per_unit: l2p },
      l1_data_gas: { max_amount: 5000n, max_price_per_unit: l1dp },
    },
    tip: 0n,
  };
}

async function declareAndDeploy(account, provider, name, constructorCalldata = [], l2Max = 350_000_000n) {
  const { sierra, casm } = loadArtifacts(name);
  const bounds = await getSafeBounds(provider, l2Max);

  console.log(`\n▶ [${name}] Declaring on Starknet Sepolia...`);
  let classHash;
  let declareTxHash = null;
  try {
    const dec = await account.declareIfNot({ contract: sierra, casm }, bounds);
    classHash = dec.class_hash;
    if (dec.transaction_hash) {
      declareTxHash = dec.transaction_hash;
      console.log(`  declare tx: ${declareTxHash}`);
      await provider.waitForTransaction(declareTxHash);
    } else {
      console.log(`  already declared: ${classHash}`);
    }
  } catch (e) {
    console.error(`  declare error for ${name}:`, String(e?.message || e).slice(-600));
    throw e;
  }

  console.log(`▶ [${name}] Deploying class ${classHash}...`);
  const depBounds = await getSafeBounds(provider, 80_000_000n);
  const dep = await account.deployContract(
    { classHash, constructorCalldata },
    depBounds
  );
  console.log(`  deploy tx:  ${dep.transaction_hash}`);
  await provider.waitForTransaction(dep.transaction_hash);
  console.log(`  ✓ ${name} LIVE at ${dep.contract_address}`);
  return {
    classHash,
    declareTxHash,
    address: dep.contract_address,
    deployTxHash: dep.transaction_hash,
  };
}

async function main() {
  const provider = new RpcProvider({ nodeUrl: RPC_URL });
  const account = new Account({
    provider,
    address: DEPLOYER_ADDRESS,
    signer: DEPLOYER_PK,
  });

  const blockNum = await provider.getBlockNumber();
  console.log(`Connected to Starknet Sepolia (Block #${blockNum}) as ${DEPLOYER_ADDRESS}`);

  const receipt = {
    classHash: "0x63d3f94c73b1b5118cdea278197691ccae0a35d229bd8e0e8c3ce0db7732d06",
    declareTxHash: "0x89e58974bc98cd78ee7c45dc545716b53e5794374dbe549cb3c4cd6035556",
    address: "0x652fe68e1bd2af159c70c144c94bb615070c87df6717f614b547618c1d1640c",
    deployTxHash: "0x249adb33bfcbf0d6f5e485e771a399e398a40703ccfcd47ec8c069573cbfc86",
  };
  console.log(`✓ Reusing live Sepolia ReceiptRegistry at ${receipt.address}`);

  const escrow = await declareAndDeploy(
    account,
    provider,
    "VeilEscrow",
    CallData.compile([CANONICAL.strk20Pool, receipt.address]),
    1_800_000_000n
  );
  const vesting = await declareAndDeploy(
    account,
    provider,
    "VeilVesting",
    CallData.compile([CANONICAL.strk20Pool, receipt.address]),
    1_500_000_000n
  );
  const vault = await declareAndDeploy(
    account,
    provider,
    "VeilPolicyVault",
    CallData.compile([
      DEPLOYER_ADDRESS,
      CANONICAL.erc8004Identity,
      CANONICAL.erc8004Validation,
      receipt.address,
    ]),
    1_800_000_000n
  );

  const manifest = {
    network: "SEPOLIA",
    chainId: "0x534e5f5345504f4c4941",
    deployedAt: new Date().toISOString(),
    deployer: DEPLOYER_ADDRESS,
    canonicalEcosystem: CANONICAL,
    contracts: {
      receiptRegistry: receipt,
      veilEscrow: escrow,
      veilVesting: vesting,
      veilPolicyVault: vault,
    },
  };

  fs.writeFileSync(MANIFEST_OUT, JSON.stringify(manifest, null, 2));
  console.log(`\n✅ ALL 4 VEILLINK CONTRACTS LIVE ON STARKNET SEPOLIA!`);
  console.log(JSON.stringify(manifest, null, 2));
}

main().catch((err) => {
  console.error("SEPOLIA DEPLOY FAILED:", String(err?.message || err).slice(-900));
  process.exit(1);
});
