#[starknet::contract]
pub mod MockIdentityRegistry {
    use starknet::storage::{
        Map, StorageMapReadAccess, StorageMapWriteAccess, StoragePointerReadAccess,
        StoragePointerWriteAccess,
    };
    use starknet::{ContractAddress, get_caller_address};
    use crate::interfaces::IIdentityRegistry;

    #[storage]
    struct Storage {
        next_agent_id: u256,
        agent_wallets: Map<u256, ContractAddress>,
        agent_exists_map: Map<u256, bool>,
    }

    #[abi(embed_v0)]
    impl MockIdentityRegistryImpl of IIdentityRegistry<ContractState> {
        fn register_with_token_uri(ref self: ContractState, token_uri: ByteArray) -> u256 {
            let _ = token_uri;
            let id = self.next_agent_id.read() + 1;
            self.next_agent_id.write(id);
            self.agent_exists_map.write(id, true);
            self.agent_wallets.write(id, get_caller_address());
            id
        }

        fn agent_exists(self: @ContractState, agent_id: u256) -> bool {
            self.agent_exists_map.read(agent_id)
        }

        fn get_agent_wallet(self: @ContractState, agent_id: u256) -> ContractAddress {
            self.agent_wallets.read(agent_id)
        }

        fn total_agents(self: @ContractState) -> u256 {
            self.next_agent_id.read()
        }
    }
}

#[starknet::contract]
pub mod MockValidationRegistry {
    use starknet::storage::{Map, StorageMapReadAccess, StorageMapWriteAccess};
    use starknet::{ContractAddress, get_block_timestamp, get_caller_address};
    use crate::interfaces::IValidationRegistry;

    #[derive(Copy, Drop, Serde, starknet::Store)]
    struct StoredValidation {
        validator_address: ContractAddress,
        agent_id: u256,
        response: u8,
        response_hash: u256,
        last_update: u64,
        has_request: bool,
        has_response: bool,
    }

    #[storage]
    struct Storage {
        validations: Map<u256, StoredValidation>,
    }

    #[abi(embed_v0)]
    impl MockValidationRegistryImpl of IValidationRegistry<ContractState> {
        fn validation_request(
            ref self: ContractState,
            validator_address: ContractAddress,
            agent_id: u256,
            request_uri: ByteArray,
            request_hash: u256,
        ) {
            let _ = request_uri;
            let existing = self.validations.read(request_hash);
            assert(!existing.has_request, 'REQUEST_EXISTS');
            self
                .validations
                .write(
                    request_hash,
                    StoredValidation {
                        validator_address,
                        agent_id,
                        response: 0,
                        response_hash: 0,
                        last_update: 0,
                        has_request: true,
                        has_response: false,
                    },
                );
        }

        fn validation_response(
            ref self: ContractState,
            request_hash: u256,
            response: u8,
            response_uri: ByteArray,
            response_hash: u256,
            tag: ByteArray,
        ) {
            let _ = response_uri;
            let _ = tag;
            let mut rec = self.validations.read(request_hash);
            assert(rec.has_request, 'NO_REQUEST');
            assert(!rec.has_response, 'ALREADY_RESPONDED');
            assert(get_caller_address() == rec.validator_address, 'ONLY_VALIDATOR');
            assert(response <= 100, 'SCORE_OUT_OF_RANGE');

            rec.response = response;
            rec.response_hash = response_hash;
            rec.last_update = get_block_timestamp();
            rec.has_response = true;
            self.validations.write(request_hash, rec);
        }

        fn get_validation_status(
            self: @ContractState, request_hash: u256,
        ) -> (ContractAddress, u256, u8, u256, ByteArray, u64) {
            let rec = self.validations.read(request_hash);
            (
                rec.validator_address,
                rec.agent_id,
                rec.response,
                rec.response_hash,
                "verified",
                rec.last_update,
            )
        }
    }
}
