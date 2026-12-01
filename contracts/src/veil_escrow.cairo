#[starknet::contract]
pub mod VeilEscrow {
    use core::ecdsa::check_ecdsa_signature;
    use core::num::traits::Zero;
    use core::poseidon::poseidon_hash_span;
    use starknet::storage::{
        Map, StorageMapReadAccess, StorageMapWriteAccess, StoragePointerReadAccess,
        StoragePointerWriteAccess,
    };
    use starknet::{
        ContractAddress, get_block_timestamp, get_caller_address, get_contract_address, get_tx_info,
    };
    use crate::interfaces::{
        IErc20Dispatcher, IErc20DispatcherTrait, IReceiptRegistryDispatcher,
        IReceiptRegistryDispatcherTrait, IValidationRegistryDispatcher,
        IValidationRegistryDispatcherTrait, IVeilEscrow,
    };
    use crate::types::{Escrow, OpenNoteDeposit, actions, domains, escrow_status};

    pub mod errors {
        pub const BAD_POOL: felt252 = 'BAD_POOL';
        pub const UNTRUSTED_POOL: felt252 = 'UNTRUSTED_POOL';
        pub const INVALID_ACTION: felt252 = 'INVALID_ACTION';
        pub const INVALID_PAYLOAD: felt252 = 'INVALID_PAYLOAD';
        pub const ZERO_AMOUNT: felt252 = 'ZERO_AMOUNT';
        pub const AMOUNT_OVERFLOW: felt252 = 'AMOUNT_OVERFLOW';
        pub const ZERO_PUBKEY: felt252 = 'ZERO_PUBKEY';
        pub const ZERO_RECIPIENT: felt252 = 'ZERO_RECIPIENT';
        pub const ZERO_VALIDATOR: felt252 = 'ZERO_VALIDATOR';
        pub const INVALID_EXPIRY: felt252 = 'INVALID_EXPIRY';
        pub const ESCROW_NOT_ACTIVE: felt252 = 'ESCROW_NOT_ACTIVE';
        pub const ESCROW_EXPIRED: felt252 = 'ESCROW_EXPIRED';
        pub const ESCROW_NOT_EXPIRED: felt252 = 'ESCROW_NOT_EXPIRED';
        pub const INVALID_SIGNATURE: felt252 = 'INVALID_SIGNATURE';
        pub const TOKEN_MISMATCH: felt252 = 'TOKEN_MISMATCH';
        pub const TRANSFER_FAILED: felt252 = 'TRANSFER_FAILED';
        pub const APPROVAL_FAILED: felt252 = 'APPROVAL_FAILED';
        pub const ZERO_NOTE_ID: felt252 = 'ZERO_NOTE_ID';
        pub const VALIDATION_REQUIRED: felt252 = 'VALIDATION_REQUIRED';
        pub const NOT_VALIDATION_GATED: felt252 = 'NOT_VALIDATION_GATED';
        pub const WRONG_VALIDATOR: felt252 = 'WRONG_VALIDATOR';
        pub const WRONG_AGENT_ID: felt252 = 'WRONG_AGENT_ID';
        pub const SCORE_TOO_LOW: felt252 = 'SCORE_TOO_LOW';
        pub const STALE_VALIDATION: felt252 = 'STALE_VALIDATION';
        pub const VALIDATION_REPLAYED: felt252 = 'VALIDATION_REPLAYED';
    }

    #[storage]
    struct Storage {
        trusted_pool: ContractAddress,
        receipt_registry: ContractAddress,
        escrow_count: u64,
        escrows: Map<felt252, Escrow>,
        tracked_balances: Map<ContractAddress, u128>,
        /// Prevents replaying the same ERC-8004 `request_hash` across multiple escrows.
        used_request_hashes: Map<u256, bool>,
    }

    #[event]
    #[derive(Drop, starknet::Event)]
    pub enum Event {
        EscrowCreated: EscrowCreated,
        EscrowClaimed: EscrowClaimed,
        ValidatedEscrowReleased: ValidatedEscrowReleased,
        EscrowRefunded: EscrowRefunded,
    }

    #[derive(Drop, starknet::Event)]
    pub struct EscrowCreated {
        #[key]
        pub escrow_id: felt252,
        pub token: ContractAddress,
        pub amount: u128,
        pub claim_pubkey: felt252,
        pub expiry: u64,
        pub receipt_commitment: felt252,
        pub funded_via_strk20: bool,
        pub validation_gated: bool,
    }

