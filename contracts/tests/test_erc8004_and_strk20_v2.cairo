use core::poseidon::poseidon_hash_span;
use snforge_std::signature::KeyPairTrait;
use snforge_std::signature::stark_curve::{StarkCurveKeyPairImpl, StarkCurveSignerImpl};
use snforge_std::{
    ContractClassTrait, DeclareResultTrait, declare, start_cheat_block_timestamp_global,
    start_cheat_caller_address, stop_cheat_caller_address,
};
use starknet::ContractAddress;
use veillink::interfaces::{
    IValidationRegistryDispatcher, IValidationRegistryDispatcherTrait, IVeilEscrowDispatcher,
    IVeilEscrowDispatcherTrait,
};
use veillink::mocks::mock_erc20::{IMockErc20Dispatcher, IMockErc20DispatcherTrait};
use veillink::mocks::mock_privacy_pool::{
    IMockPrivacyPoolDispatcher, IMockPrivacyPoolDispatcherTrait,
};
use veillink::types::{actions, escrow_status};

fn setup_v2() -> (
    IMockErc20Dispatcher,
    IMockPrivacyPoolDispatcher,
    IValidationRegistryDispatcher,
    IVeilEscrowDispatcher,
) {
    start_cheat_block_timestamp_global(1_760_000_000);

    let erc20_cls = declare("MockErc20").unwrap().contract_class();
    let mut erc20_args = array![];
    let name: ByteArray = "Shielded Bitcoin";
    let symbol: ByteArray = "strkBTC";
    let decimals: u8 = 8;
    name.serialize(ref erc20_args);
    symbol.serialize(ref erc20_args);
    decimals.serialize(ref erc20_args);
    let (token_addr, _) = erc20_cls.deploy(@erc20_args).unwrap();

    let pool_cls = declare("MockPrivacyPool").unwrap().contract_class();
    let (pool_addr, _) = pool_cls.deploy(@array![]).unwrap();

    let val_cls = declare("MockValidationRegistry").unwrap().contract_class();
    let (val_addr, _) = val_cls.deploy(@array![]).unwrap();

    let zero_addr: ContractAddress = 0.try_into().unwrap();
    let escrow_cls = declare("VeilEscrow").unwrap().contract_class();
    let (escrow_addr, _) = escrow_cls.deploy(@array![pool_addr.into(), zero_addr.into()]).unwrap();

    (
        IMockErc20Dispatcher { contract_address: token_addr },
        IMockPrivacyPoolDispatcher { contract_address: pool_addr },
        IValidationRegistryDispatcher { contract_address: val_addr },
        IVeilEscrowDispatcher { contract_address: escrow_addr },
    )
}

#[test]
fn test_wallet_api_placeholder_mode_solves_open_note_signature_deadlock() {
    let (token, pool, _val, escrow) = setup_v2();
    let amount: u128 = 12_500_000; // 0.125 strkBTC
    token.mint(pool.contract_address, amount.into());

    let claim_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x77771111);
    let clawback_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x88882222);

    pool
        .execute_strk20_invoke(
            escrow.contract_address,
            actions::DEPOSIT_ESCROW,
            token.contract_address,
            amount,
            0,
            array![claim_kp.public_key, clawback_kp.public_key, 1_760_086_400, 0].span(),
        );

    let escrow_id = poseidon_hash_span(
        array![
            escrow.contract_address.into(),
            token.contract_address.into(),
            amount.into(),
            claim_kp.public_key,
            1,
        ]
            .span(),
    );

    // Wallet API substitutes `wallet_assigned_note_id` AFTER dApp created signature!
    // Mode B (4-felt payload) signs over `recipient_commitment`, completely avoiding the deadlock.
    let recipient_commitment: felt252 = 0xfeedface1234;
    let msg_hash = escrow.compute_wallet_pool_claim_hash(escrow_id, recipient_commitment);
    let (sig_r, sig_s) = claim_kp.sign(msg_hash).unwrap();

    let wallet_assigned_note_id: felt252 = 0x9999aaaa0001;
    let deposits = pool
        .execute_strk20_invoke(
            escrow.contract_address,
            actions::CLAIM_TO_POOL,
            token.contract_address,
            0,
            wallet_assigned_note_id,
            array![escrow_id, recipient_commitment, sig_r, sig_s].span(),
        );

    assert(deposits.len() == 1, 'EXPECTED_1_DEPOSIT');
    assert(pool.get_filled_note_amount(wallet_assigned_note_id) == amount, 'NOTE_FILLED');
    assert(escrow.get_escrow(escrow_id).status == escrow_status::CLAIMED, 'STATUS_CLAIMED');
}

