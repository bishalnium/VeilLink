#[starknet::contract]
pub mod ReceiptRegistry {
    use core::num::traits::Zero;
    use core::poseidon::poseidon_hash_span;
    use starknet::storage::{
        Map, StorageMapReadAccess, StorageMapWriteAccess, StoragePointerReadAccess,
        StoragePointerWriteAccess,
    };
    use starknet::{ContractAddress, get_block_number, get_block_timestamp, get_caller_address};
    use crate::interfaces::IReceiptRegistry;
    use crate::types::{ReceiptRecord, domains};

    pub mod errors {
        pub const ZERO_COMMITMENT: felt252 = 'ZERO_COMMITMENT';
        pub const ALREADY_ANCHORED: felt252 = 'ALREADY_ANCHORED';
    }

    #[storage]
    struct Storage {
        receipts: Map<felt252, ReceiptRecord>,
        total_receipts: u64,
    }

    #[event]
    #[derive(Drop, starknet::Event)]
    pub enum Event {
        ReceiptAnchored: ReceiptAnchored,
    }

    #[derive(Drop, starknet::Event)]
    pub struct ReceiptAnchored {
        #[key]
        pub commitment: felt252,
        pub anchor_source: ContractAddress,
        pub anchored_at: u64,
        pub block_number: u64,
    }

    #[abi(embed_v0)]
    impl ReceiptRegistryImpl of IReceiptRegistry<ContractState> {
        /// Anchors an opaque Poseidon commitment representing a selective-disclosure
        /// payment/invoice receipt. Zero plaintext amounts or identities touch on-chain storage.
        fn anchor_receipt(ref self: ContractState, commitment: felt252) {
            assert(commitment.is_non_zero(), errors::ZERO_COMMITMENT);
            let existing = self.receipts.read(commitment);
            assert(!existing.exists, errors::ALREADY_ANCHORED);

            let anchor_source = get_caller_address();
            let anchored_at = get_block_timestamp();
            let block_number = get_block_number();

            let record = ReceiptRecord {
                anchor_source, anchored_at, block_number, exists: true,
            };
            self.receipts.write(commitment, record);
            self.total_receipts.write(self.total_receipts.read() + 1);

            self.emit(ReceiptAnchored { commitment, anchor_source, anchored_at, block_number });
        }

        fn verify_receipt(self: @ContractState, commitment: felt252) -> ReceiptRecord {
            self.receipts.read(commitment)
        }

        /// Canonical Poseidon commitment formula shared between Cairo contracts and TypeScript SDK.
        fn compute_commitment(
            self: @ContractState,
            invoice_hash: felt252,
            token: ContractAddress,
            amount: u128,
            metadata_hash: felt252,
            salt: felt252,
        ) -> felt252 {
            let token_felt: felt252 = token.into();
            let amount_felt: felt252 = amount.into();
            poseidon_hash_span(
                array![
                    domains::RECEIPT_COMMITMENT,
                    invoice_hash,
                    token_felt,
                    amount_felt,
                    metadata_hash,
                    salt,
                ]
                    .span(),
            )
        }

        fn get_total_receipts(self: @ContractState) -> u64 {
            self.total_receipts.read()
        }
    }
}