    #[derive(Drop, starknet::Event)]
    pub struct EscrowClaimed {
        #[key]
        pub escrow_id: felt252,
        pub token: ContractAddress,
        pub amount: u128,
        pub claimed_to_pool: bool,
        pub receipt_commitment: felt252,
    }

    #[derive(Drop, starknet::Event)]
    pub struct ValidatedEscrowReleased {
        #[key]
        pub escrow_id: felt252,
        #[key]
        pub request_hash: u256,
        pub validator: ContractAddress,
        pub score: u8,
        pub recipient: ContractAddress,
        pub amount: u128,
    }

    #[derive(Drop, starknet::Event)]
    pub struct EscrowRefunded {
        #[key]
        pub escrow_id: felt252,
        pub token: ContractAddress,
        pub amount: u128,
        pub refunded_to_pool: bool,
    }

    #[constructor]
    fn constructor(
        ref self: ContractState,
        trusted_pool: ContractAddress,
        receipt_registry: ContractAddress,
    ) {
        self.trusted_pool.write(trusted_pool);
        self.receipt_registry.write(receipt_registry);
        self.escrow_count.write(0);
    }

    #[abi(embed_v0)]
    impl VeilEscrowImpl of IVeilEscrow<ContractState> {
        /// Canonical STRK20 anonymizer callback invoked by the Starknet Privacy Pool.
        /// Note on STRK20 v2.1 screening: pools with `OpenNoteScreeningPolicy::Required`
        /// require either pool-level `Exempt`/`Delegated` status or a screening attestation
        /// covering this contract address when returning `OpenNoteDeposit`.
        fn privacy_invoke(
            ref self: ContractState,
            action: felt252,
            token: ContractAddress,
            pool_address: ContractAddress,
            note_id: felt252,
            payload: Span<felt252>,
        ) -> Span<OpenNoteDeposit> {
            let caller = get_caller_address();
            assert(pool_address == caller, errors::BAD_POOL);

            let trusted = self.trusted_pool.read();
            if trusted.is_non_zero() {
                assert(caller == trusted, errors::UNTRUSTED_POOL);
            }

            if action == actions::DEPOSIT_ESCROW {
                assert(payload.len() == 4, errors::INVALID_PAYLOAD);
                let claim_pubkey = *payload.at(0);
                let clawback_pubkey = *payload.at(1);
                let expiry: u64 = (*payload.at(2)).try_into().expect(errors::INVALID_EXPIRY);
                let receipt_commitment = *payload.at(3);

                let erc20 = IErc20Dispatcher { contract_address: token };
                let current_balance: u128 = erc20
                    .balance_of(get_contract_address())
                    .try_into()
                    .expect(errors::AMOUNT_OVERFLOW);
                let prev_tracked = self.tracked_balances.read(token);
                assert(current_balance > prev_tracked, errors::ZERO_AMOUNT);
                let deposited_amount = current_balance - prev_tracked;

                let zero_addr: ContractAddress = 0.try_into().unwrap();
                self
                    ._create_escrow(
                        token,
                        deposited_amount,
                        claim_pubkey,
                        clawback_pubkey,
                        expiry,
                        receipt_commitment,
                        true,
                        zero_addr,
                        zero_addr,
                        0,
                        0,
                    );
                array![].span()
            } else if action == actions::CLAIM_TO_POOL {
                assert(note_id.is_non_zero(), errors::ZERO_NOTE_ID);
                let payload_len = payload.len();
                assert(payload_len == 3 || payload_len == 4, errors::INVALID_PAYLOAD);

                let escrow_id = *payload.at(0);
                let mut escrow = self.escrows.read(escrow_id);
                assert(escrow.status == escrow_status::ACTIVE, errors::ESCROW_NOT_ACTIVE);
                assert(escrow.validation_registry.is_zero(), errors::VALIDATION_REQUIRED);
                assert(escrow.token == token, errors::TOKEN_MISMATCH);
                assert(get_block_timestamp() < escrow.expiry, errors::ESCROW_EXPIRED);

                if payload_len == 3 {
                    // Mode A (SDK / MCP Agent): deterministic pre-derived `note_id` signed directly
                    let sig_r = *payload.at(1);
                    let sig_s = *payload.at(2);
                    let msg_hash = self._pool_claim_hash(escrow_id, note_id);
                    assert(
                        check_ecdsa_signature(msg_hash, escrow.claim_pubkey, sig_r, sig_s),
                        errors::INVALID_SIGNATURE,
                    );
                } else {
                    // Mode B (Wallet API `${openNoteIds[0]}` placeholder): signs over `recipient_commitment`
                    let recipient_commitment = *payload.at(1);
                    let sig_r = *payload.at(2);
                    let sig_s = *payload.at(3);
                    assert(recipient_commitment.is_non_zero(), errors::INVALID_PAYLOAD);
                    let msg_hash = self._wallet_pool_claim_hash(escrow_id, recipient_commitment);
                    assert(
                        check_ecdsa_signature(msg_hash, escrow.claim_pubkey, sig_r, sig_s),
                        errors::INVALID_SIGNATURE,
                    );
                }

                // Checks-Effects-Interactions
                escrow.status = escrow_status::CLAIMED;
                self.escrows.write(escrow_id, escrow);
                self
                    .tracked_balances
                    .write(token, self.tracked_balances.read(token) - escrow.amount);

                let erc20 = IErc20Dispatcher { contract_address: token };
                let ok = erc20.approve(pool_address, escrow.amount.into());
                assert(ok, errors::APPROVAL_FAILED);

                self
                    .emit(
                        EscrowClaimed {
                            escrow_id,
                            token,
                            amount: escrow.amount,
                            claimed_to_pool: true,
                            receipt_commitment: escrow.receipt_commitment,
                        },
                    );

                array![OpenNoteDeposit { note_id, token, amount: escrow.amount }].span()
            } else if action == actions::CLAWBACK_TO_POOL {
                assert(payload.len() == 3, errors::INVALID_PAYLOAD);
                assert(note_id.is_non_zero(), errors::ZERO_NOTE_ID);
                let escrow_id = *payload.at(0);
                let sig_r = *payload.at(1);
                let sig_s = *payload.at(2);

                let mut escrow = self.escrows.read(escrow_id);
                assert(escrow.status == escrow_status::ACTIVE, errors::ESCROW_NOT_ACTIVE);
                assert(escrow.token == token, errors::TOKEN_MISMATCH);
                assert(get_block_timestamp() >= escrow.expiry, errors::ESCROW_NOT_EXPIRED);

                let msg_hash = self._pool_clawback_hash(escrow_id, note_id);
                assert(
                    check_ecdsa_signature(msg_hash, escrow.clawback_pubkey, sig_r, sig_s),
                    errors::INVALID_SIGNATURE,
                );

                escrow.status = escrow_status::REFUNDED;
                self.escrows.write(escrow_id, escrow);
                self
                    .tracked_balances
                    .write(token, self.tracked_balances.read(token) - escrow.amount);

                let erc20 = IErc20Dispatcher { contract_address: token };
                let ok = erc20.approve(pool_address, escrow.amount.into());
                assert(ok, errors::APPROVAL_FAILED);

                self
                    .emit(
                        EscrowRefunded {
                            escrow_id, token, amount: escrow.amount, refunded_to_pool: true,
                        },
                    );

                array![OpenNoteDeposit { note_id, token, amount: escrow.amount }].span()
            } else {
                core::panic_with_felt252(errors::INVALID_ACTION)
            }
        }

