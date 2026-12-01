#[starknet::contract]
pub mod VeilVesting {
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
        IReceiptRegistryDispatcherTrait, IVeilVesting,
    };
    use crate::types::{OpenNoteDeposit, VestingStream, actions, domains};

    pub mod errors {
        pub const BAD_POOL: felt252 = 'BAD_POOL';
        pub const UNTRUSTED_POOL: felt252 = 'UNTRUSTED_POOL';
        pub const INVALID_ACTION: felt252 = 'INVALID_ACTION';
        pub const INVALID_PAYLOAD: felt252 = 'INVALID_PAYLOAD';
        pub const ZERO_AMOUNT: felt252 = 'ZERO_AMOUNT';
        pub const AMOUNT_OVERFLOW: felt252 = 'AMOUNT_OVERFLOW';
        pub const ZERO_PUBKEY: felt252 = 'ZERO_PUBKEY';
        pub const ZERO_RECIPIENT: felt252 = 'ZERO_RECIPIENT';
        pub const INVALID_SCHEDULE: felt252 = 'INVALID_SCHEDULE';
        pub const INVALID_MILESTONES: felt252 = 'INVALID_MILESTONES';
        pub const STREAM_NOT_FOUND: felt252 = 'STREAM_NOT_FOUND';
        pub const STREAM_CANCELLED: felt252 = 'STREAM_CANCELLED';
        pub const NOT_MILESTONE_MODE: felt252 = 'NOT_MILESTONE_MODE';
        pub const NOTHING_TO_CLAIM: felt252 = 'NOTHING_TO_CLAIM';
        pub const NOTHING_TO_REFUND: felt252 = 'NOTHING_TO_REFUND';
        pub const INVALID_SIGNATURE: felt252 = 'INVALID_SIGNATURE';
        pub const TOKEN_MISMATCH: felt252 = 'TOKEN_MISMATCH';
        pub const TRANSFER_FAILED: felt252 = 'TRANSFER_FAILED';
        pub const APPROVAL_FAILED: felt252 = 'APPROVAL_FAILED';
        pub const ZERO_NOTE_ID: felt252 = 'ZERO_NOTE_ID';
    }

    #[storage]
    struct Storage {
        trusted_pool: ContractAddress,
        receipt_registry: ContractAddress,
        stream_count: u64,
        streams: Map<felt252, VestingStream>,
        tracked_balances: Map<ContractAddress, u128>,
    }

    #[event]
    #[derive(Drop, starknet::Event)]
    pub enum Event {
        StreamCreated: StreamCreated,
        MilestonesApproved: MilestonesApproved,
        StreamClaimed: StreamClaimed,
        StreamCancelled: StreamCancelled,
    }

    #[derive(Drop, starknet::Event)]
    pub struct StreamCreated {
        #[key]
        pub stream_id: felt252,
        pub token: ContractAddress,
        pub total_amount: u128,
        pub is_milestone_mode: bool,
        pub milestone_count: u8,
        pub receipt_commitment: felt252,
        pub funded_via_strk20: bool,
    }

    #[derive(Drop, starknet::Event)]
    pub struct MilestonesApproved {
        #[key]
        pub stream_id: felt252,
        pub approved_milestones: u8,
    }

    #[derive(Drop, starknet::Event)]
    pub struct StreamClaimed {
        #[key]
        pub stream_id: felt252,
        pub amount: u128,
        pub total_claimed: u128,
        pub claimed_to_pool: bool,
    }

    #[derive(Drop, starknet::Event)]
    pub struct StreamCancelled {
        #[key]
        pub stream_id: felt252,
        pub refunded_amount: u128,
        pub remaining_vested: u128,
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
        self.stream_count.write(0);
    }

    #[abi(embed_v0)]
    impl VeilVestingImpl of IVeilVesting<ContractState> {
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

            if action == actions::FUND_VESTING {
                assert(payload.len() == 8, errors::INVALID_PAYLOAD);
                let sender_pubkey = *payload.at(0);
                let recipient_pubkey = *payload.at(1);
                let start_time: u64 = (*payload.at(2)).try_into().expect(errors::INVALID_SCHEDULE);
                let cliff_time: u64 = (*payload.at(3)).try_into().expect(errors::INVALID_SCHEDULE);
                let end_time: u64 = (*payload.at(4)).try_into().expect(errors::INVALID_SCHEDULE);
                let milestone_count: u8 = (*payload.at(5))
                    .try_into()
                    .expect(errors::INVALID_MILESTONES);
                let is_milestone_mode: bool = *payload.at(6) != 0;
                let receipt_commitment = *payload.at(7);

                let erc20 = IErc20Dispatcher { contract_address: token };
                let current_balance: u128 = erc20
                    .balance_of(get_contract_address())
                    .try_into()
                    .expect(errors::AMOUNT_OVERFLOW);
                let prev_tracked = self.tracked_balances.read(token);
                assert(current_balance > prev_tracked, errors::ZERO_AMOUNT);
                let deposited_amount = current_balance - prev_tracked;

                self
                    ._create_stream(
                        token,
                        deposited_amount,
                        sender_pubkey,
                        recipient_pubkey,
                        start_time,
                        cliff_time,
                        end_time,
                        milestone_count,
                        is_milestone_mode,
                        receipt_commitment,
                        true,
                    );
                array![].span()
            } else if action == actions::CLAIM_VESTING_TO_POOL {
                assert(payload.len() == 3, errors::INVALID_PAYLOAD);
                assert(note_id.is_non_zero(), errors::ZERO_NOTE_ID);
                let stream_id = *payload.at(0);
                let sig_r = *payload.at(1);
                let sig_s = *payload.at(2);

                let mut stream = self.streams.read(stream_id);
                assert(stream.total_amount > 0, errors::STREAM_NOT_FOUND);
                assert(stream.token == token, errors::TOKEN_MISMATCH);

                let claimable = self._compute_claimable(@stream);
                assert(claimable > 0, errors::NOTHING_TO_CLAIM);

                let msg_hash = self._pool_claim_hash(stream_id, stream.claim_nonce, note_id);
                assert(
                    check_ecdsa_signature(msg_hash, stream.recipient_pubkey, sig_r, sig_s),
                    errors::INVALID_SIGNATURE,
                );

                stream.claimed_amount += claimable;
                stream.claim_nonce += 1;
                self.streams.write(stream_id, stream);
                self
                    .tracked_balances
                    .write(token, self.tracked_balances.read(token) - claimable);

                let erc20 = IErc20Dispatcher { contract_address: token };
                let ok = erc20.approve(pool_address, claimable.into());
                assert(ok, errors::APPROVAL_FAILED);

                self
                    .emit(
                        StreamClaimed {
                            stream_id,
                            amount: claimable,
                            total_claimed: stream.claimed_amount,
                            claimed_to_pool: true,
                        },
                    );

                array![OpenNoteDeposit { note_id, token, amount: claimable }].span()
            } else if action == actions::CANCEL_VESTING_TO_POOL {
                assert(payload.len() == 3, errors::INVALID_PAYLOAD);
                assert(note_id.is_non_zero(), errors::ZERO_NOTE_ID);
                let stream_id = *payload.at(0);
                let sig_r = *payload.at(1);
                let sig_s = *payload.at(2);

                let mut stream = self.streams.read(stream_id);
                assert(stream.total_amount > 0, errors::STREAM_NOT_FOUND);
                assert(!stream.cancelled, errors::STREAM_CANCELLED);
                assert(stream.token == token, errors::TOKEN_MISMATCH);

                let msg_hash = self._pool_cancel_hash(stream_id, note_id);
                assert(
                    check_ecdsa_signature(msg_hash, stream.sender_pubkey, sig_r, sig_s),
                    errors::INVALID_SIGNATURE,
                );

                let vested = self._compute_vested(@stream);
                assert(stream.total_amount > vested, errors::NOTHING_TO_REFUND);
                let refund_amount = stream.total_amount - vested;

                // Lock total_amount down to already-vested funds so contributor never loses earned pay.
                stream.total_amount = vested;
                stream.cancelled = true;
                self.streams.write(stream_id, stream);
                self
                    .tracked_balances
                    .write(token, self.tracked_balances.read(token) - refund_amount);

                let erc20 = IErc20Dispatcher { contract_address: token };
                let ok = erc20.approve(pool_address, refund_amount.into());
                assert(ok, errors::APPROVAL_FAILED);

                self
                    .emit(
                        StreamCancelled {
                            stream_id,
                            refunded_amount: refund_amount,
                            remaining_vested: vested - stream.claimed_amount,
                            refunded_to_pool: true,
                        },
                    );

                array![OpenNoteDeposit { note_id, token, amount: refund_amount }].span()
            } else {
                core::panic_with_felt252(errors::INVALID_ACTION)
            }
        }

        fn create_stream_public(
            ref self: ContractState,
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
        ) -> felt252 {
            assert(total_amount > 0, errors::ZERO_AMOUNT);
            let caller = get_caller_address();
            let this = get_contract_address();

            let erc20 = IErc20Dispatcher { contract_address: token };
            let ok = erc20.transfer_from(caller, this, total_amount.into());
            assert(ok, errors::TRANSFER_FAILED);

            self
                ._create_stream(
                    token,
                    total_amount,
                    sender_pubkey,
                    recipient_pubkey,
                    start_time,
                    cliff_time,
                    end_time,
                    milestone_count,
                    is_milestone_mode,
                    receipt_commitment,
                    false,
                )
        }

        fn approve_milestones(
            ref self: ContractState,
            stream_id: felt252,
            new_approved_count: u8,
            sig_r: felt252,
            sig_s: felt252,
        ) {
            let mut stream = self.streams.read(stream_id);
            assert(stream.total_amount > 0, errors::STREAM_NOT_FOUND);
            assert(!stream.cancelled, errors::STREAM_CANCELLED);
            assert(stream.is_milestone_mode, errors::NOT_MILESTONE_MODE);
            assert(
                new_approved_count > stream.approved_milestones
                    && new_approved_count <= stream.milestone_count,
                errors::INVALID_MILESTONES,
            );

            let msg_hash = self._approve_milestone_hash(stream_id, new_approved_count);
            assert(
                check_ecdsa_signature(msg_hash, stream.sender_pubkey, sig_r, sig_s),
                errors::INVALID_SIGNATURE,
            );

            stream.approved_milestones = new_approved_count;
            self.streams.write(stream_id, stream);

            self.emit(MilestonesApproved { stream_id, approved_milestones: new_approved_count });
        }

        fn claim_vested_public(
            ref self: ContractState,
            stream_id: felt252,
            recipient: ContractAddress,
            sig_r: felt252,
            sig_s: felt252,
        ) -> u128 {
            assert(recipient.is_non_zero(), errors::ZERO_RECIPIENT);
            let mut stream = self.streams.read(stream_id);
            assert(stream.total_amount > 0, errors::STREAM_NOT_FOUND);

            let claimable = self._compute_claimable(@stream);
            assert(claimable > 0, errors::NOTHING_TO_CLAIM);

            let msg_hash = self._public_claim_hash(stream_id, stream.claim_nonce, recipient);
            assert(
                check_ecdsa_signature(msg_hash, stream.recipient_pubkey, sig_r, sig_s),
                errors::INVALID_SIGNATURE,
            );

            stream.claimed_amount += claimable;
            stream.claim_nonce += 1;
            self.streams.write(stream_id, stream);
            self
                .tracked_balances
                .write(stream.token, self.tracked_balances.read(stream.token) - claimable);

            let erc20 = IErc20Dispatcher { contract_address: stream.token };
            let ok = erc20.transfer(recipient, claimable.into());
            assert(ok, errors::TRANSFER_FAILED);

            self
                .emit(
                    StreamClaimed {
                        stream_id,
                        amount: claimable,
                        total_claimed: stream.claimed_amount,
                        claimed_to_pool: false,
                    },
                );

            claimable
        }

        fn cancel_stream_public(
            ref self: ContractState,
            stream_id: felt252,
            refund_recipient: ContractAddress,
            sig_r: felt252,
            sig_s: felt252,
        ) -> u128 {
            assert(refund_recipient.is_non_zero(), errors::ZERO_RECIPIENT);
            let mut stream = self.streams.read(stream_id);
            assert(stream.total_amount > 0, errors::STREAM_NOT_FOUND);
            assert(!stream.cancelled, errors::STREAM_CANCELLED);

            let msg_hash = self._public_cancel_hash(stream_id, refund_recipient);
            assert(
                check_ecdsa_signature(msg_hash, stream.sender_pubkey, sig_r, sig_s),
                errors::INVALID_SIGNATURE,
            );

            let vested = self._compute_vested(@stream);
            assert(stream.total_amount > vested, errors::NOTHING_TO_REFUND);
            let refund_amount = stream.total_amount - vested;

            stream.total_amount = vested;
            stream.cancelled = true;
            self.streams.write(stream_id, stream);
            self
                .tracked_balances
                .write(stream.token, self.tracked_balances.read(stream.token) - refund_amount);

            let erc20 = IErc20Dispatcher { contract_address: stream.token };
            let ok = erc20.transfer(refund_recipient, refund_amount.into());
            assert(ok, errors::TRANSFER_FAILED);

            self
                .emit(
                    StreamCancelled {
                        stream_id,
                        refunded_amount: refund_amount,
                        remaining_vested: vested - stream.claimed_amount,
                        refunded_to_pool: false,
                    },
                );

            refund_amount
        }

        fn get_stream(self: @ContractState, stream_id: felt252) -> VestingStream {
            self.streams.read(stream_id)
        }

        fn get_claimable_amount(self: @ContractState, stream_id: felt252) -> u128 {
            let stream = self.streams.read(stream_id);
            if stream.total_amount == 0 {
                return 0;
            }
            self._compute_claimable(@stream)
        }

        fn get_stream_count(self: @ContractState) -> u64 {
            self.stream_count.read()
        }

        fn compute_vesting_claim_hash(
            self: @ContractState, stream_id: felt252, claim_nonce: u64, recipient: ContractAddress,
        ) -> felt252 {
            self._public_claim_hash(stream_id, claim_nonce, recipient)
        }
    }

    #[generate_trait]
    impl InternalImpl of InternalTrait {
        fn _create_stream(
            ref self: ContractState,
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
            funded_via_strk20: bool,
        ) -> felt252 {
            assert(total_amount > 0, errors::ZERO_AMOUNT);
            assert(sender_pubkey.is_non_zero(), errors::ZERO_PUBKEY);
            assert(recipient_pubkey.is_non_zero(), errors::ZERO_PUBKEY);

            if is_milestone_mode {
                assert(milestone_count > 0 && milestone_count <= 20, errors::INVALID_MILESTONES);
            } else {
                assert(
                    end_time > start_time && cliff_time >= start_time && cliff_time <= end_time,
                    errors::INVALID_SCHEDULE,
                );
            }

            let nonce = self.stream_count.read() + 1;
            self.stream_count.write(nonce);

            let contract_felt: felt252 = get_contract_address().into();
            let token_felt: felt252 = token.into();
            let amount_felt: felt252 = total_amount.into();
            let nonce_felt: felt252 = nonce.into();
            let stream_id = poseidon_hash_span(
                array![contract_felt, token_felt, amount_felt, recipient_pubkey, nonce_felt].span(),
            );

            let stream = VestingStream {
                token,
                total_amount,
                claimed_amount: 0,
                sender_pubkey,
                recipient_pubkey,
                start_time,
                cliff_time,
                end_time,
                milestone_count,
                approved_milestones: 0,
                is_milestone_mode,
                cancelled: false,
                claim_nonce: 0,
                receipt_commitment,
                funded_via_strk20,
            };

            self.streams.write(stream_id, stream);
            self.tracked_balances.write(token, self.tracked_balances.read(token) + total_amount);

            if receipt_commitment.is_non_zero() {
                let registry_addr = self.receipt_registry.read();
                if registry_addr.is_non_zero() {
                    let registry = IReceiptRegistryDispatcher { contract_address: registry_addr };
                    registry.anchor_receipt(receipt_commitment);
                }
            }

            self
                .emit(
                    StreamCreated {
                        stream_id,
                        token,
                        total_amount,
                        is_milestone_mode,
                        milestone_count,
                        receipt_commitment,
                        funded_via_strk20,
                    },
                );

            stream_id
        }

        fn _compute_vested(self: @ContractState, stream: @VestingStream) -> u128 {
            if *stream.cancelled {
                // Upon cancellation, total_amount was capped to the exact vested amount at cancel time.
                return *stream.total_amount;
            }
            if *stream.is_milestone_mode {
                if *stream.approved_milestones >= *stream.milestone_count {
                    return *stream.total_amount;
                }
                let num: u256 = (*stream.total_amount).into() * (*stream.approved_milestones).into();
                let den: u256 = (*stream.milestone_count).into();
                (num / den).try_into().unwrap()
            } else {
                let now = get_block_timestamp();
                if now < *stream.cliff_time {
                    return 0;
                }
                if now >= *stream.end_time {
                    return *stream.total_amount;
                }
                let elapsed: u256 = (now - *stream.start_time).into();
                let duration: u256 = (*stream.end_time - *stream.start_time).into();
                let num: u256 = (*stream.total_amount).into() * elapsed;
                (num / duration).try_into().unwrap()
            }
        }

        fn _compute_claimable(self: @ContractState, stream: @VestingStream) -> u128 {
            let vested = self._compute_vested(stream);
            if vested <= *stream.claimed_amount {
                return 0;
            }
            vested - *stream.claimed_amount
        }

        fn _public_claim_hash(
            self: @ContractState, stream_id: felt252, claim_nonce: u64, recipient: ContractAddress,
        ) -> felt252 {
            let nonce_felt: felt252 = claim_nonce.into();
            let recipient_felt: felt252 = recipient.into();
            let contract_felt: felt252 = get_contract_address().into();
            let chain_id = get_tx_info().unbox().chain_id;
            poseidon_hash_span(
                array![
                    domains::VESTING_CLAIM,
                    stream_id,
                    nonce_felt,
                    recipient_felt,
                    contract_felt,
                    chain_id,
                ]
                    .span(),
            )
        }

        fn _pool_claim_hash(
            self: @ContractState, stream_id: felt252, claim_nonce: u64, note_id: felt252,
        ) -> felt252 {
            let nonce_felt: felt252 = claim_nonce.into();
            let contract_felt: felt252 = get_contract_address().into();
            let chain_id = get_tx_info().unbox().chain_id;
            poseidon_hash_span(
                array![
                    domains::VESTING_CLAIM_POOL,
                    stream_id,
                    nonce_felt,
                    note_id,
                    contract_felt,
                    chain_id,
                ]
                    .span(),
            )
        }

        fn _approve_milestone_hash(
            self: @ContractState, stream_id: felt252, new_approved_count: u8,
        ) -> felt252 {
            let count_felt: felt252 = new_approved_count.into();
            let contract_felt: felt252 = get_contract_address().into();
            let chain_id = get_tx_info().unbox().chain_id;
            poseidon_hash_span(
                array![domains::VESTING_APPROVE, stream_id, count_felt, contract_felt, chain_id]
                    .span(),
            )
        }

        fn _public_cancel_hash(
            self: @ContractState, stream_id: felt252, refund_recipient: ContractAddress,
        ) -> felt252 {
            let recipient_felt: felt252 = refund_recipient.into();
            let contract_felt: felt252 = get_contract_address().into();
            let chain_id = get_tx_info().unbox().chain_id;
            poseidon_hash_span(
                array![domains::VESTING_CANCEL, stream_id, recipient_felt, contract_felt, chain_id]
                    .span(),
            )
        }

        fn _pool_cancel_hash(
            self: @ContractState, stream_id: felt252, note_id: felt252,
        ) -> felt252 {
            let contract_felt: felt252 = get_contract_address().into();
            let chain_id = get_tx_info().unbox().chain_id;
            poseidon_hash_span(
                array![domains::VESTING_CANCEL_POOL, stream_id, note_id, contract_felt, chain_id]
                    .span(),
            )
        }
    }
}