fn create_sample_validated_escrow(
    token: IMockErc20Dispatcher,
    val_reg: IValidationRegistryDispatcher,
    escrow: IVeilEscrowDispatcher,
    validator: ContractAddress,
    worker_agent_id: u256,
    min_score: u8,
) -> (felt252, felt252) {
    let payer: ContractAddress = 0x1010.try_into().unwrap();
    let amount: u128 = 5_000_000;
    token.mint(payer, amount.into());
    start_cheat_caller_address(token.contract_address, payer);
    token.approve(escrow.contract_address, amount.into());
    stop_cheat_caller_address(token.contract_address);

    let claim_secret: felt252 = 0x44445555;
    let claim_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(claim_secret);
    let clawback_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x66667777);

    start_cheat_caller_address(escrow.contract_address, payer);
    let escrow_id = escrow
        .create_validated_escrow_public(
            token.contract_address,
            amount,
            claim_kp.public_key,
            clawback_kp.public_key,
            1_760_086_400,
            val_reg.contract_address,
            validator,
            worker_agent_id,
            min_score,
            0,
        );
    stop_cheat_caller_address(escrow.contract_address);
    (escrow_id, claim_secret)
}

#[test]
#[should_panic(expected: 'VALIDATION_REQUIRED')]
fn test_standard_claim_cannot_bypass_erc8004_validation_gate() {
    let (token, _pool, val_reg, escrow) = setup_v2();
    let validator: ContractAddress = 0x7001.try_into().unwrap();
    let recipient: ContractAddress = 0x8001.try_into().unwrap();
    let (escrow_id, claim_secret) = create_sample_validated_escrow(
        token, val_reg, escrow, validator, 42, 80,
    );
    let claim_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(claim_secret);
    let h = escrow.compute_claim_message_hash(escrow_id, recipient);
    let (r, s) = claim_kp.sign(h).unwrap();
    escrow.claim_escrow_public(escrow_id, recipient, r, s);
}

#[test]
#[should_panic(expected: 'WRONG_VALIDATOR')]
fn test_erc8004_sockpuppet_validator_rejected() {
    let (token, _pool, val_reg, escrow) = setup_v2();
    let honest_validator: ContractAddress = 0x7001.try_into().unwrap();
    let sockpuppet: ContractAddress = 0x6661.try_into().unwrap();
    let recipient: ContractAddress = 0x8001.try_into().unwrap();
    let (escrow_id, claim_secret) = create_sample_validated_escrow(
        token, val_reg, escrow, honest_validator, 42, 80,
    );

    let req_hash: u256 = 0x10001;
    val_reg.validation_request(sockpuppet, 42, "ipfs://fake", req_hash);
    start_cheat_block_timestamp_global(1_760_000_050);
    start_cheat_caller_address(val_reg.contract_address, sockpuppet);
    val_reg.validation_response(req_hash, 100, "ipfs://fake-pass", 0x1, "fake");
    stop_cheat_caller_address(val_reg.contract_address);

    let claim_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(claim_secret);
    let h = escrow.compute_validated_claim_hash(escrow_id, req_hash, recipient);
    let (r, s) = claim_kp.sign(h).unwrap();
    escrow.claim_validated_escrow_public(escrow_id, req_hash, recipient, r, s);
}

#[test]
#[should_panic(expected: 'SCORE_TOO_LOW')]
fn test_erc8004_score_below_threshold_rejected() {
    let (token, _pool, val_reg, escrow) = setup_v2();
    let validator: ContractAddress = 0x7001.try_into().unwrap();
    let recipient: ContractAddress = 0x8001.try_into().unwrap();
    let (escrow_id, claim_secret) = create_sample_validated_escrow(
        token, val_reg, escrow, validator, 42, 80,
    );

    let req_hash: u256 = 0x10002;
    val_reg.validation_request(validator, 42, "ipfs://job", req_hash);
    start_cheat_block_timestamp_global(1_760_000_050);
    start_cheat_caller_address(val_reg.contract_address, validator);
    val_reg.validation_response(req_hash, 79, "ipfs://low-score", 0x2, "failed");
    stop_cheat_caller_address(val_reg.contract_address);

    let claim_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(claim_secret);
    let h = escrow.compute_validated_claim_hash(escrow_id, req_hash, recipient);
    let (r, s) = claim_kp.sign(h).unwrap();
    escrow.claim_validated_escrow_public(escrow_id, req_hash, recipient, r, s);
}