        fn create_escrow_public(
            ref self: ContractState,
            token: ContractAddress,
            amount: u128,
            claim_pubkey: felt252,
            clawback_pubkey: felt252,
            expiry: u64,
            receipt_commitment: felt252,
        ) -> felt252 {
            assert(amount > 0, errors::ZERO_AMOUNT);
            let caller = get_caller_address();
            let this = get_contract_address();

            let erc20 = IErc20Dispatcher { contract_address: token };
            let ok = erc20.transfer_from(caller, this, amount.into());
            assert(ok, errors::TRANSFER_FAILED);

            let zero_addr: ContractAddress = 0.try_into().unwrap();
            self
                ._create_escrow(
                    token,
                    amount,
                    claim_pubkey,
                    clawback_pubkey,
                    expiry,
                    receipt_commitment,
                    false,
                    zero_addr,
                    zero_addr,
                    0,
                    0,
                )
        }

        fn create_validated_escrow_public(
            ref self: ContractState,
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
        ) -> felt252 {
            assert(amount > 0, errors::ZERO_AMOUNT);
            assert(validation_registry.is_non_zero(), errors::ZERO_VALIDATOR);
            assert(expected_validator.is_non_zero(), errors::ZERO_VALIDATOR);
            assert(min_validation_score > 0 && min_validation_score <= 100, errors::SCORE_TOO_LOW);

            let caller = get_caller_address();
            let this = get_contract_address();

            let erc20 = IErc20Dispatcher { contract_address: token };
            let ok = erc20.transfer_from(caller, this, amount.into());
            assert(ok, errors::TRANSFER_FAILED);

            self
                ._create_escrow(
                    token,
                    amount,
                    claim_pubkey,
                    clawback_pubkey,
                    expiry,
                    receipt_commitment,
                    false,
                    validation_registry,
                    expected_validator,
                    worker_agent_id,
                    min_validation_score,
                )
        }

