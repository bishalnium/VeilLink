use snforge_std::signature::KeyPairTrait;
use snforge_std::signature::stark_curve::{StarkCurveKeyPairImpl, StarkCurveSignerImpl};
use snforge_std::{
    ContractClassTrait, DeclareResultTrait, declare, start_cheat_block_timestamp_global,
    start_cheat_caller_address, stop_cheat_caller_address,
};
use starknet::ContractAddress;
use veillink::interfaces::{
    IIdentityRegistryDispatcher, IIdentityRegistryDispatcherTrait, IReceiptRegistryDispatcher,
    IReceiptRegistryDispatcherTrait, IValidationRegistryDispatcher,
    IValidationRegistryDispatcherTrait, IVeilEscrowDispatcher, IVeilEscrowDispatcherTrait,
    IVeilPolicyVaultDispatcher, IVeilPolicyVaultDispatcherTrait,
};
use veillink::mocks::mock_erc20::{IMockErc20Dispatcher, IMockErc20DispatcherTrait};

#[derive(Copy, Drop)]
struct VaultFixture {
    owner: ContractAddress,
    vendor: ContractAddress,
    attacker: ContractAddress,
    validator: ContractAddress,
    worker: ContractAddress,
    token: IMockErc20Dispatcher,
    id_reg: IIdentityRegistryDispatcher,
    val_reg: IValidationRegistryDispatcher,
    receipt_reg: IReceiptRegistryDispatcher,
    escrow: IVeilEscrowDispatcher,
    vault: IVeilPolicyVaultDispatcher,
}

fn setup_vault() -> VaultFixture {
    start_cheat_block_timestamp_global(1_760_000_000);
    let owner: ContractAddress = 0x1001.try_into().unwrap();
    let vendor: ContractAddress = 0x2002.try_into().unwrap();
    let attacker: ContractAddress = 0x6666.try_into().unwrap();
    let validator: ContractAddress = 0x7007.try_into().unwrap();
    let worker: ContractAddress = 0x8008.try_into().unwrap();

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

    let id_cls = declare("MockIdentityRegistry").unwrap().contract_class();
    let (id_addr, _) = id_cls.deploy(@array![]).unwrap();
    let id_reg = IIdentityRegistryDispatcher { contract_address: id_addr };

    let val_cls = declare("MockValidationRegistry").unwrap().contract_class();
    let (val_addr, _) = val_cls.deploy(@array![]).unwrap();
    let val_reg = IValidationRegistryDispatcher { contract_address: val_addr };

    let rec_cls = declare("ReceiptRegistry").unwrap().contract_class();
    let (rec_addr, _) = rec_cls.deploy(@array![]).unwrap();
    let receipt_reg = IReceiptRegistryDispatcher { contract_address: rec_addr };

    let zero_addr: ContractAddress = 0.try_into().unwrap();
    let escrow_cls = declare("VeilEscrow").unwrap().contract_class();
    let (escrow_addr, _) = escrow_cls.deploy(@array![zero_addr.into(), rec_addr.into()]).unwrap();
    let escrow = IVeilEscrowDispatcher { contract_address: escrow_addr };

    let vault_cls = declare("VeilPolicyVault").unwrap().contract_class();
    let (vault_addr, _) = vault_cls
        .deploy(@array![owner.into(), id_addr.into(), val_addr.into(), rec_addr.into()])
        .unwrap();
    let vault = IVeilPolicyVaultDispatcher { contract_address: vault_addr };

    // Fund owner & deposit 1,000 USDC into vault
    let deposit_amt: u128 = 1_000_000_000;
    token.mint(owner, deposit_amt.into());
    start_cheat_caller_address(token.contract_address, owner);
    token.approve(vault_addr, deposit_amt.into());
    stop_cheat_caller_address(token.contract_address);

    start_cheat_caller_address(vault_addr, owner);
    vault.deposit(token_addr, deposit_amt);
    vault.set_recipient_allowed(vendor, true);
    vault.set_validator_allowed(validator, true);
    stop_cheat_caller_address(vault_addr);

    VaultFixture {
        owner, vendor, attacker, validator, worker, token, id_reg, val_reg, receipt_reg, escrow,
        vault,
    }
}

