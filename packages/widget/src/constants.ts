import { shortString } from "starknet";

/**
 * Domain separators MUST match `contracts/src/types.cairo::domains` verbatim.
 */
export const DOMAINS = {
  ESCROW_CLAIM: shortString.encodeShortString("VEILLINK_ESCROW_CLAIM_V1"),
  ESCROW_CLAIM_POOL: shortString.encodeShortString("VEILLINK_ESCROW_POOL_V1"),
  ESCROW_CLAIM_WALLET: shortString.encodeShortString("VEILLINK_ESCROW_WALLET_V2"),
  ESCROW_CLAIM_VALIDATED: shortString.encodeShortString("VEILLINK_ESCROW_VALID_V2"),
  ESCROW_CLAWBACK: shortString.encodeShortString("VEILLINK_ESCROW_CLAW_V1"),
  ESCROW_CLAWBACK_POOL: shortString.encodeShortString("VEILLINK_ESCROW_CLAW_POOL"),
  VESTING_CLAIM: shortString.encodeShortString("VEILLINK_VEST_CLAIM_V1"),
  VESTING_CLAIM_POOL: shortString.encodeShortString("VEILLINK_VEST_POOL_V1"),
  VESTING_APPROVE: shortString.encodeShortString("VEILLINK_VEST_APPROVE_V1"),
  VESTING_CANCEL: shortString.encodeShortString("VEILLINK_VEST_CANCEL_V1"),
  VESTING_CANCEL_POOL: shortString.encodeShortString("VEILLINK_VEST_CAN_POOL_V1"),
  RECEIPT_COMMITMENT: shortString.encodeShortString("VEILLINK_RECEIPT_V1"),
  VAULT_TRANSFER_INTENT: shortString.encodeShortString("VEILLINK_VAULT_XFER_V2"),
  VAULT_ESCROW_INTENT: shortString.encodeShortString("VEILLINK_VAULT_ESCROW_V2"),
} as const;

export const ACTIONS = {
  DEPOSIT_ESCROW: "0x1",
  CLAIM_TO_POOL: "0x2",
  CLAWBACK_TO_POOL: "0x3",
  FUND_VESTING: "0x4",
  CLAIM_VESTING_TO_POOL: "0x5",
  CANCEL_VESTING_TO_POOL: "0x6",
} as const;

export const STARKNET_CHAIN_IDS = {
  DEVNET: shortString.encodeShortString("SN_SEPOLIA"),
  SEPOLIA: shortString.encodeShortString("SN_SEPOLIA"),
  MAINNET: shortString.encodeShortString("SN_MAIN"),
} as const;

/**
 * Verified canonical Starknet ecosystem contract addresses (Sepolia & Mainnet).
 * Sources: starkware-libs/starknet-privacy & keep-starknet-strange/starknet-agentic DEPLOYMENT_TRUTH_SHEET.md
 */
export const CANONICAL_STARKNET_ADDRESSES = {
  SEPOLIA: {
    strk20PrivacyPool: "0x0254a6b2997ef52e9f830ce1f543f6b29768295e8d17e2267d672c552cfe0d91",
    erc8004IdentityRegistry: "0x0072eb37b0389e570bf8b158ce7f0e1e3489de85ba43ab3876a0594df7231631",
    erc8004ReputationRegistry: "0x005a68b5e121a014b9fc39455d4d3e0eb79fe2327329eb734ab637cee4c55c78e",
    erc8004ValidationRegistry: "0x07c8ac08e98d8259e1507a2b4b719f7071104001ed7152d4e9532a6850a62a4f",
  },
  MAINNET: {
    strk20PrivacyPool: "0x040337b1af3c663e86e333bab5a4b28da8d4652a15a69beee2b677776ffe812a",
    erc8004IdentityRegistry: "0x0033653298d42aca87f9c004c834c6830a08e8f1c0bd694faaa1412ec8fe77595",
    erc8004ReputationRegistry: "0x00698849defe3997eccd3dc5e096c01ae8f4fbc2e49e8d67efcb0b0642447944",
    erc8004ValidationRegistry: "0x003c2aae404b64ddf09f7ef07dfb4f723c9053443d35038263acf7d5d77efcd83",
  },
} as const;

export interface TokenConfig {
  symbol: "strkBTC" | "USDC" | "STRK";
  name: string;
  decimals: number;
  sepoliaAddress: string;
  mainnetAddress: string;
  strk20Supported: boolean;
}

export const SUPPORTED_TOKENS: Record<TokenConfig["symbol"], TokenConfig> = {
  strkBTC: {
    symbol: "strkBTC",
    name: "Shielded Bitcoin (STRK20)",
    decimals: 8,
    sepoliaAddress: "0x03fe2b97c1fd336e750087d68b9b867997fd64a2661ff3ca5a7c771641e8e7ac",
    mainnetAddress: "0x03fe2b97c1fd336e750087d68b9b867997fd64a2661ff3ca5a7c771641e8e7ac",
    strk20Supported: true,
  },
  USDC: {
    symbol: "USDC",
    name: "USD Coin (STRK20)",
    decimals: 6,
    sepoliaAddress: "0x053b40a647cedfca6ca84f542a0fe36736031905a9639a7f19a3c1e66bfd5080",
    mainnetAddress: "0x053c91253bc9682c04929ca02ed00b3e423f6710d2ee7e0d5ebb06f3ecf368a8",
    strk20Supported: true,
  },
  STRK: {
    symbol: "STRK",
    name: "Starknet Token",
    decimals: 18,
    sepoliaAddress: "0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d",
    mainnetAddress: "0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d",
    strk20Supported: true,
  },
};

export const AVNU_PAYMASTER_URLS = {
  DEVNET: "https://sepolia.paymaster.avnu.fi",
  SEPOLIA: "https://sepolia.paymaster.avnu.fi",
  MAINNET: "https://starknet.paymaster.avnu.fi",
} as const;