        fn claim_escrow_public(
            ref self: ContractState,
            escrow_id: felt252,
            recipient: ContractAddress,
            sig_r: felt252,
            sig_s: felt252,
        ) {
            assert(recipient.is_non_zero(), errors::ZERO_RECIPIENT);
            let mut escrow = self.escrows.read(escrow_id);
            assert(escrow.status == escrow_status::ACTIVE, errors::ESCROW_NOT_ACTIVE);
            assert(escrow.validation_registry.is_zero(), errors::VALIDATION_REQUIRED);
            assert(get_block_timestamp() < escrow.expiry, errors::ESCROW_EXPIRED);

            let msg_hash = self._public_claim_hash(escrow_id, recipient);
            assert(
                check_ecdsa_signature(msg_hash, escrow.claim_pubkey, sig_r, sig_s),
                errors::INVALID_SIGNATURE,
            );

            escrow.status = escrow_status::CLAIMED;
            self.escrows.write(escrow_id, escrow);
            self
                .tracked_balances
                .write(escrow.token, self.tracked_balances.read(escrow.token) - escrow.amount);

            let erc20 = IErc20Dispatcher { contract_address: escrow.token };
            let ok = erc20.transfer(recipient, escrow.amount.into());
            assert(ok, errors::TRANSFER_FAILED);

            self
                .emit(
                    EscrowClaimed {
                        escrow_id,
                        token: escrow.token,
                        amount: escrow.amount,
                        claimed_to_pool: false,
                        receipt_commitment: escrow.receipt_commitment,
                    },
                );
        }

        fn claim_validated_escrow_public(
            ref self: ContractState,
            escrow_id: felt252,
            request_hash: u256,
            recipient: ContractAddress,
            sig_r: felt252,
            sig_s: felt252,
        ) {
            assert(recipient.is_non_zero(), errors::ZERO_RECIPIENT);
            let mut escrow = self.escrows.read(escrow_id);
            assert(escrow.status == escrow_status::ACTIVE, errors::ESCROW_NOT_ACTIVE);
            assert(escrow.validation_registry.is_non_zero(), errors::NOT_VALIDATION_GATED);
            assert(get_block_timestamp() < escrow.expiry, errors::ESCROW_EXPIRED);

            // Enforce all 4 anti-Sybil & anti-replay invariants against canonical ERC-8004 ValidationRegistry
            assert(!self.used_request_hashes.read(request_hash), errors::VALIDATION_REPLAYED);
            let val_reg = IValidationRegistryDispatcher {
                contract_address: escrow.validation_registry,
            };
            let (validator_address, agent_id, response, _resp_hash, _tag, last_update) = val_reg
                .get_validation_status(request_hash);

            assert(validator_address == escrow.expected_validator, errors::WRONG_VALIDATOR);
            if escrow.worker_agent_id > 0 {
                assert(agent_id == escrow.worker_agent_id, errors::WRONG_AGENT_ID);
            }
            assert(response >= escrow.min_validation_score, errors::SCORE_TOO_LOW);
            assert(last_update >= escrow.created_at && last_update > 0, errors::STALE_VALIDATION);

            let msg_hash = self._validated_claim_hash(escrow_id, request_hash, recipient);
            assert(
                check_ecdsa_signature(msg_hash, escrow.claim_pubkey, sig_r, sig_s),
                errors::INVALID_SIGNATURE,
            );

            // Checks-Effects-Interactions
            self.used_request_hashes.write(request_hash, true);
            escrow.status = escrow_status::CLAIMED;
            self.escrows.write(escrow_id, escrow);
            self
                .tracked_balances
                .write(escrow.token, self.tracked_balances.read(escrow.token) - escrow.amount);

            let erc20 = IErc20Dispatcher { contract_address: escrow.token };
            let ok = erc20.transfer(recipient, escrow.amount.into());
            assert(ok, errors::TRANSFER_FAILED);

            self
                .emit(
                    ValidatedEscrowReleased {
                        escrow_id,
                        request_hash,
                        validator: validator_address,
                        score: response,
                        recipient,
                        amount: escrow.amount,
                    },
                );
            self
                .emit(
                    EscrowClaimed {
                        escrow_id,
                        token: escrow.token,
                        amount: escrow.amount,
                        claimed_to_pool: false,
                        receipt_commitment: escrow.receipt_commitment,
                    },
                );
        }