#[test]
#[should_panic(expected: 'WRONG_AGENT_ID')]
fn test_erc8004_mismatched_worker_agent_id_rejected() {
    let (token, _pool, val_reg, escrow) = setup_v2();
    let validator: ContractAddress = 0x7001.try_into().unwrap();
    let recipient: ContractAddress = 0x8001.try_into().unwrap();
    let (escrow_id, claim_secret) = create_sample_validated_escrow(
        token, val_reg, escrow, validator, 42, 80,
    );

    let req_hash: u256 = 0x10003;
    val_reg.validation_request(validator, 99, "ipfs://other-agent", req_hash);
    start_cheat_block_timestamp_global(1_760_000_050);
    start_cheat_caller_address(val_reg.contract_address, validator);
    val_reg.validation_response(req_hash, 95, "ipfs://pass", 0x3, "ok");
    stop_cheat_caller_address(val_reg.contract_address);

    let claim_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(claim_secret);
    let h = escrow.compute_validated_claim_hash(escrow_id, req_hash, recipient);
    let (r, s) = claim_kp.sign(h).unwrap();
    escrow.claim_validated_escrow_public(escrow_id, req_hash, recipient, r, s);
}

#[test]
#[should_panic(expected: 'STALE_VALIDATION')]
fn test_erc8004_stale_validation_before_escrow_creation_rejected() {
    let (token, _pool, val_reg, escrow) = setup_v2();
    let validator: ContractAddress = 0x7001.try_into().unwrap();
    let recipient: ContractAddress = 0x8001.try_into().unwrap();

    // Validation occurred BEFORE escrow creation
    let req_hash: u256 = 0x10004;
    val_reg.validation_request(validator, 42, "ipfs://old-job", req_hash);
    start_cheat_caller_address(val_reg.contract_address, validator);
    val_reg.validation_response(req_hash, 99, "ipfs://old-pass", 0x4, "old");
    stop_cheat_caller_address(val_reg.contract_address);

    // Escrow created 100s AFTER that validation
    start_cheat_block_timestamp_global(1_760_000_100);
    let (escrow_id, claim_secret) = create_sample_validated_escrow(
        token, val_reg, escrow, validator, 42, 80,
    );

    let claim_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(claim_secret);
    let h = escrow.compute_validated_claim_hash(escrow_id, req_hash, recipient);
    let (r, s) = claim_kp.sign(h).unwrap();
    escrow.claim_validated_escrow_public(escrow_id, req_hash, recipient, r, s);
}

#[test]
#[should_panic(expected: 'VALIDATION_REPLAYED')]
fn test_erc8004_request_hash_replay_across_two_escrows_rejected() {
    let (token, _pool, val_reg, escrow) = setup_v2();
    let validator: ContractAddress = 0x7001.try_into().unwrap();
    let recipient: ContractAddress = 0x8001.try_into().unwrap();

    let (escrow_1, secret_1) = create_sample_validated_escrow(
        token, val_reg, escrow, validator, 42, 80,
    );
    let (escrow_2, secret_2) = create_sample_validated_escrow(
        token, val_reg, escrow, validator, 42, 80,
    );

    let req_hash: u256 = 0x10005;
    val_reg.validation_request(validator, 42, "ipfs://single-job", req_hash);
    start_cheat_block_timestamp_global(1_760_000_050);
    start_cheat_caller_address(val_reg.contract_address, validator);
    val_reg.validation_response(req_hash, 92, "ipfs://pass", 0x5, "ok");
    stop_cheat_caller_address(val_reg.contract_address);

    // First claim succeeds
    let kp1 = KeyPairTrait::<felt252, felt252>::from_secret_key(secret_1);
    let h1 = escrow.compute_validated_claim_hash(escrow_1, req_hash, recipient);
    let (r1, s1) = kp1.sign(h1).unwrap();
    escrow.claim_validated_escrow_public(escrow_1, req_hash, recipient, r1, s1);

    // Second escrow attempting to reuse the same `req_hash` MUST revert!
    let kp2 = KeyPairTrait::<felt252, felt252>::from_secret_key(secret_2);
    let h2 = escrow.compute_validated_claim_hash(escrow_2, req_hash, recipient);
    let (r2, s2) = kp2.sign(h2).unwrap();
    escrow.claim_validated_escrow_public(escrow_2, req_hash, recipient, r2, s2);
}
