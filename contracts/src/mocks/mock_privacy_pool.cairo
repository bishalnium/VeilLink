use starknet::ContractAddress;
use crate::types::OpenNoteDeposit;

#[starknet::interface]
pub trait IPrivacyAnonymizer<TState> {
    fn privacy_invoke(
        ref self: TState,
        action: felt252,
        token: ContractAddress,
        pool_address: ContractAddress,
        note_id: felt252,
        payload: Span<felt252>,
    ) -> Span<OpenNoteDeposit>;
}

#[starknet::interface]
pub trait IMockPrivacyPool<TState> {
    /// Simulates the canonical STRK20 Privacy Pool phase order:
    /// 1. Withdraws `withdraw_amount` from pool to `anonymizer` (if > 0)
    /// 2. Calls `anonymizer.privacy_invoke(action, token, pool_address, note_id, payload)`
    /// 3. Pulls every returned `OpenNoteDeposit` back into the pool via `transfer_from`
    ///    and credits `open_note_balances[note_id]`.
    fn execute_strk20_invoke(
        ref self: TState,
        anonymizer: ContractAddress,
        action: felt252,
        token: ContractAddress,
        withdraw_amount: u128,
        note_id: felt252,
        payload: Span<felt252>,
    ) -> Span<OpenNoteDeposit>;

    fn get_filled_note_amount(self: @TState, note_id: felt252) -> u128;
}

#[starknet::contract]
pub mod MockPrivacyPool {
    use starknet::storage::{Map, StorageMapReadAccess, StorageMapWriteAccess};
    use starknet::{ContractAddress, get_contract_address};
    use crate::interfaces::{IErc20Dispatcher, IErc20DispatcherTrait};
    use crate::types::OpenNoteDeposit;
    use super::{IMockPrivacyPool, IPrivacyAnonymizerDispatcher, IPrivacyAnonymizerDispatcherTrait};

    #[storage]
    struct Storage {
        filled_notes: Map<felt252, u128>,
    }

    #[abi(embed_v0)]
    impl MockPrivacyPoolImpl of IMockPrivacyPool<ContractState> {
        fn execute_strk20_invoke(
            ref self: ContractState,
            anonymizer: ContractAddress,
            action: felt252,
            token: ContractAddress,
            withdraw_amount: u128,
            note_id: felt252,
            payload: Span<felt252>,
        ) -> Span<OpenNoteDeposit> {
            let this = get_contract_address();
            let erc20 = IErc20Dispatcher { contract_address: token };

            if withdraw_amount > 0 {
                let ok = erc20.transfer(anonymizer, withdraw_amount.into());
                assert(ok, 'POOL_WITHDRAW_FAILED');
            }

            let target = IPrivacyAnonymizerDispatcher { contract_address: anonymizer };
            let deposits = target.privacy_invoke(action, token, this, note_id, payload);

            let mut i: usize = 0;
            while i < deposits.len() {
                let dep = *deposits.at(i);
                let dep_token = IErc20Dispatcher { contract_address: dep.token };
                let ok = dep_token.transfer_from(anonymizer, this, dep.amount.into());
                assert(ok, 'POOL_RESHIELD_FAILED');
                let prev = self.filled_notes.read(dep.note_id);
                self.filled_notes.write(dep.note_id, prev + dep.amount);
                i += 1;
            };

            deposits
        }

        fn get_filled_note_amount(self: @ContractState, note_id: felt252) -> u128 {
            self.filled_notes.read(note_id)
        }
    }
}
