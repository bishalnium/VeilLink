use starknet::ContractAddress;
use super::types::{AgentPolicy, Escrow, OpenNoteDeposit, ReceiptRecord, VestingStream};

#[starknet::interface]
pub trait IErc20<TState> {
    fn name(self: @TState) -> ByteArray;
    fn symbol(self: @TState) -> ByteArray;
    fn decimals(self: @TState) -> u8;
    fn balance_of(self: @TState, account: ContractAddress) -> u256;
    fn approve(ref self: TState, spender: ContractAddress, amount: u256) -> bool;
    fn transfer(ref self: TState, recipient: ContractAddress, amount: u256) -> bool;
    fn transfer_from(
        ref self: TState, sender: ContractAddress, recipient: ContractAddress, amount: u256,
    ) -> bool;
}

/// Canonical ERC-8004 IdentityRegistry subset matching `keep-starknet-strange/starknet-agentic`.
#[starknet::interface]
pub trait IIdentityRegistry<TState> {
    fn register_with_token_uri(ref self: TState, token_uri: ByteArray) -> u256;
    fn agent_exists(self: @TState, agent_id: u256) -> bool;
    fn get_agent_wallet(self: @TState, agent_id: u256) -> ContractAddress;
    fn total_agents(self: @TState) -> u256;
}

/// Canonical ERC-8004 ValidationRegistry subset matching `keep-starknet-strange/starknet-agentic`.
#[starknet::interface]
pub trait IValidationRegistry<TState> {
    fn validation_request(
        ref self: TState,
        validator_address: ContractAddress,
        agent_id: u256,
        request_uri: ByteArray,
        request_hash: u256,
    );
    fn validation_response(
        ref self: TState,
        request_hash: u256,
        response: u8,
        response_uri: ByteArray,
        response_hash: u256,
        tag: ByteArray,
    );
    fn get_validation_status(
        self: @TState, request_hash: u256,
    ) -> (ContractAddress, u256, u8, u256, ByteArray, u64);
}

#[starknet::interface]
pub trait IReceiptRegistry<TState> {
    fn anchor_receipt(ref self: TState, commitment: felt252);
    fn verify_receipt(self: @TState, commitment: felt252) -> ReceiptRecord;
    fn compute_commitment(
        self: @TState,
        invoice_hash: felt252,
        token: ContractAddress,
        amount: u128,
        metadata_hash: felt252,
        salt: felt252,
    ) -> felt252;
    fn get_total_receipts(self: @TState) -> u64;
}

#[starknet::interface]
pub trait IVeilEscrow<TState> {
    /// Entrypoint invoked by the canonical STRK20 Privacy Pool via `selector!("privacy_invoke")`.
    /// Calldata payload shape depends on `action`:
    /// - `DEPOSIT_ESCROW (1)`: `[claim_pubkey, clawback_pubkey, expiry, receipt_commitment]`
    /// - `CLAIM_TO_POOL (2)`:
    ///     * 3 felts `[escrow_id, sig_r, sig_s]` -> deterministic pre-derived `note_id` mode (SDK/MCP)
    ///     * 4 felts `[escrow_id, recipient_commitment, sig_r, sig_s]` -> Wallet API placeholder mode (`${openNoteIds[0]}`)
    /// - `CLAWBACK_TO_POOL (3)`: `[escrow_id, sig_r, sig_s]`
    fn privacy_invoke(
        ref self: TState,
        action: felt252,
        token: ContractAddress,
        pool_address: ContractAddress,
        note_id: felt252,
        payload: Span<felt252>,
    ) -> Span<OpenNoteDeposit>;

    /// Public ERC-20 funding fallback for wallets without STRK20 Privacy Wallet API.
    fn create_escrow_public(
        ref self: TState,
        token: ContractAddress,
        amount: u128,
        claim_pubkey: felt252,
        clawback_pubkey: felt252,
        expiry: u64,
        receipt_commitment: felt252,
    ) -> felt252;

