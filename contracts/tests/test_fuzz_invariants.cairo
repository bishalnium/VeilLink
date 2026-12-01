use snforge_std::signature::KeyPairTrait;
use snforge_std::signature::stark_curve::{StarkCurveKeyPairImpl, StarkCurveSignerImpl};
use snforge_std::{
    ContractClassTrait, DeclareResultTrait, declare, start_cheat_block_timestamp_global,
    start_cheat_caller_address, stop_cheat_caller_address,
};
use starknet::ContractAddress;
use veillink::interfaces::{
    IReceiptRegistryDispatcher, IReceiptRegistryDispatcherTrait, IVeilEscrowDispatcher,
    IVeilEscrowDispatcherTrait, IVeilPolicyVaultDispatcher, IVeilPolicyVaultDispatcherTrait,
    IVeilVestingDispatcher, IVeilVestingDispatcherTrait,
};
use veillink::mocks::mock_erc20::{IMockErc20Dispatcher, IMockErc20DispatcherTrait};

fn deploy_token() -> IMockErc20Dispatcher {
    let cls = declare("MockErc20").unwrap().contract_class();
    let mut args = array![];
    let name: ByteArray = "Fuzz Token";
    let symbol: ByteArray = "FZZ";
    let dec: u8 = 8;
    name.serialize(ref args);
    symbol.serialize(ref args);
    dec.serialize(ref args);
    let (addr, _) = cls.deploy(@args).unwrap();
    IMockErc20Dispatcher { contract_address: addr }
}

#[test]
#[fuzzer(runs: 256)]
fn fuzz_receipt_commitment_collision_sensitivity(amount_raw: u64, salt_raw: u64) {
    let cls = declare("ReceiptRegistry").unwrap().contract_class();
    let (addr, _) = cls.deploy(@array![]).unwrap();
    let reg = IReceiptRegistryDispatcher { contract_address: addr };

    let token: ContractAddress = 0x1234.try_into().unwrap();
    let amt: u128 = amount_raw.into() + 1;
    let salt: felt252 = salt_raw.into() + 1;

    let c1 = reg.compute_commitment('INV-FUZZ', token, amt, 'META', salt);
    let c2 = reg.compute_commitment('INV-FUZZ', token, amt + 1, 'META', salt);
    assert(c1 != c2, 'AMOUNT_COLLISION');
    assert(c1 != 0, 'ZERO_HASH');
}

#[test]
#[fuzzer(runs: 256)]
fn fuzz_linear_vesting_monotonic_and_bounded(total_seed: u64, duration_seed: u32, elapsed_seed: u32) {
    start_cheat_block_timestamp_global(1_000);
    let token = deploy_token();
    let zero_addr: ContractAddress = 0.try_into().unwrap();
    let vcls = declare("VeilVesting").unwrap().contract_class();
    let (vaddr, _) = vcls.deploy(@array![zero_addr.into(), zero_addr.into()]).unwrap();
    let vesting = IVeilVestingDispatcher { contract_address: vaddr };

    let total: u128 = (total_seed % 1_000_000_000_000).into() + 100;
    let duration: u64 = (duration_seed % 100_000).into() + 10;
    let elapsed: u64 = (elapsed_seed % 120_000).into();
    let payer: ContractAddress = 0x2222.try_into().unwrap();

    token.mint(payer, total.into());
    start_cheat_caller_address(token.contract_address, payer);
    token.approve(vaddr, total.into());
    stop_cheat_caller_address(token.contract_address);

    start_cheat_caller_address(vaddr, payer);
    let stream_id = vesting
        .create_stream_public(
            token.contract_address, total, 0x11, 0x22, 1_000, 1_000, 1_000 + duration, 0, false, 0,
        );
    stop_cheat_caller_address(vaddr);

    start_cheat_block_timestamp_global(1_000 + elapsed);
    let claimable = vesting.get_claimable_amount(stream_id);
    assert(claimable <= total, 'EXCEEDS_TOTAL');
    if elapsed >= duration {
        assert(claimable == total, 'SHOULD_FULLY_VEST');
    }
}

#[test]
#[fuzzer(runs: 256)]
fn fuzz_milestone_vesting_exact_full_payout_on_final_milestone(total_seed: u64, m_seed: u8) {
    start_cheat_block_timestamp_global(1_000);
    let token = deploy_token();
    let zero_addr: ContractAddress = 0.try_into().unwrap();
    let vcls = declare("VeilVesting").unwrap().contract_class();
    let (vaddr, _) = vcls.deploy(@array![zero_addr.into(), zero_addr.into()]).unwrap();
    let vesting = IVeilVestingDispatcher { contract_address: vaddr };

    let total: u128 = (total_seed % 500_000_000_000).into() + 20;
    let m_count: u8 = (m_seed % 19) + 1;
    let payer: ContractAddress = 0x2223.try_into().unwrap();
    let sender_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0xabcd1234);

    token.mint(payer, total.into());
    start_cheat_caller_address(token.contract_address, payer);
    token.approve(vaddr, total.into());
    stop_cheat_caller_address(token.contract_address);

    start_cheat_caller_address(vaddr, payer);
    let stream_id = vesting
        .create_stream_public(
            token.contract_address,
            total,
            sender_kp.public_key,
            0x22,
            1_000,
            1_000,
            5_000,
            m_count,
            true,
            0,
        );
    stop_cheat_caller_address(vaddr);

    let chain_id = starknet::get_tx_info().unbox().chain_id;
    let approve_hash = core::poseidon::poseidon_hash_span(
        array![
            veillink::types::domains::VESTING_APPROVE,
            stream_id,
            m_count.into(),
            vaddr.into(),
            chain_id,
        ]
            .span(),
    );
    let (r, s) = sender_kp.sign(approve_hash).unwrap();
    vesting.approve_milestones(stream_id, m_count, r, s);

    // Must never lose dust on final milestone!
    assert(vesting.get_claimable_amount(stream_id) == total, 'FINAL_MILESTONE_EXACT');
}

