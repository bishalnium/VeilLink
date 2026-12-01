use core::poseidon::poseidon_hash_span;
use snforge_std::signature::KeyPairTrait;
use snforge_std::signature::stark_curve::{StarkCurveKeyPairImpl, StarkCurveSignerImpl};
use snforge_std::{
    ContractClassTrait, DeclareResultTrait, declare, start_cheat_block_timestamp_global,
    start_cheat_caller_address, stop_cheat_caller_address,
};
use starknet::ContractAddress;
use veillink::interfaces::{
    IReceiptRegistryDispatcher, IReceiptRegistryDispatcherTrait, IVeilVestingDispatcher,
    IVeilVestingDispatcherTrait,
};
use veillink::mocks::mock_erc20::{IMockErc20Dispatcher, IMockErc20DispatcherTrait};
use veillink::mocks::mock_privacy_pool::{
    IMockPrivacyPoolDispatcher, IMockPrivacyPoolDispatcherTrait,
};
use veillink::types::{actions, domains};

fn setup() -> (
    IMockErc20Dispatcher,
    IMockPrivacyPoolDispatcher,
    IReceiptRegistryDispatcher,
    IVeilVestingDispatcher,
) {
    start_cheat_block_timestamp_global(1_000);

    let erc20_cls = declare("MockErc20").unwrap().contract_class();
    let mut erc20_args = array![];
    let name: ByteArray = "USD Coin";
    let symbol: ByteArray = "USDC";
    let decimals: u8 = 6;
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

    let vest_cls = declare("VeilVesting").unwrap().contract_class();
    let (vest_addr, _) = vest_cls.deploy(@array![pool_addr.into(), reg_addr.into()]).unwrap();
    let vesting = IVeilVestingDispatcher { contract_address: vest_addr };

    (token, pool, registry, vesting)
}

#[test]
fn test_milestone_escrow_approval_and_strk20_claim() {
    let (token, pool, registry, vesting) = setup();
    let total_amount: u128 = 30_000_000_000; // 30,000 USDC (3 milestones of 10,000 each)
    token.mint(pool.contract_address, total_amount.into());

    let sender_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x11223344);
    let recipient_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x55667788);
    let receipt_commitment = registry
        .compute_commitment('GRANT-M1-M3', token.contract_address, total_amount, 'DAO_BOUNTY', 0x99);

    // Fund confidential 3-milestone stream from STRK20 Privacy Pool
    pool
        .execute_strk20_invoke(
            vesting.contract_address,
            actions::FUND_VESTING,
            token.contract_address,
            total_amount,
            0,
            array![
                sender_kp.public_key,
                recipient_kp.public_key,
                1_000,
                1_000,
                10_000,
                3,
                1, // is_milestone_mode = true
                receipt_commitment,
            ]
                .span(),
        );

    let stream_id = poseidon_hash_span(
        array![
            vesting.contract_address.into(),
            token.contract_address.into(),
            total_amount.into(),
            recipient_kp.public_key,
            1,
        ]
            .span(),
    );

    assert(vesting.get_claimable_amount(stream_id) == 0, 'INITIAL_CLAIMABLE_0');
    assert(registry.verify_receipt(receipt_commitment).exists, 'RECEIPT_NOT_ANCHORED');

    // Sender approves Milestone 1 of 3
    let chain_id = starknet::get_tx_info().unbox().chain_id;
    let approve_hash = poseidon_hash_span(
        array![domains::VESTING_APPROVE, stream_id, 1, vesting.contract_address.into(), chain_id]
            .span(),
    );
    let (ar, asig) = sender_kp.sign(approve_hash).unwrap();
    vesting.approve_milestones(stream_id, 1, ar, asig);

    assert(vesting.get_claimable_amount(stream_id) == 10_000_000_000, 'M1_SHOULD_BE_10K');

    // Recipient claims Milestone 1 directly back into STRK20 open note
    let note_1: felt252 = 0x777001;
    let claim_hash = poseidon_hash_span(
        array![
            domains::VESTING_CLAIM_POOL,
            stream_id,
            0, // claim_nonce = 0
            note_1,
            vesting.contract_address.into(),
            chain_id,
        ]
            .span(),
    );
    let (cr, cs) = recipient_kp.sign(claim_hash).unwrap();
    pool
        .execute_strk20_invoke(
            vesting.contract_address,
            actions::CLAIM_VESTING_TO_POOL,
            token.contract_address,
            0,
            note_1,
            array![stream_id, cr, cs].span(),
        );

    assert(pool.get_filled_note_amount(note_1) == 10_000_000_000, 'M1_NOTE_MISMATCH');
    assert(vesting.get_claimable_amount(stream_id) == 0, 'M1_REMAINING_0');
}