fn configure_agent(f: @VaultFixture, agent_pubkey: felt252, req_id: bool, req_allow: bool) {
    start_cheat_caller_address((*f.vault).contract_address, *f.owner);
    (*f.vault)
        .set_agent_policy(
            agent_pubkey,
            (*f.token).contract_address,
            50_000_000, // max 50 USDC per tx
            100_000_000, // max 100 USDC per 15-min epoch
            900, // 15 min sub-hour rolling window (impossible in __validate__!)
            1_760_086_400,
            req_id,
            req_allow,
        );
    stop_cheat_caller_address((*f.vault).contract_address);
}

#[test]
fn test_full_5_step_autonomous_agent_commerce_lifecycle() {
    let f = setup_vault();
    let agent_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x1111aaaa);
    let worker_claim_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x2222bbbb);
    let clawback_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x3333cccc);
    configure_agent(@f, agent_kp.public_key, true, true);

    // Register vendor agent (id=1) & worker agent (id=2) on ERC-8004 IdentityRegistry
    start_cheat_caller_address(f.id_reg.contract_address, f.vendor);
    let vendor_id = f.id_reg.register_with_token_uri("ipfs://vendor-x402");
    stop_cheat_caller_address(f.id_reg.contract_address);

    start_cheat_caller_address(f.id_reg.contract_address, f.worker);
    let worker_id = f.id_reg.register_with_token_uri("ipfs://worker-cairo");
    stop_cheat_caller_address(f.id_reg.contract_address);

    // Step 1: Private x402 API payment (25 USDC) relayed gaslessly with receipt anchor
    let x402_amt: u128 = 25_000_000;
    let x402_receipt = f
        .receipt_reg
        .compute_commitment('X402-ALPHA-01', f.token.contract_address, x402_amt, 'API_CALL', 0x71);
    let deadline: u64 = 1_760_001_000;
    let xfer_hash = f
        .vault
        .compute_transfer_intent_hash(
            agent_kp.public_key,
            0,
            f.token.contract_address,
            f.vendor,
            vendor_id,
            x402_amt,
            deadline,
            x402_receipt,
        );
    let (r1, s1) = agent_kp.sign(xfer_hash).unwrap();

    // Relayed by any third-party AVNU paymaster / x402 facilitator
    f
        .vault
        .execute_authorized_transfer(
            agent_kp.public_key,
            f.token.contract_address,
            f.vendor,
            vendor_id,
            x402_amt,
            deadline,
            x402_receipt,
            r1,
            s1,
        );
    assert(f.token.balance_of(f.vendor) == x402_amt.into(), 'VENDOR_PAID');
    assert(f.receipt_reg.verify_receipt(x402_receipt).exists, 'X402_RECEIPT_ANCHORED');
    assert(f.vault.get_remaining_epoch_budget(agent_kp.public_key) == 75_000_000, 'BUDGET_75');

    // Step 2: Agent funds ERC-8004 validation-gated VeilEscrow (40 USDC, min_score=80)
    let job_amt: u128 = 40_000_000;
    let job_receipt = f
        .receipt_reg
        .compute_commitment('JOB-AUDIT-02', f.token.contract_address, job_amt, 'ERC8183', 0x72);
    let esc_hash = f
        .vault
        .compute_escrow_intent_hash(
            agent_kp.public_key,
            1,
            f.escrow.contract_address,
            f.token.contract_address,
            job_amt,
            worker_claim_kp.public_key,
            f.validator,
            worker_id,
            80,
            deadline,
        );
    let (r2, s2) = agent_kp.sign(esc_hash).unwrap();

    let escrow_id = f
        .vault
        .execute_validated_escrow(
            agent_kp.public_key,
            f.escrow.contract_address,
            f.token.contract_address,
            job_amt,
            worker_claim_kp.public_key,
            clawback_kp.public_key,
            1_760_086_400,
            f.validator,
            worker_id,
            80,
            job_receipt,
            deadline,
            r2,
            s2,
        );
    assert(f.vault.get_remaining_epoch_budget(agent_kp.public_key) == 35_000_000, 'BUDGET_35');
    assert(f.receipt_reg.verify_receipt(job_receipt).exists, 'JOB_RECEIPT_ANCHORED');

    // Step 3: Whitelisted ERC-8004 validator posts score = 95 for worker_id
    let req_hash: u256 = 0xabcdeffedcba123456;
    f.val_reg.validation_request(f.validator, worker_id, "ipfs://job-output", req_hash);
    start_cheat_block_timestamp_global(1_760_000_120);
    start_cheat_caller_address(f.val_reg.contract_address, f.validator);
    f.val_reg.validation_response(req_hash, 95, "ipfs://proof", 0x9999, "passed");
    stop_cheat_caller_address(f.val_reg.contract_address);

    // Step 4: Worker claims 40 USDC gaslessly after validation passes
    let claim_hash = f.escrow.compute_validated_claim_hash(escrow_id, req_hash, f.worker);
    let (cr, cs) = worker_claim_kp.sign(claim_hash).unwrap();
    f.escrow.claim_validated_escrow_public(escrow_id, req_hash, f.worker, cr, cs);

    assert(f.token.balance_of(f.worker) == job_amt.into(), 'WORKER_PAID_40');
    assert(f.escrow.is_request_hash_used(req_hash), 'HASH_MARKED_USED');
    assert(f.vault.get_total_executed() == 2, 'TOTAL_EXEC_2');
}