    /// Creates an ERC-8004 ValidationRegistry-gated agent job escrow (ERC-8183 semantics).
    fn create_validated_escrow_public(
        ref self: TState,
        token: ContractAddress,
        amount: u128,
        claim_pubkey: felt252,
        clawback_pubkey: felt252,
        expiry: u64,
        validation_registry: ContractAddress,
        expected_validator: ContractAddress,
        worker_agent_id: u256,
        min_validation_score: u8,
        receipt_commitment: felt252,
    ) -> felt252;

    /// Gasless / AVNU Paymaster-safe public claim for standard escrows.
    fn claim_escrow_public(
        ref self: TState,
        escrow_id: felt252,
        recipient: ContractAddress,
        sig_r: felt252,
        sig_s: felt252,
    );

    /// Releases an ERC-8004 validation-gated escrow ONLY after verifying all 4 anti-Sybil/replay invariants
    /// directly against the canonical `ValidationRegistry`.
    fn claim_validated_escrow_public(
        ref self: TState,
        escrow_id: felt252,
        request_hash: u256,
        recipient: ContractAddress,
        sig_r: felt252,
        sig_s: felt252,
    );

    /// Sender clawback after `expiry` using `clawback_pubkey` ECDSA proof (no on-chain sender address needed).
    fn refund_escrow_public(
        ref self: TState,
        escrow_id: felt252,
        refund_recipient: ContractAddress,
        sig_r: felt252,
        sig_s: felt252,
    );

    fn get_escrow(self: @TState, escrow_id: felt252) -> Escrow;
    fn get_escrow_count(self: @TState) -> u64;
    fn is_request_hash_used(self: @TState, request_hash: u256) -> bool;
    fn get_trusted_pool(self: @TState) -> ContractAddress;
    fn get_receipt_registry(self: @TState) -> ContractAddress;
    fn compute_claim_message_hash(
        self: @TState, escrow_id: felt252, recipient: ContractAddress,
    ) -> felt252;
    fn compute_pool_claim_message_hash(
        self: @TState, escrow_id: felt252, note_id: felt252,
    ) -> felt252;
    fn compute_wallet_pool_claim_hash(
        self: @TState, escrow_id: felt252, recipient_commitment: felt252,
    ) -> felt252;
    fn compute_validated_claim_hash(
        self: @TState, escrow_id: felt252, request_hash: u256, recipient: ContractAddress,
    ) -> felt252;
}

#[starknet::interface]
pub trait IVeilPolicyVault<TState> {
    // Owner-only treasury & policy governance (mathematically unreachable by AI agent session keys)
    fn deposit(ref self: TState, token: ContractAddress, amount: u128);
    fn withdraw(ref self: TState, token: ContractAddress, amount: u128, to: ContractAddress);
    fn set_agent_policy(
        ref self: TState,
        agent_pubkey: felt252,
        token: ContractAddress,
        max_per_tx: u128,
        epoch_limit: u128,
        epoch_duration: u64,
        valid_until: u64,
        require_erc8004_identity: bool,
        require_allowlisted_recipient: bool,
    );
    fn revoke_agent_session(ref self: TState, agent_pubkey: felt252);
    fn set_recipient_allowed(ref self: TState, recipient: ContractAddress, allowed: bool);
    fn set_validator_allowed(ref self: TState, validator: ContractAddress, allowed: bool);
    fn set_paused(ref self: TState, paused: bool);

    /// Gasless-relayable (AVNU Paymaster / x402 facilitator safe) spend bound by hard Cairo policy.
    fn execute_authorized_transfer(
        ref self: TState,
        agent_pubkey: felt252,
        token: ContractAddress,
        recipient: ContractAddress,
        recipient_agent_id: u256,
        amount: u128,
        deadline: u64,
        receipt_commitment: felt252,
        sig_r: felt252,
        sig_s: felt252,
    );

