use core::poseidon::poseidon_hash_span;
use snforge_std::signature::KeyPairTrait;
use snforge_std::signature::stark_curve::{StarkCurveKeyPairImpl, StarkCurveSignerImpl};
use snforge_std::{
    ContractClassTrait, DeclareResultTrait, declare, start_cheat_block_timestamp_global,
    start_cheat_caller_address, stop_cheat_caller_address,
};
use starknet::ContractAddress;
use veillink::interfaces::{
    IReceiptRegistryDispatcher, IReceiptRegistryDispatcherTrait, IVeilEscrowDispatcher,
    IVeilEscrowDispatcherTrait,
};
use veillink::mocks::mock_erc20::{IMockErc20Dispatcher, IMockErc20DispatcherTrait};
use veillink::mocks::mock_privacy_pool::{
    IMockPrivacyPoolDispatcher, IMockPrivacyPoolDispatcherTrait,
};
use veillink::types::{actions, domains, escrow_status};

fn setup() -> (
    IMockErc20Dispatcher,
    IMockPrivacyPoolDispatcher,
    IReceiptRegistryDispatcher,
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
    let token = IMockErc20Dispatcher { contract_address: token_addr };

    let pool_cls = declare("MockPrivacyPool").unwrap().contract_class();
    let (pool_addr, _) = pool_cls.deploy(@array![]).unwrap();
    let pool = IMockPrivacyPoolDispatcher { contract_address: pool_addr };

    let reg_cls = declare("ReceiptRegistry").unwrap().contract_class();
    let (reg_addr, _) = reg_cls.deploy(@array![]).unwrap();
    let registry = IReceiptRegistryDispatcher { contract_address: reg_addr };

    let escrow_cls = declare("VeilEscrow").unwrap().contract_class();
    let (escrow_addr, _) = escrow_cls
        .deploy(@array![pool_addr.into(), reg_addr.into()])
        .unwrap();
    let escrow = IVeilEscrowDispatcher { contract_address: escrow_addr };

    (token, pool, registry, escrow)
}

#[test]
fn test_strk20_deposit_and_gasless_public_claim_via_paymaster() {
    let (token, pool, registry, escrow) = setup();
    let amount: u128 = 5_000_000; // 0.05 strkBTC
    token.mint(pool.contract_address, amount.into());

    let claim_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x1111222233334444);
    let clawback_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x5555666677778888);
    let expiry: u64 = 1_760_086_400; // +24h
    let receipt_commitment = registry
        .compute_commitment('INV-001', token.contract_address, amount, 'DESIGN_WORK', 0x777);

    // 1. Sender shields from canonical STRK20 Privacy Pool into VeilEscrow via privacy_invoke
    let deposit_payload = array![
        claim_kp.public_key, clawback_kp.public_key, expiry.into(), receipt_commitment,
    ];
    let returned = pool
        .execute_strk20_invoke(
            escrow.contract_address,
            actions::DEPOSIT_ESCROW,
            token.contract_address,
            amount,
            0,
            deposit_payload.span(),
        );
    assert(returned.len() == 0, 'DEPOSIT_NO_OPEN_NOTE');
    assert(escrow.get_escrow_count() == 1, 'ESCROW_COUNT_1');
    assert(registry.verify_receipt(receipt_commitment).exists, 'RECEIPT_NOT_ANCHORED');

    // Recompute deterministic escrow_id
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
    let record = escrow.get_escrow(escrow_id);
    assert(record.status == escrow_status::ACTIVE, 'NOT_ACTIVE');
    assert(record.funded_via_strk20, 'NOT_STRK20_FLAGGED');
    assert(record.amount == amount, 'WRONG_AMOUNT');

    // 2. Fresh recipient (0 gas) signs claim message bound to their address; AVNU Paymaster relays it
    let recipient: ContractAddress = 0xbeef01.try_into().unwrap();
    let paymaster_relayer: ContractAddress = 0xdead99.try_into().unwrap();
    let msg_hash = escrow.compute_claim_message_hash(escrow_id, recipient);
    let (sig_r, sig_s) = claim_kp.sign(msg_hash).unwrap();

    start_cheat_caller_address(escrow.contract_address, paymaster_relayer);
    escrow.claim_escrow_public(escrow_id, recipient, sig_r, sig_s);
    stop_cheat_caller_address(escrow.contract_address);

    assert(token.balance_of(recipient) == amount.into(), 'RECIPIENT_MISSING_FUNDS');
    assert(token.balance_of(escrow.contract_address) == 0, 'ESCROW_NOT_EMPTY');
    assert(escrow.get_escrow(escrow_id).status == escrow_status::CLAIMED, 'NOT_CLAIMED');
}

#[test]
fn test_strk20_end_to_end_shielded_deposit_and_reshield_claim() {
    let (token, pool, _registry, escrow) = setup();
    let amount: u128 = 250_000_000; // 250 USDC (6 decimals)
    token.mint(pool.contract_address, amount.into());

    let claim_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0xaa11bb22cc33dd44);
    let clawback_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0xee55ff6677889900);
    let expiry: u64 = 1_760_086_400;

    pool
        .execute_strk20_invoke(
            escrow.contract_address,
            actions::DEPOSIT_ESCROW,
            token.contract_address,
            amount,
            0,
            array![claim_kp.public_key, clawback_kp.public_key, expiry.into(), 0].span(),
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

    // Recipient claims directly back into an open STRK20 note (zero public wallet touch!)
    let open_note_id: felt252 = 0x999988887777;
    let msg_hash = escrow.compute_pool_claim_message_hash(escrow_id, open_note_id);
    let (sig_r, sig_s) = claim_kp.sign(msg_hash).unwrap();

    let deposits = pool
        .execute_strk20_invoke(
            escrow.contract_address,
            actions::CLAIM_TO_POOL,
            token.contract_address,
            0,
            open_note_id,
            array![escrow_id, sig_r, sig_s].span(),
        );

    assert(deposits.len() == 1, 'EXPECTED_1_OPEN_NOTE');
    assert(*deposits.at(0).amount == amount, 'OPEN_NOTE_AMOUNT');
    assert(pool.get_filled_note_amount(open_note_id) == amount, 'POOL_NOTE_NOT_FILLED');
    assert(token.balance_of(pool.contract_address) == amount.into(), 'POOL_BALANCE_MISMATCH');
    assert(escrow.get_escrow(escrow_id).status == escrow_status::CLAIMED, 'STATUS_NOT_CLAIMED');
}