#[test]
fn test_linear_vesting_cliff_partial_claim_and_safe_cancel() {
    let (token, _pool, _registry, vesting) = setup();
    let dao: ContractAddress = 0xd001.try_into().unwrap();
    let contributor: ContractAddress = 0xc001.try_into().unwrap();
    let refund_wallet: ContractAddress = 0xd002.try_into().unwrap();

    let total_amount: u128 = 10_000_000; // 10 USDC over 1000s (start=1000, cliff=1250, end=2000)
    token.mint(dao, total_amount.into());
    start_cheat_caller_address(token.contract_address, dao);
    token.approve(vesting.contract_address, total_amount.into());
    stop_cheat_caller_address(token.contract_address);

    let sender_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0xaa0011);
    let recipient_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0xbb0022);

    start_cheat_caller_address(vesting.contract_address, dao);
    let stream_id = vesting
        .create_stream_public(
            token.contract_address,
            total_amount,
            sender_kp.public_key,
            recipient_kp.public_key,
            1_000,
            1_250,
            2_000,
            0,
            false,
            0,
        );
    stop_cheat_caller_address(vesting.contract_address);

    // Before cliff (t = 1200): 0 claimable
    start_cheat_block_timestamp_global(1_200);
    assert(vesting.get_claimable_amount(stream_id) == 0, 'BEFORE_CLIFF_0');

    // At 50% vested (t = 1500): 5,000,000 claimable
    start_cheat_block_timestamp_global(1_500);
    assert(vesting.get_claimable_amount(stream_id) == 5_000_000, 'HALF_VESTED');

    // Sender cancels at t = 1500 -> unvested 5,000,000 refunded, earned 5,000,000 protected!
    let chain_id = starknet::get_tx_info().unbox().chain_id;
    let cancel_hash = poseidon_hash_span(
        array![
            domains::VESTING_CANCEL,
            stream_id,
            refund_wallet.into(),
            vesting.contract_address.into(),
            chain_id,
        ]
            .span(),
    );
    let (xr, xs) = sender_kp.sign(cancel_hash).unwrap();
    let refunded = vesting.cancel_stream_public(stream_id, refund_wallet, xr, xs);
    assert(refunded == 5_000_000, 'REFUND_SHOULD_BE_HALF');
    assert(token.balance_of(refund_wallet) == 5_000_000, 'DAO_REFUND_BALANCE');

    // Contributor can still safely claim the 5,000,000 they already earned before cancel!
    let claim_hash = vesting.compute_vesting_claim_hash(stream_id, 0, contributor);
    let (cr, cs) = recipient_kp.sign(claim_hash).unwrap();
    let claimed = vesting.claim_vested_public(stream_id, contributor, cr, cs);
    assert(claimed == 5_000_000, 'CONTRIBUTOR_CLAIMED_HALF');
    assert(token.balance_of(contributor) == 5_000_000, 'CONTRIBUTOR_BALANCE');
    assert(vesting.get_claimable_amount(stream_id) == 0, 'NOTHING_LEFT');
}