#[test]
#[should_panic(expected: 'RECIPIENT_NOT_ALLOWED')]
fn test_cornell_ihitl_prompt_injection_to_attacker_reverts() {
    let f = setup_vault();
    let agent_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x5555);
    configure_agent(@f, agent_kp.public_key, false, true);

    let deadline = 1_760_001_000;
    let h = f
        .vault
        .compute_transfer_intent_hash(
            agent_kp.public_key, 0, f.token.contract_address, f.attacker, 0, 10_000_000, deadline, 0,
        );
    let (r, s) = agent_kp.sign(h).unwrap();
    f
        .vault
        .execute_authorized_transfer(
            agent_kp.public_key, f.token.contract_address, f.attacker, 0, 10_000_000, deadline, 0,
            r, s,
        );
}

#[test]
#[should_panic(expected: 'EXCEEDS_TX_CAP')]
fn test_cornell_ihitl_exceeding_per_tx_cap_reverts() {
    let f = setup_vault();
    let agent_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x5556);
    configure_agent(@f, agent_kp.public_key, false, true);

    let deadline = 1_760_001_000;
    // Max per tx is 50 USDC; agent tries 51 USDC
    let h = f
        .vault
        .compute_transfer_intent_hash(
            agent_kp.public_key, 0, f.token.contract_address, f.vendor, 0, 51_000_000, deadline, 0,
        );
    let (r, s) = agent_kp.sign(h).unwrap();
    f
        .vault
        .execute_authorized_transfer(
            agent_kp.public_key, f.token.contract_address, f.vendor, 0, 51_000_000, deadline, 0, r,
            s,
        );
}

#[test]
#[should_panic(expected: 'EXCEEDS_EPOCH_CAP')]
fn test_cornell_ihitl_split_drain_exceeding_subhour_epoch_reverts() {
    let f = setup_vault();
    let agent_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x5557);
    configure_agent(@f, agent_kp.public_key, false, true);
    let deadline = 1_760_001_000;

    // 2 calls of 50 USDC exhaust 100 USDC 15-minute cap
    let mut nonce: u64 = 0;
    while nonce < 2 {
        let h = f
            .vault
            .compute_transfer_intent_hash(
                agent_kp.public_key,
                nonce,
                f.token.contract_address,
                f.vendor,
                0,
                50_000_000,
                deadline,
                0,
            );
        let (r, s) = agent_kp.sign(h).unwrap();
        f
            .vault
            .execute_authorized_transfer(
                agent_kp.public_key, f.token.contract_address, f.vendor, 0, 50_000_000, deadline, 0,
                r, s,
            );
        nonce += 1;
    };

    // 3rd call for even 1 USDC inside the same 15-minute window MUST revert
    let h3 = f
        .vault
        .compute_transfer_intent_hash(
            agent_kp.public_key, 2, f.token.contract_address, f.vendor, 0, 1_000_000, deadline, 0,
        );
    let (r3, s3) = agent_kp.sign(h3).unwrap();
    f
        .vault
        .execute_authorized_transfer(
            agent_kp.public_key, f.token.contract_address, f.vendor, 0, 1_000_000, deadline, 0, r3,
            s3,
        );
}