#[test]
#[should_panic(expected: 'INVALID_SIGNATURE')]
fn test_relayer_front_running_recipient_redirect_is_blocked() {
    let (token, _pool, _registry, escrow) = setup();
    let sender: ContractAddress = 0x1001.try_into().unwrap();
    let honest_recipient: ContractAddress = 0x2002.try_into().unwrap();
    let attacker: ContractAddress = 0x6666.try_into().unwrap();
    let amount: u128 = 1_000_000;

    token.mint(sender, amount.into());
    start_cheat_caller_address(token.contract_address, sender);
    token.approve(escrow.contract_address, amount.into());
    stop_cheat_caller_address(token.contract_address);

    let claim_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0xabcdef123456);
    let clawback_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x123456abcdef);

    start_cheat_caller_address(escrow.contract_address, sender);
    let escrow_id = escrow
        .create_escrow_public(
            token.contract_address,
            amount,
            claim_kp.public_key,
            clawback_kp.public_key,
            1_760_086_400,
            0,
        );
    stop_cheat_caller_address(escrow.contract_address);

    // Honest recipient signs for `honest_recipient`, attacker tries to hijack tx to `attacker`
    let msg_hash = escrow.compute_claim_message_hash(escrow_id, honest_recipient);
    let (sig_r, sig_s) = claim_kp.sign(msg_hash).unwrap();

    escrow.claim_escrow_public(escrow_id, attacker, sig_r, sig_s);
}

#[test]
#[should_panic(expected: 'ESCROW_NOT_ACTIVE')]
fn test_double_claim_replay_reverts() {
    let (token, _pool, _registry, escrow) = setup();
    let sender: ContractAddress = 0x1001.try_into().unwrap();
    let recipient: ContractAddress = 0x2002.try_into().unwrap();
    let amount: u128 = 1_000_000;

    token.mint(sender, amount.into());
    start_cheat_caller_address(token.contract_address, sender);
    token.approve(escrow.contract_address, amount.into());
    stop_cheat_caller_address(token.contract_address);

    let claim_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x13579bdf);
    let clawback_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x2468ace0);

    start_cheat_caller_address(escrow.contract_address, sender);
    let escrow_id = escrow
        .create_escrow_public(
            token.contract_address,
            amount,
            claim_kp.public_key,
            clawback_kp.public_key,
            1_760_086_400,
            0,
        );
    stop_cheat_caller_address(escrow.contract_address);

    let msg_hash = escrow.compute_claim_message_hash(escrow_id, recipient);
    let (sig_r, sig_s) = claim_kp.sign(msg_hash).unwrap();

    escrow.claim_escrow_public(escrow_id, recipient, sig_r, sig_s);
    escrow.claim_escrow_public(escrow_id, recipient, sig_r, sig_s);
}

#[test]
fn test_clawback_after_expiry_works_without_exposing_sender_address() {
    let (token, pool, _registry, escrow) = setup();
    let amount: u128 = 7_500_000;
    token.mint(pool.contract_address, amount.into());

    let claim_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x10101010);
    let clawback_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x20202020);
    let expiry: u64 = 1_760_003_600; // +1h

    pool
        .execute_strk20_invoke(
            escrow.contract_address,
            actions::DEPOSIT_ESCROW,
            token.contract_address,
            amount,
            0,
            array![claim_kp.public_key, clawback_kp.public_key, expiry.into(), 0].span(),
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

    // Advance clock past expiry
    start_cheat_block_timestamp_global(expiry + 10);

    let refund_note_id: felt252 = 0x55551111;
    let contract_felt: felt252 = escrow.contract_address.into();
    let chain_id = starknet::get_tx_info().unbox().chain_id;
    let msg_hash = poseidon_hash_span(
        array![domains::ESCROW_CLAWBACK_POOL, escrow_id, refund_note_id, contract_felt, chain_id]
            .span(),
    );
    let (sig_r, sig_s) = clawback_kp.sign(msg_hash).unwrap();

    pool
        .execute_strk20_invoke(
            escrow.contract_address,
            actions::CLAWBACK_TO_POOL,
            token.contract_address,
            0,
            refund_note_id,
            array![escrow_id, sig_r, sig_s].span(),
        );

    assert(pool.get_filled_note_amount(refund_note_id) == amount, 'CLAWBACK_NOTE_NOT_FILLED');
    assert(escrow.get_escrow(escrow_id).status == escrow_status::REFUNDED, 'NOT_REFUNDED');
}

#[test]
#[should_panic(expected: 'UNTRUSTED_POOL')]
fn test_untrusted_caller_cannot_call_privacy_invoke() {
    let (token, _pool, _registry, escrow) = setup();
    let attacker: ContractAddress = 0xbad001.try_into().unwrap();
    start_cheat_caller_address(escrow.contract_address, attacker);
    escrow
        .privacy_invoke(
            actions::DEPOSIT_ESCROW,
            token.contract_address,
            attacker,
            0,
            array![1, 2, 1_760_086_400, 0].span(),
        );
}
