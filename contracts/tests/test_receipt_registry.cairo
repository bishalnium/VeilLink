use core::poseidon::poseidon_hash_span;
use snforge_std::{
    ContractClassTrait, DeclareResultTrait, declare, start_cheat_block_number_global,
    start_cheat_block_timestamp_global,
};
use starknet::ContractAddress;
use veillink::interfaces::{IReceiptRegistryDispatcher, IReceiptRegistryDispatcherTrait};
use veillink::types::domains;

fn deploy_registry() -> IReceiptRegistryDispatcher {
    let contract = declare("ReceiptRegistry").unwrap().contract_class();
    let (addr, _) = contract.deploy(@array![]).unwrap();
    IReceiptRegistryDispatcher { contract_address: addr }
}

#[test]
fn test_anchor_and_verify_selective_disclosure_receipt() {
    let registry = deploy_registry();
    start_cheat_block_timestamp_global(1_760_000_100);
    start_cheat_block_number_global(424_242);

    let token: ContractAddress = 0x123456.try_into().unwrap();
    let invoice_hash: felt252 = 'INV-2026-1042';
    let amount: u128 = 5_000_000; // 0.05 strkBTC (8 decimals)
    let metadata_hash: felt252 = 'AUDIT_Q4_FREELANCE';
    let salt: felt252 = 0x998877665544332211;

    let commitment = registry
        .compute_commitment(invoice_hash, token, amount, metadata_hash, salt);

    // Cross-check canonical Poseidon formula matches SDK formula identically.
    let expected = poseidon_hash_span(
        array![
            domains::RECEIPT_COMMITMENT,
            invoice_hash,
            token.into(),
            amount.into(),
            metadata_hash,
            salt,
        ]
            .span(),
    );
    assert(commitment == expected, 'COMMITMENT_MISMATCH');

    let before = registry.verify_receipt(commitment);
    assert(!before.exists, 'SHOULD_NOT_EXIST');

    registry.anchor_receipt(commitment);

    let after = registry.verify_receipt(commitment);
    assert(after.exists, 'SHOULD_EXIST');
    assert(after.anchored_at == 1_760_000_100, 'BAD_TIMESTAMP');
    assert(after.block_number == 424_242, 'BAD_BLOCK_NUMBER');
    assert(registry.get_total_receipts() == 1, 'BAD_TOTAL_COUNT');
}

#[test]
#[should_panic(expected: 'ALREADY_ANCHORED')]
fn test_duplicate_receipt_reverts() {
    let registry = deploy_registry();
    let commitment: felt252 = 0xabcdef123456;
    registry.anchor_receipt(commitment);
    registry.anchor_receipt(commitment);
}

#[test]
#[should_panic(expected: 'ZERO_COMMITMENT')]
fn test_zero_commitment_reverts() {
    let registry = deploy_registry();
    registry.anchor_receipt(0);
}