    /// Gasless-relayable agent job funding into `VeilEscrow` with whitelisted ERC-8004 validator enforcement.
    fn execute_validated_escrow(
        ref self: TState,
        agent_pubkey: felt252,
        veil_escrow: ContractAddress,
        token: ContractAddress,
        amount: u128,
        claim_pubkey: felt252,
        clawback_pubkey: felt252,
        expiry: u64,
        expected_validator: ContractAddress,
        worker_agent_id: u256,
        min_validation_score: u8,
        receipt_commitment: felt252,
        deadline: u64,
        sig_r: felt252,
        sig_s: felt252,
    ) -> felt252;

    fn get_owner(self: @TState) -> ContractAddress;
    fn get_identity_registry(self: @TState) -> ContractAddress;
    fn get_validation_registry(self: @TState) -> ContractAddress;
    fn get_receipt_registry(self: @TState) -> ContractAddress;
    fn is_paused(self: @TState) -> bool;
    fn is_recipient_allowed(self: @TState, recipient: ContractAddress) -> bool;
    fn is_validator_allowed(self: @TState, validator: ContractAddress) -> bool;
    fn get_policy(self: @TState, agent_pubkey: felt252) -> AgentPolicy;
    fn get_remaining_epoch_budget(self: @TState, agent_pubkey: felt252) -> u128;
    fn get_vault_balance(self: @TState, token: ContractAddress) -> u128;
    fn get_total_executed(self: @TState) -> u64;
    fn compute_transfer_intent_hash(
        self: @TState,
        agent_pubkey: felt252,
        nonce: u64,
        token: ContractAddress,
        recipient: ContractAddress,
        recipient_agent_id: u256,
        amount: u128,
        deadline: u64,
        receipt_commitment: felt252,
    ) -> felt252;
    fn compute_escrow_intent_hash(
        self: @TState,
        agent_pubkey: felt252,
        nonce: u64,
        veil_escrow: ContractAddress,
        token: ContractAddress,
        amount: u128,
        claim_pubkey: felt252,
        expected_validator: ContractAddress,
        worker_agent_id: u256,
        min_validation_score: u8,
        deadline: u64,
    ) -> felt252;
}

#[starknet::interface]
pub trait IVeilVesting<TState> {
    fn privacy_invoke(
        ref self: TState,
        action: felt252,
        token: ContractAddress,
        pool_address: ContractAddress,
        note_id: felt252,
        payload: Span<felt252>,
    ) -> Span<OpenNoteDeposit>;

    fn create_stream_public(
        ref self: TState,
        token: ContractAddress,
        total_amount: u128,
        sender_pubkey: felt252,
        recipient_pubkey: felt252,
        start_time: u64,
        cliff_time: u64,
        end_time: u64,
        milestone_count: u8,
        is_milestone_mode: bool,
        receipt_commitment: felt252,
    ) -> felt252;

    fn approve_milestones(
        ref self: TState,
        stream_id: felt252,
        new_approved_count: u8,
        sig_r: felt252,
        sig_s: felt252,
    );

    fn claim_vested_public(
        ref self: TState,
        stream_id: felt252,
        recipient: ContractAddress,
        sig_r: felt252,
        sig_s: felt252,
    ) -> u128;

    fn cancel_stream_public(
        ref self: TState,
        stream_id: felt252,
        refund_recipient: ContractAddress,
        sig_r: felt252,
        sig_s: felt252,
    ) -> u128;

    fn get_stream(self: @TState, stream_id: felt252) -> VestingStream;
    fn get_claimable_amount(self: @TState, stream_id: felt252) -> u128;
    fn get_stream_count(self: @TState) -> u64;
    fn compute_vesting_claim_hash(
        self: @TState, stream_id: felt252, claim_nonce: u64, recipient: ContractAddress,
    ) -> felt252;
}