        fn refund_escrow_public(
            ref self: ContractState,
            escrow_id: felt252,
            refund_recipient: ContractAddress,
            sig_r: felt252,
            sig_s: felt252,
        ) {
            assert(refund_recipient.is_non_zero(), errors::ZERO_RECIPIENT);
            let mut escrow = self.escrows.read(escrow_id);
            assert(escrow.status == escrow_status::ACTIVE, errors::ESCROW_NOT_ACTIVE);
            assert(get_block_timestamp() >= escrow.expiry, errors::ESCROW_NOT_EXPIRED);

            let msg_hash = self._public_clawback_hash(escrow_id, refund_recipient);
            assert(
                check_ecdsa_signature(msg_hash, escrow.clawback_pubkey, sig_r, sig_s),
                errors::INVALID_SIGNATURE,
            );

            escrow.status = escrow_status::REFUNDED;
            self.escrows.write(escrow_id, escrow);
            self
                .tracked_balances
                .write(escrow.token, self.tracked_balances.read(escrow.token) - escrow.amount);

            let erc20 = IErc20Dispatcher { contract_address: escrow.token };
            let ok = erc20.transfer(refund_recipient, escrow.amount.into());
            assert(ok, errors::TRANSFER_FAILED);

            self
                .emit(
                    EscrowRefunded {
                        escrow_id,
                        token: escrow.token,
                        amount: escrow.amount,
                        refunded_to_pool: false,
                    },
                );
        }

        fn get_escrow(self: @ContractState, escrow_id: felt252) -> Escrow {
            self.escrows.read(escrow_id)
        }

        fn get_escrow_count(self: @ContractState) -> u64 {
            self.escrow_count.read()
        }

        fn is_request_hash_used(self: @ContractState, request_hash: u256) -> bool {
            self.used_request_hashes.read(request_hash)
        }

        fn get_trusted_pool(self: @ContractState) -> ContractAddress {
            self.trusted_pool.read()
        }

        fn get_receipt_registry(self: @ContractState) -> ContractAddress {
            self.receipt_registry.read()
        }

        fn compute_claim_message_hash(
            self: @ContractState, escrow_id: felt252, recipient: ContractAddress,
        ) -> felt252 {
            self._public_claim_hash(escrow_id, recipient)
        }

        fn compute_pool_claim_message_hash(
            self: @ContractState, escrow_id: felt252, note_id: felt252,
        ) -> felt252 {
            self._pool_claim_hash(escrow_id, note_id)
        }

        fn compute_wallet_pool_claim_hash(
            self: @ContractState, escrow_id: felt252, recipient_commitment: felt252,
        ) -> felt252 {
            self._wallet_pool_claim_hash(escrow_id, recipient_commitment)
        }

        fn compute_validated_claim_hash(
            self: @ContractState, escrow_id: felt252, request_hash: u256, recipient: ContractAddress,
        ) -> felt252 {
            self._validated_claim_hash(escrow_id, request_hash, recipient)
        }
    }

