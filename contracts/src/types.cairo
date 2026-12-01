use starknet::ContractAddress;

/// Must match `starkware-libs/starknet-privacy`'s `privacy::objects::OpenNoteDeposit`
/// (exact positional Serde layout expected by the canonical STRK20 Privacy Pool).
#[derive(Serde, Copy, Drop, PartialEq, Debug)]
pub struct OpenNoteDeposit {
    pub note_id: felt252,
    pub token: ContractAddress,
    pub amount: u128,
}

/// Domain separators preventing cross-function & cross-protocol signature/hash replay.
pub mod domains {
    pub const ESCROW_CLAIM: felt252 = 'VEILLINK_ESCROW_CLAIM_V1';
    pub const ESCROW_CLAIM_POOL: felt252 = 'VEILLINK_ESCROW_POOL_V1';
    pub const ESCROW_CLAIM_WALLET: felt252 = 'VEILLINK_ESCROW_WALLET_V2';
    pub const ESCROW_CLAIM_VALIDATED: felt252 = 'VEILLINK_ESCROW_VALID_V2';
    pub const ESCROW_CLAWBACK: felt252 = 'VEILLINK_ESCROW_CLAW_V1';
    pub const ESCROW_CLAWBACK_POOL: felt252 = 'VEILLINK_ESCROW_CLAW_POOL';
    pub const VESTING_CLAIM: felt252 = 'VEILLINK_VEST_CLAIM_V1';
    pub const VESTING_CLAIM_POOL: felt252 = 'VEILLINK_VEST_POOL_V1';
    pub const VESTING_APPROVE: felt252 = 'VEILLINK_VEST_APPROVE_V1';
    pub const VESTING_CANCEL: felt252 = 'VEILLINK_VEST_CANCEL_V1';
    pub const VESTING_CANCEL_POOL: felt252 = 'VEILLINK_VEST_CAN_POOL_V1';
    pub const RECEIPT_COMMITMENT: felt252 = 'VEILLINK_RECEIPT_V1';
    pub const VAULT_TRANSFER_INTENT: felt252 = 'VEILLINK_VAULT_XFER_V2';
    pub const VAULT_ESCROW_INTENT: felt252 = 'VEILLINK_VAULT_ESCROW_V2';
}

/// Action tags dispatched inside `privacy_invoke` callbacks from the STRK20 Privacy Pool.
pub mod actions {
    pub const DEPOSIT_ESCROW: felt252 = 1;
    pub const CLAIM_TO_POOL: felt252 = 2;
    pub const CLAWBACK_TO_POOL: felt252 = 3;
    pub const FUND_VESTING: felt252 = 4;
    pub const CLAIM_VESTING_TO_POOL: felt252 = 5;
    pub const CANCEL_VESTING_TO_POOL: felt252 = 6;
}

/// Escrow lifecycle status values stored compactly as u8.
pub mod escrow_status {
    pub const NONE: u8 = 0;
    pub const ACTIVE: u8 = 1;
    pub const CLAIMED: u8 = 2;
    pub const REFUNDED: u8 = 3;
}

#[derive(Copy, Drop, Serde, starknet::Store, PartialEq, Debug)]
pub struct Escrow {
    pub token: ContractAddress,
    pub amount: u128,
    pub claim_pubkey: felt252,
    pub clawback_pubkey: felt252,
    pub expiry: u64,
    pub created_at: u64,
    pub receipt_commitment: felt252,
    pub status: u8,
    pub funded_via_strk20: bool,
    /// Optional ERC-8004 ValidationRegistry gate (zero = standard claim link).
    pub validation_registry: ContractAddress,
    pub expected_validator: ContractAddress,
    pub worker_agent_id: u256,
    pub min_validation_score: u8,
}

#[derive(Copy, Drop, Serde, starknet::Store, PartialEq, Debug)]
pub struct AgentPolicy {
    pub token: ContractAddress,
    pub max_per_tx: u128,
    pub epoch_limit: u128,
    pub epoch_duration: u64,
    pub epoch_start: u64,
    pub spent_in_epoch: u128,
    pub valid_until: u64,
    pub require_erc8004_identity: bool,
    pub require_allowlisted_recipient: bool,
    pub active: bool,
    pub nonce: u64,
}

#[derive(Copy, Drop, Serde, starknet::Store, PartialEq, Debug)]
pub struct VestingStream {
    pub token: ContractAddress,
    pub total_amount: u128,
    pub claimed_amount: u128,
    pub sender_pubkey: felt252,
    pub recipient_pubkey: felt252,
    pub start_time: u64,
    pub cliff_time: u64,
    pub end_time: u64,
    pub milestone_count: u8,
    pub approved_milestones: u8,
    pub is_milestone_mode: bool,
    pub cancelled: bool,
    pub claim_nonce: u64,
    pub receipt_commitment: felt252,
    pub funded_via_strk20: bool,
}

#[derive(Copy, Drop, Serde, starknet::Store, PartialEq, Debug)]
pub struct ReceiptRecord {
    pub anchor_source: ContractAddress,
    pub anchored_at: u64,
    pub block_number: u64,
    pub exists: bool,
}