#[test]
fn test_subhour_epoch_rollover_resets_budget_precisely() {
    let f = setup_vault();
    let agent_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x5558);
    configure_agent(@f, agent_kp.public_key, false, true);
    let deadline = 1_760_005_000;

    let h0 = f
        .vault
        .compute_transfer_intent_hash(
            agent_kp.public_key, 0, f.token.contract_address, f.vendor, 0, 50_000_000, deadline, 0,
        );
    let (r0, s0) = agent_kp.sign(h0).unwrap();
    f
        .vault
        .execute_authorized_transfer(
            agent_kp.public_key, f.token.contract_address, f.vendor, 0, 50_000_000, deadline, 0, r0,
            s0,
        );
    assert(f.vault.get_remaining_epoch_budget(agent_kp.public_key) == 50_000_000, 'HALF_LEFT');

    // Advance exactly 900s (15 min) -> full 100 USDC epoch budget restored!
    start_cheat_block_timestamp_global(1_760_000_900);
    assert(f.vault.get_remaining_epoch_budget(agent_kp.public_key) == 100_000_000, 'RESET_100');
}

#[test]
#[should_panic(expected: 'ONLY_OWNER')]
fn test_agent_cannot_self_escalate_policy_cap() {
    let f = setup_vault();
    let agent_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x5559);
    start_cheat_caller_address(f.vault.contract_address, f.attacker);
    f
        .vault
        .set_agent_policy(
            agent_kp.public_key,
            f.token.contract_address,
            999_000_000,
            999_000_000,
            60,
            1_760_086_400,
            false,
            false,
        );
}

#[test]
#[should_panic(expected: 'VAULT_PAUSED')]
fn test_owner_kill_switch_freezes_agent_immediately() {
    let f = setup_vault();
    let agent_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x555a);
    configure_agent(@f, agent_kp.public_key, false, true);

    start_cheat_caller_address(f.vault.contract_address, f.owner);
    f.vault.set_paused(true);
    stop_cheat_caller_address(f.vault.contract_address);

    let deadline = 1_760_001_000;
    let h = f
        .vault
        .compute_transfer_intent_hash(
            agent_kp.public_key, 0, f.token.contract_address, f.vendor, 0, 5_000_000, deadline, 0,
        );
    let (r, s) = agent_kp.sign(h).unwrap();
    f
        .vault
        .execute_authorized_transfer(
            agent_kp.public_key, f.token.contract_address, f.vendor, 0, 5_000_000, deadline, 0, r,
            s,
        );
}

#[test]
#[should_panic(expected: 'SESSION_INACTIVE')]
fn test_revoked_agent_session_reverts() {
    let f = setup_vault();
    let agent_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x555b);
    configure_agent(@f, agent_kp.public_key, false, true);

    start_cheat_caller_address(f.vault.contract_address, f.owner);
    f.vault.revoke_agent_session(agent_kp.public_key);
    stop_cheat_caller_address(f.vault.contract_address);

    let deadline = 1_760_001_000;
    let h = f
        .vault
        .compute_transfer_intent_hash(
            agent_kp.public_key, 0, f.token.contract_address, f.vendor, 0, 5_000_000, deadline, 0,
        );
    let (r, s) = agent_kp.sign(h).unwrap();
    f
        .vault
        .execute_authorized_transfer(
            agent_kp.public_key, f.token.contract_address, f.vendor, 0, 5_000_000, deadline, 0, r,
            s,
        );
}

