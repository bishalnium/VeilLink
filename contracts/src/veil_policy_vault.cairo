#[starknet::contract]
pub mod VeilPolicyVault {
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
        IErc20Dispatcher, IErc20DispatcherTrait, IIdentityRegistryDispatcher,
        IIdentityRegistryDispatcherTrait, IReceiptRegistryDispatcher,
        IReceiptRegistryDispatcherTrait, IVeilEscrowDispatcher, IVeilEscrowDispatcherTrait,
        IVeilPolicyVault,
    };
    use crate::types::{AgentPolicy, domains};

    pub mod errors {
        pub const ONLY_OWNER: felt252 = 'ONLY_OWNER';
        pub const VAULT_PAUSED: felt252 = 'VAULT_PAUSED';
        pub const ZERO_ADDRESS: felt252 = 'ZERO_ADDRESS';
        pub const ZERO_AMOUNT: felt252 = 'ZERO_AMOUNT';
        pub const ZERO_PUBKEY: felt252 = 'ZERO_PUBKEY';
        pub const INVALID_POLICY: felt252 = 'INVALID_POLICY';
        pub const SESSION_INACTIVE: felt252 = 'SESSION_INACTIVE';
        pub const SESSION_EXPIRED: felt252 = 'SESSION_EXPIRED';
        pub const INTENT_EXPIRED: felt252 = 'INTENT_EXPIRED';
        pub const TOKEN_NOT_ALLOWED: felt252 = 'TOKEN_NOT_ALLOWED';
        pub const EXCEEDS_TX_CAP: felt252 = 'EXCEEDS_TX_CAP';
        pub const EXCEEDS_EPOCH_CAP: felt252 = 'EXCEEDS_EPOCH_CAP';
        pub const RECIPIENT_NOT_ALLOWED: felt252 = 'RECIPIENT_NOT_ALLOWED';
        pub const VALIDATOR_NOT_ALLOWED: felt252 = 'VALIDATOR_NOT_ALLOWED';
        pub const AGENT_NOT_REGISTERED: felt252 = 'AGENT_NOT_REGISTERED';
        pub const INSUFFICIENT_VAULT_BAL: felt252 = 'INSUFFICIENT_VAULT_BAL';
        pub const INVALID_SIGNATURE: felt252 = 'INVALID_SIGNATURE';
        pub const TRANSFER_FAILED: felt252 = 'TRANSFER_FAILED';
        pub const APPROVAL_FAILED: felt252 = 'APPROVAL_FAILED';
    }

    #[storage]
    struct Storage {
        owner: ContractAddress,
        identity_registry: ContractAddress,
        validation_registry: ContractAddress,
        receipt_registry: ContractAddress,
        paused: bool,
        total_executed: u64,
        policies: Map<felt252, AgentPolicy>,
        allowed_recipients: Map<ContractAddress, bool>,
        allowed_validators: Map<ContractAddress, bool>,
        vault_balances: Map<ContractAddress, u128>,
    }

    #[event]
    #[derive(Drop, starknet::Event)]
    pub enum Event {
        VaultDeposited: VaultDeposited,
        VaultWithdrawn: VaultWithdrawn,
        AgentPolicyUpdated: AgentPolicyUpdated,
        AgentSessionRevoked: AgentSessionRevoked,
        RecipientAllowlistUpdated: RecipientAllowlistUpdated,
        ValidatorAllowlistUpdated: ValidatorAllowlistUpdated,
        VaultPauseToggled: VaultPauseToggled,
        AuthorizedTransferExecuted: AuthorizedTransferExecuted,
        ValidatedEscrowFunded: ValidatedEscrowFunded,
    }

    #[derive(Drop, starknet::Event)]
    pub struct VaultDeposited {
        #[key]
        pub token: ContractAddress,
        pub amount: u128,
        pub new_balance: u128,
    }

    #[derive(Drop, starknet::Event)]
    pub struct VaultWithdrawn {
        #[key]
        pub token: ContractAddress,
        pub amount: u128,
        pub to: ContractAddress,
    }

    #[derive(Drop, starknet::Event)]
    pub struct AgentPolicyUpdated {
        #[key]
        pub agent_pubkey: felt252,
        pub token: ContractAddress,
        pub max_per_tx: u128,
        pub epoch_limit: u128,
        pub epoch_duration: u64,
        pub valid_until: u64,
    }

    #[derive(Drop, starknet::Event)]
    pub struct AgentSessionRevoked {
        #[key]
        pub agent_pubkey: felt252,
    }

    #[derive(Drop, starknet::Event)]
    pub struct RecipientAllowlistUpdated {
        #[key]
        pub recipient: ContractAddress,
        pub allowed: bool,
    }

    #[derive(Drop, starknet::Event)]
    pub struct ValidatorAllowlistUpdated {
        #[key]
        pub validator: ContractAddress,
        pub allowed: bool,
    }

    #[derive(Drop, starknet::Event)]
    pub struct VaultPauseToggled {
        pub paused: bool,
    }

    #[derive(Drop, starknet::Event)]
    pub struct AuthorizedTransferExecuted {
        #[key]
        pub agent_pubkey: felt252,
        pub token: ContractAddress,
        pub recipient: ContractAddress,
        pub amount: u128,
        pub nonce: u64,
        pub receipt_commitment: felt252,
    }

    #[derive(Drop, starknet::Event)]
    pub struct ValidatedEscrowFunded {
        #[key]
        pub agent_pubkey: felt252,
        #[key]
        pub escrow_id: felt252,
        pub token: ContractAddress,
        pub amount: u128,
        pub expected_validator: ContractAddress,
        pub worker_agent_id: u256,
    }

    #[constructor]
    fn constructor(
        ref self: ContractState,
        owner: ContractAddress,
        identity_registry: ContractAddress,
        validation_registry: ContractAddress,
        receipt_registry: ContractAddress,
    ) {
        assert(owner.is_non_zero(), errors::ZERO_ADDRESS);
        self.owner.write(owner);
        self.identity_registry.write(identity_registry);
        self.validation_registry.write(validation_registry);
        self.receipt_registry.write(receipt_registry);
        self.paused.write(false);
        self.total_executed.write(0);
    }

    #[abi(embed_v0)]
    impl VeilPolicyVaultImpl of IVeilPolicyVault<ContractState> {
        fn deposit(ref self: ContractState, token: ContractAddress, amount: u128) {
            assert(token.is_non_zero(), errors::ZERO_ADDRESS);
            assert(amount > 0, errors::ZERO_AMOUNT);
            let caller = get_caller_address();
            let this = get_contract_address();

            let erc20 = IErc20Dispatcher { contract_address: token };
            let ok = erc20.transfer_from(caller, this, amount.into());
            assert(ok, errors::TRANSFER_FAILED);

            let new_balance = self.vault_balances.read(token) + amount;
            self.vault_balances.write(token, new_balance);
            self.emit(VaultDeposited { token, amount, new_balance });
        }

        fn withdraw(
            ref self: ContractState, token: ContractAddress, amount: u128, to: ContractAddress,
        ) {
            self._assert_owner();
            assert(to.is_non_zero(), errors::ZERO_ADDRESS);
            assert(amount > 0, errors::ZERO_AMOUNT);
            let bal = self.vault_balances.read(token);
            assert(bal >= amount, errors::INSUFFICIENT_VAULT_BAL);

            self.vault_balances.write(token, bal - amount);
            let erc20 = IErc20Dispatcher { contract_address: token };
            let ok = erc20.transfer(to, amount.into());
            assert(ok, errors::TRANSFER_FAILED);
            self.emit(VaultWithdrawn { token, amount, to });
        }

        fn set_agent_policy(
            ref self: ContractState,
            agent_pubkey: felt252,
            token: ContractAddress,
            max_per_tx: u128,
            epoch_limit: u128,
            epoch_duration: u64,
            valid_until: u64,
            require_erc8004_identity: bool,
            require_allowlisted_recipient: bool,
        ) {
            self._assert_owner();
            assert(agent_pubkey.is_non_zero(), errors::ZERO_PUBKEY);
            assert(token.is_non_zero(), errors::ZERO_ADDRESS);
            assert(
                max_per_tx > 0 && epoch_limit >= max_per_tx && epoch_duration > 0,
                errors::INVALID_POLICY,
            );
            let now = get_block_timestamp();
            assert(valid_until > now, errors::INVALID_POLICY);

            let prev = self.policies.read(agent_pubkey);
            let policy = AgentPolicy {
                token,
                max_per_tx,
                epoch_limit,
                epoch_duration,
                epoch_start: now,
                spent_in_epoch: 0,
                valid_until,
                require_erc8004_identity,
                require_allowlisted_recipient,
                active: true,
                nonce: prev.nonce,
            };
            self.policies.write(agent_pubkey, policy);
            self
                .emit(
                    AgentPolicyUpdated {
                        agent_pubkey, token, max_per_tx, epoch_limit, epoch_duration, valid_until,
                    },
                );
        }

        fn revoke_agent_session(ref self: ContractState, agent_pubkey: felt252) {
            self._assert_owner();
            let mut policy = self.policies.read(agent_pubkey);
            policy.active = false;
            self.policies.write(agent_pubkey, policy);
            self.emit(AgentSessionRevoked { agent_pubkey });
        }

        fn set_recipient_allowed(
            ref self: ContractState, recipient: ContractAddress, allowed: bool,
        ) {
            self._assert_owner();
            assert(recipient.is_non_zero(), errors::ZERO_ADDRESS);
            self.allowed_recipients.write(recipient, allowed);
            self.emit(RecipientAllowlistUpdated { recipient, allowed });
        }

        fn set_validator_allowed(
            ref self: ContractState, validator: ContractAddress, allowed: bool,
        ) {
            self._assert_owner();
            assert(validator.is_non_zero(), errors::ZERO_ADDRESS);
            self.allowed_validators.write(validator, allowed);
            self.emit(ValidatorAllowlistUpdated { validator, allowed });
        }

        fn set_paused(ref self: ContractState, paused: bool) {
            self._assert_owner();
            self.paused.write(paused);
            self.emit(VaultPauseToggled { paused });
        }

        fn execute_authorized_transfer(
            ref self: ContractState,
            agent_pubkey: felt252,
            token: ContractAddress,
            recipient: ContractAddress,
            recipient_agent_id: u256,
            amount: u128,
            deadline: u64,
            receipt_commitment: felt252,
            sig_r: felt252,
            sig_s: felt252,
        ) {
            assert(!self.paused.read(), errors::VAULT_PAUSED);
            assert(recipient.is_non_zero(), errors::ZERO_ADDRESS);
            assert(amount > 0, errors::ZERO_AMOUNT);

            let mut policy = self.policies.read(agent_pubkey);
            let now = get_block_timestamp();
            assert(policy.active, errors::SESSION_INACTIVE);
            assert(now <= policy.valid_until, errors::SESSION_EXPIRED);
            assert(now <= deadline, errors::INTENT_EXPIRED);
            assert(policy.token == token, errors::TOKEN_NOT_ALLOWED);
            assert(amount <= policy.max_per_tx, errors::EXCEEDS_TX_CAP);

            if policy.require_allowlisted_recipient {
                assert(self.allowed_recipients.read(recipient), errors::RECIPIENT_NOT_ALLOWED);
            }

            if policy.require_erc8004_identity {
                let id_reg = self.identity_registry.read();
                assert(id_reg.is_non_zero(), errors::AGENT_NOT_REGISTERED);
                let registry = IIdentityRegistryDispatcher { contract_address: id_reg };
                assert(registry.agent_exists(recipient_agent_id), errors::AGENT_NOT_REGISTERED);
            }

            // Exact execution-phase rolling epoch spend accounting (impossible in __validate__)
            if now >= policy.epoch_start + policy.epoch_duration {
                policy.epoch_start = now;
                policy.spent_in_epoch = 0;
            }
            assert(policy.spent_in_epoch + amount <= policy.epoch_limit, errors::EXCEEDS_EPOCH_CAP);

            let bal = self.vault_balances.read(token);
            assert(bal >= amount, errors::INSUFFICIENT_VAULT_BAL);

            let current_nonce = policy.nonce;
            let msg_hash = self
                ._transfer_intent_hash(
                    agent_pubkey,
                    current_nonce,
                    token,
                    recipient,
                    recipient_agent_id,
                    amount,
                    deadline,
                    receipt_commitment,
                );
            assert(
                check_ecdsa_signature(msg_hash, agent_pubkey, sig_r, sig_s),
                errors::INVALID_SIGNATURE,
            );

            // Checks-Effects-Interactions
            policy.spent_in_epoch += amount;
            policy.nonce = current_nonce + 1;
            self.policies.write(agent_pubkey, policy);
            self.vault_balances.write(token, bal - amount);
            self.total_executed.write(self.total_executed.read() + 1);

            let erc20 = IErc20Dispatcher { contract_address: token };
            let ok = erc20.transfer(recipient, amount.into());
            assert(ok, errors::TRANSFER_FAILED);

            if receipt_commitment.is_non_zero() {
                let reg_addr = self.receipt_registry.read();
                if reg_addr.is_non_zero() {
                    let reg = IReceiptRegistryDispatcher { contract_address: reg_addr };
                    reg.anchor_receipt(receipt_commitment);
                }
            }

            self
                .emit(
                    AuthorizedTransferExecuted {
                        agent_pubkey,
                        token,
                        recipient,
                        amount,
                        nonce: current_nonce,
                        receipt_commitment,
                    },
                );
        }

        fn execute_validated_escrow(
            ref self: ContractState,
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
        ) -> felt252 {
            assert(!self.paused.read(), errors::VAULT_PAUSED);
            assert(veil_escrow.is_non_zero(), errors::ZERO_ADDRESS);
            assert(expected_validator.is_non_zero(), errors::ZERO_ADDRESS);
            assert(amount > 0, errors::ZERO_AMOUNT);

            let mut policy = self.policies.read(agent_pubkey);
            let now = get_block_timestamp();
            assert(policy.active, errors::SESSION_INACTIVE);
            assert(now <= policy.valid_until, errors::SESSION_EXPIRED);
            assert(now <= deadline, errors::INTENT_EXPIRED);
            assert(policy.token == token, errors::TOKEN_NOT_ALLOWED);
            assert(amount <= policy.max_per_tx, errors::EXCEEDS_TX_CAP);

            // Prevent Sybil self-validation: validator MUST be owner-whitelisted!
            assert(self.allowed_validators.read(expected_validator), errors::VALIDATOR_NOT_ALLOWED);

            if policy.require_erc8004_identity {
                let id_reg = self.identity_registry.read();
                assert(id_reg.is_non_zero(), errors::AGENT_NOT_REGISTERED);
                let registry = IIdentityRegistryDispatcher { contract_address: id_reg };
                assert(registry.agent_exists(worker_agent_id), errors::AGENT_NOT_REGISTERED);
            }

            if now >= policy.epoch_start + policy.epoch_duration {
                policy.epoch_start = now;
                policy.spent_in_epoch = 0;
            }
            assert(policy.spent_in_epoch + amount <= policy.epoch_limit, errors::EXCEEDS_EPOCH_CAP);

            let bal = self.vault_balances.read(token);
            assert(bal >= amount, errors::INSUFFICIENT_VAULT_BAL);

            let current_nonce = policy.nonce;
            let msg_hash = self
                ._escrow_intent_hash(
                    agent_pubkey,
                    current_nonce,
                    veil_escrow,
                    token,
                    amount,
                    claim_pubkey,
                    expected_validator,
                    worker_agent_id,
                    min_validation_score,
                    deadline,
                );
            assert(
                check_ecdsa_signature(msg_hash, agent_pubkey, sig_r, sig_s),
                errors::INVALID_SIGNATURE,
            );

            // Checks-Effects-Interactions
            policy.spent_in_epoch += amount;
            policy.nonce = current_nonce + 1;
            self.policies.write(agent_pubkey, policy);
            self.vault_balances.write(token, bal - amount);
            self.total_executed.write(self.total_executed.read() + 1);

            let erc20 = IErc20Dispatcher { contract_address: token };
            let ok = erc20.approve(veil_escrow, amount.into());
            assert(ok, errors::APPROVAL_FAILED);

            let escrow_disp = IVeilEscrowDispatcher { contract_address: veil_escrow };
            let escrow_id = escrow_disp
                .create_validated_escrow_public(
                    token,
                    amount,
                    claim_pubkey,
                    clawback_pubkey,
                    expiry,
                    self.validation_registry.read(),
                    expected_validator,
                    worker_agent_id,
                    min_validation_score,
                    receipt_commitment,
                );

            self
                .emit(
                    ValidatedEscrowFunded {
                        agent_pubkey,
                        escrow_id,
                        token,
                        amount,
                        expected_validator,
                        worker_agent_id,
                    },
                );

            escrow_id
        }

        fn get_owner(self: @ContractState) -> ContractAddress {
            self.owner.read()
        }

        fn get_identity_registry(self: @ContractState) -> ContractAddress {
            self.identity_registry.read()
        }

        fn get_validation_registry(self: @ContractState) -> ContractAddress {
            self.validation_registry.read()
        }

        fn get_receipt_registry(self: @ContractState) -> ContractAddress {
            self.receipt_registry.read()
        }

        fn is_paused(self: @ContractState) -> bool {
            self.paused.read()
        }

        fn is_recipient_allowed(self: @ContractState, recipient: ContractAddress) -> bool {
            self.allowed_recipients.read(recipient)
        }

        fn is_validator_allowed(self: @ContractState, validator: ContractAddress) -> bool {
            self.allowed_validators.read(validator)
        }

        fn get_policy(self: @ContractState, agent_pubkey: felt252) -> AgentPolicy {
            self.policies.read(agent_pubkey)
        }

        fn get_remaining_epoch_budget(self: @ContractState, agent_pubkey: felt252) -> u128 {
            let policy = self.policies.read(agent_pubkey);
            if !policy.active {
                return 0;
            }
            let now = get_block_timestamp();
            if now >= policy.epoch_start + policy.epoch_duration {
                return policy.epoch_limit;
            }
            if policy.epoch_limit <= policy.spent_in_epoch {
                return 0;
            }
            policy.epoch_limit - policy.spent_in_epoch
        }

        fn get_vault_balance(self: @ContractState, token: ContractAddress) -> u128 {
            self.vault_balances.read(token)
        }

        fn get_total_executed(self: @ContractState) -> u64 {
            self.total_executed.read()
        }

        fn compute_transfer_intent_hash(
            self: @ContractState,
            agent_pubkey: felt252,
            nonce: u64,
            token: ContractAddress,
            recipient: ContractAddress,
            recipient_agent_id: u256,
            amount: u128,
            deadline: u64,
            receipt_commitment: felt252,
        ) -> felt252 {
            self
                ._transfer_intent_hash(
                    agent_pubkey,
                    nonce,
                    token,
                    recipient,
                    recipient_agent_id,
                    amount,
                    deadline,
                    receipt_commitment,
                )
        }

        fn compute_escrow_intent_hash(
            self: @ContractState,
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
        ) -> felt252 {
            self
                ._escrow_intent_hash(
                    agent_pubkey,
                    nonce,
                    veil_escrow,
                    token,
                    amount,
                    claim_pubkey,
                    expected_validator,
                    worker_agent_id,
                    min_validation_score,
                    deadline,
                )
        }
    }

    #[generate_trait]
    impl InternalImpl of InternalTrait {
        fn _assert_owner(self: @ContractState) {
            assert(get_caller_address() == self.owner.read(), errors::ONLY_OWNER);
        }

        fn _transfer_intent_hash(
            self: @ContractState,
            agent_pubkey: felt252,
            nonce: u64,
            token: ContractAddress,
            recipient: ContractAddress,
            recipient_agent_id: u256,
            amount: u128,
            deadline: u64,
            receipt_commitment: felt252,
        ) -> felt252 {
            let contract_felt: felt252 = get_contract_address().into();
            let chain_id = get_tx_info().unbox().chain_id;
            poseidon_hash_span(
                array![
                    domains::VAULT_TRANSFER_INTENT,
                    agent_pubkey,
                    nonce.into(),
                    token.into(),
                    recipient.into(),
                    recipient_agent_id.low.into(),
                    recipient_agent_id.high.into(),
                    amount.into(),
                    deadline.into(),
                    receipt_commitment,
                    contract_felt,
                    chain_id,
                ]
                    .span(),
            )
        }

        fn _escrow_intent_hash(
            self: @ContractState,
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
        ) -> felt252 {
            let contract_felt: felt252 = get_contract_address().into();
            let chain_id = get_tx_info().unbox().chain_id;
            poseidon_hash_span(
                array![
                    domains::VAULT_ESCROW_INTENT,
                    agent_pubkey,
                    nonce.into(),
                    veil_escrow.into(),
                    token.into(),
                    amount.into(),
                    claim_pubkey,
                    expected_validator.into(),
                    worker_agent_id.low.into(),
                    worker_agent_id.high.into(),
                    min_validation_score.into(),
                    deadline.into(),
                    contract_felt,
                    chain_id,
                ]
                    .span(),
            )
        }
    }
}