    #[generate_trait]
    impl InternalImpl of InternalTrait {
        fn _create_escrow(
            ref self: ContractState,
            token: ContractAddress,
            amount: u128,
            claim_pubkey: felt252,
            clawback_pubkey: felt252,
            expiry: u64,
            receipt_commitment: felt252,
            funded_via_strk20: bool,
            validation_registry: ContractAddress,
            expected_validator: ContractAddress,
            worker_agent_id: u256,
            min_validation_score: u8,
        ) -> felt252 {
            assert(amount > 0, errors::ZERO_AMOUNT);
            assert(claim_pubkey.is_non_zero(), errors::ZERO_PUBKEY);
            assert(clawback_pubkey.is_non_zero(), errors::ZERO_PUBKEY);
            let now = get_block_timestamp();
            assert(expiry > now, errors::INVALID_EXPIRY);

            let nonce = self.escrow_count.read() + 1;
            self.escrow_count.write(nonce);

            let token_felt: felt252 = token.into();
            let amount_felt: felt252 = amount.into();
            let nonce_felt: felt252 = nonce.into();
            let contract_felt: felt252 = get_contract_address().into();

            let escrow_id = poseidon_hash_span(
                array![contract_felt, token_felt, amount_felt, claim_pubkey, nonce_felt].span(),
            );

            let escrow = Escrow {
                token,
                amount,
                claim_pubkey,
                clawback_pubkey,
                expiry,
                created_at: now,
                receipt_commitment,
                status: escrow_status::ACTIVE,
                funded_via_strk20,
                validation_registry,
                expected_validator,
                worker_agent_id,
                min_validation_score,
            };

            self.escrows.write(escrow_id, escrow);
            self.tracked_balances.write(token, self.tracked_balances.read(token) + amount);

            if receipt_commitment.is_non_zero() {
                let registry_addr = self.receipt_registry.read();
                if registry_addr.is_non_zero() {
                    let registry = IReceiptRegistryDispatcher { contract_address: registry_addr };
                    registry.anchor_receipt(receipt_commitment);
                }
            }

            self
                .emit(
                    EscrowCreated {
                        escrow_id,
                        token,
                        amount,
                        claim_pubkey,
                        expiry,
                        receipt_commitment,
                        funded_via_strk20,
                        validation_gated: validation_registry.is_non_zero(),
                    },
                );

            escrow_id
        }

        fn _public_claim_hash(
            self: @ContractState, escrow_id: felt252, recipient: ContractAddress,
        ) -> felt252 {
            let recipient_felt: felt252 = recipient.into();
            let contract_felt: felt252 = get_contract_address().into();
            let chain_id = get_tx_info().unbox().chain_id;
            poseidon_hash_span(
                array![domains::ESCROW_CLAIM, escrow_id, recipient_felt, contract_felt, chain_id]
                    .span(),
            )
        }

        fn _pool_claim_hash(
            self: @ContractState, escrow_id: felt252, note_id: felt252,
        ) -> felt252 {
            let contract_felt: felt252 = get_contract_address().into();
            let chain_id = get_tx_info().unbox().chain_id;
            poseidon_hash_span(
                array![domains::ESCROW_CLAIM_POOL, escrow_id, note_id, contract_felt, chain_id]
                    .span(),
            )
        }

        fn _wallet_pool_claim_hash(
            self: @ContractState, escrow_id: felt252, recipient_commitment: felt252,
        ) -> felt252 {
            let contract_felt: felt252 = get_contract_address().into();
            let chain_id = get_tx_info().unbox().chain_id;
            poseidon_hash_span(
                array![
                    domains::ESCROW_CLAIM_WALLET,
                    escrow_id,
                    recipient_commitment,
                    contract_felt,
                    chain_id,
                ]
                    .span(),
            )
        }

        fn _validated_claim_hash(
            self: @ContractState, escrow_id: felt252, request_hash: u256, recipient: ContractAddress,
        ) -> felt252 {
            let recipient_felt: felt252 = recipient.into();
            let contract_felt: felt252 = get_contract_address().into();
            let chain_id = get_tx_info().unbox().chain_id;
            poseidon_hash_span(
                array![
                    domains::ESCROW_CLAIM_VALIDATED,
                    escrow_id,
                    request_hash.low.into(),
                    request_hash.high.into(),
                    recipient_felt,
                    contract_felt,
                    chain_id,
                ]
                    .span(),
            )
        }

        fn _public_clawback_hash(
            self: @ContractState, escrow_id: felt252, refund_recipient: ContractAddress,
        ) -> felt252 {
            let recipient_felt: felt252 = refund_recipient.into();
            let contract_felt: felt252 = get_contract_address().into();
            let chain_id = get_tx_info().unbox().chain_id;
            poseidon_hash_span(
                array![domains::ESCROW_CLAWBACK, escrow_id, recipient_felt, contract_felt, chain_id]
                    .span(),
            )
        }

        fn _pool_clawback_hash(
            self: @ContractState, escrow_id: felt252, note_id: felt252,
        ) -> felt252 {
            let contract_felt: felt252 = get_contract_address().into();
            let chain_id = get_tx_info().unbox().chain_id;
            poseidon_hash_span(
                array![domains::ESCROW_CLAWBACK_POOL, escrow_id, note_id, contract_felt, chain_id]
                    .span(),
            )
        }
    }
}