#[test]
#[should_panic(expected: 'VALIDATOR_NOT_ALLOWED')]
fn test_sockpuppet_validator_in_vault_escrow_reverts() {
    let f = setup_vault();
    let agent_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x555c);
    configure_agent(@f, agent_kp.public_key, false, false);

    let deadline = 1_760_001_000;
    let h = f
        .vault
        .compute_escrow_intent_hash(
            agent_kp.public_key,
            0,
            f.escrow.contract_address,
            f.token.contract_address,
            10_000_000,
            0x123,
            f.attacker, // Not in owner's allowed_validators!
            1,
            80,
            deadline,
        );
    let (r, s) = agent_kp.sign(h).unwrap();
    f
        .vault
        .execute_validated_escrow(
            agent_kp.public_key,
            f.escrow.contract_address,
            f.token.contract_address,
            10_000_000,
            0x123,
            0x456,
            1_760_086_400,
            f.attacker,
            1,
            80,
            0,
            deadline,
            r,
            s,
        );
}

#[test]
#[should_panic(expected: 'AGENT_NOT_REGISTERED')]
fn test_unregistered_erc8004_counterparty_reverts() {
    let f = setup_vault();
    let agent_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x555d);
    configure_agent(@f, agent_kp.public_key, true, true);

    let deadline = 1_760_001_000;
    // agent_id 999 does NOT exist in ERC-8004 IdentityRegistry
    let h = f
        .vault
        .compute_transfer_intent_hash(
            agent_kp.public_key, 0, f.token.contract_address, f.vendor, 999, 5_000_000, deadline, 0,
        );
    let (r, s) = agent_kp.sign(h).unwrap();
    f
        .vault
        .execute_authorized_transfer(
            agent_kp.public_key, f.token.contract_address, f.vendor, 999, 5_000_000, deadline, 0, r,
            s,
        );
}

#[test]
#[should_panic(expected: 'INVALID_SIGNATURE')]
fn test_nonce_replay_on_authorized_transfer_reverts() {
    let f = setup_vault();
    let agent_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x555e);
    configure_agent(@f, agent_kp.public_key, false, true);
    let deadline = 1_760_001_000;

    let h = f
        .vault
        .compute_transfer_intent_hash(
            agent_kp.public_key, 0, f.token.contract_address, f.vendor, 0, 5_000_000, deadline, 0,
        );
    let (r, s) = agent_kp.sign(h).unwrap();

    f
        .vault
        .execute_authorized_transfer(
            agent_kp.public_key, f.token.contract_address, f.vendor, 0, 5_000_000, deadline, 0, r,
            s,
        );
    // Replaying the exact same signed intent MUST fail because nonce incremented to 1
    f
        .vault
        .execute_authorized_transfer(
            agent_kp.public_key, f.token.contract_address, f.vendor, 0, 5_000_000, deadline, 0, r,
            s,
        );
}

#[test]
#[should_panic(expected: 'INTENT_EXPIRED')]
fn test_expired_spend_intent_reverts() {
    let f = setup_vault();
    let agent_kp = KeyPairTrait::<felt252, felt252>::from_secret_key(0x555f);
    configure_agent(@f, agent_kp.public_key, false, true);

    let deadline = 1_759_999_000; // in the past
    let h = f
        .vault
        .compute_transfer_intent_hash(
            agent_kp.public_key, 0, f.token.contract_address, f.vendor, 0, 5_000_000, deadline, 0,
        );
    let (r, s) = agent_kp.sign(h).unwrap();
    f
        .vault
        .execute_authorized_transfer(
            agent_kp.public_key, f.token.contract_address, f.vendor, 0, 5_000_000, deadline, 0, r,
            s,
        );
}

#[test]
fn test_owner_can_withdraw_treasury_safely() {
    let f = setup_vault();
    let treasury_cold: ContractAddress = 0x9999.try_into().unwrap();
    start_cheat_caller_address(f.vault.contract_address, f.owner);
    f.vault.withdraw(f.token.contract_address, 400_000_000, treasury_cold);
    stop_cheat_caller_address(f.vault.contract_address);

    assert(f.token.balance_of(treasury_cold) == 400_000_000, 'COLD_RECEIVED');
    assert(f.vault.get_vault_balance(f.token.contract_address) == 600_000_000, 'VAULT_LEFT_600');
}