#[test]
#[fuzzer(runs: 256)]
fn fuzz_concurrent_escrows_conserve_exact_balances(a_seed: u64, b_seed: u64) {
    start_cheat_block_timestamp_global(1_000);
    let token = deploy_token();
    let zero_addr: ContractAddress = 0.try_into().unwrap();
    let ecls = declare("VeilEscrow").unwrap().contract_class();
    let (eaddr, _) = ecls.deploy(@array![zero_addr.into(), zero_addr.into()]).unwrap();
    let escrow = IVeilEscrowDispatcher { contract_address: eaddr };

    let amt_a: u128 = (a_seed % 100_000_000).into() + 1;
    let amt_b: u128 = (b_seed % 100_000_000).into() + 1;
    let payer: ContractAddress = 0x3001.try_into().unwrap();
    let rec_a: ContractAddress = 0x3002.try_into().unwrap();
    let kp_a = KeyPairTrait::<felt252, felt252>::from_secret_key(0x1111);
    let kp_b = KeyPairTrait::<felt252, felt252>::from_secret_key(0x2222);

    token.mint(payer, (amt_a + amt_b).into());
    start_cheat_caller_address(token.contract_address, payer);
    token.approve(eaddr, (amt_a + amt_b).into());
    stop_cheat_caller_address(token.contract_address);

    start_cheat_caller_address(eaddr, payer);
    let id_a = escrow
        .create_escrow_public(token.contract_address, amt_a, kp_a.public_key, 0x99, 5_000, 0);
    let _id_b = escrow
        .create_escrow_public(token.contract_address, amt_b, kp_b.public_key, 0x99, 5_000, 0);
    stop_cheat_caller_address(eaddr);

    let h = escrow.compute_claim_message_hash(id_a, rec_a);
    let (r, s) = kp_a.sign(h).unwrap();
    escrow.claim_escrow_public(id_a, rec_a, r, s);

    assert(token.balance_of(rec_a) == amt_a.into(), 'REC_A_EXACT');
    assert(token.balance_of(eaddr) == amt_b.into(), 'ESCROW_B_CONSERVED');
}

#[test]
#[fuzzer(runs: 256)]
fn fuzz_policy_vault_budget_conservation(cap_seed: u32, spend_seed: u32) {
    start_cheat_block_timestamp_global(1_000);
    let token = deploy_token();
    let owner: ContractAddress = 0x4001.try_into().unwrap();
    let vendor: ContractAddress = 0x4002.try_into().unwrap();
    let zero_addr: ContractAddress = 0.try_into().unwrap();

    let vcls = declare("VeilPolicyVault").unwrap().contract_class();
    let (vaddr, _) = vcls
        .deploy(@array![owner.into(), zero_addr.into(), zero_addr.into(), zero_addr.into()])
        .unwrap();
    let vault = IVeilPolicyVaultDispatcher { contract_address: vaddr };

    let max_tx: u128 = (cap_seed % 100_000).into() + 10;
    let epoch_cap: u128 = max_tx * 2;
    let spend: u128 = (spend_seed.into() % max_tx) + 1;
    let agent_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x5555);

    token.mint(owner, epoch_cap.into());
    start_cheat_caller_address(token.contract_address, owner);
    token.approve(vaddr, epoch_cap.into());
    stop_cheat_caller_address(token.contract_address);

    start_cheat_caller_address(vaddr, owner);
    vault.deposit(token.contract_address, epoch_cap);
    vault.set_recipient_allowed(vendor, true);
    vault
        .set_agent_policy(
            agent_kp.public_key, token.contract_address, max_tx, epoch_cap, 600, 5_000, false, true,
        );
    stop_cheat_caller_address(vaddr);

    let h = vault
        .compute_transfer_intent_hash(
            agent_kp.public_key, 0, token.contract_address, vendor, 0, spend, 5_000, 0,
        );
    let (r, s) = agent_kp.sign(h).unwrap();
    vault
        .execute_authorized_transfer(
            agent_kp.public_key, token.contract_address, vendor, 0, spend, 5_000, 0, r, s,
        );

    assert(
        vault.get_remaining_epoch_budget(agent_kp.public_key) == epoch_cap - spend,
        'EPOCH_BUDGET_CONSERVED',
    );
    assert(vault.get_vault_balance(token.contract_address) == epoch_cap - spend, 'VAULT_BAL_EXACT');
}
