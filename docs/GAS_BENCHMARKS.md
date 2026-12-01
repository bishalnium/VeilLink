# VeilLink v2.0 — Cairo Gas & Resource Benchmarks

All metrics below were measured directly from `snforge test --detailed-resources` on **Scarb `2.18.0` (`cairo 2.18.0`, `sierra 1.8.0`)** and **Starknet Foundry `0.63.0`** with **36 / 36 passing tests (0 failed)** including **5 × 256-run fuzz suites (1,280 total fuzz executions)**.

> Note: Starknet Foundry integration test totals include fixture contract deployment (`Deploy: 1..6`) in addition to the target entrypoint execution. Look at `sierra gas` and syscall counts for exact execution envelopes.

## 1. Core Protocol Execution & Security Benchmarks

| Test Case / Protocol Flow | L1 Gas | L1 Data Gas | L2 Gas | Sierra Gas | Syscalls (Read / Write / Call) | Status |
|---|---:|---:|---:|---:|---:|---|
| `test_anchor_and_verify_selective_disclosure_receipt` | ~0 | ~576 | ~3,652,608 | 1,606,768 | 14R / 5W / 5C | PASS |
| `test_duplicate_receipt_reverts` | ~0 | ~480 | ~2,753,090 | 1,109,250 | 9R / 5W / 2C | PASS |
| `test_untrusted_caller_cannot_call_privacy_invoke` | ~0 | ~1,056 | ~4,868,158 | 2,054,158 | 1R / 8W / 1C | PASS |
| `test_relayer_front_running_recipient_redirect_is_blocked` | ~0 | ~2,016 | ~11,929,076 | 5,038,756 | 24R / 34W / 6C | PASS |
| `test_wallet_api_placeholder_mode_solves_open_note_signature_deadlock` (STRK20 Mode B) | ~0 | ~2,016 | ~14,238,559 | 7,307,279 | 50R / 54W / 12C | PASS |
| `test_strk20_end_to_end_shielded_deposit_and_reshield_claim` (STRK20 Mode A) | ~0 | ~2,112 | ~14,794,989 | 7,461,709 | 52R / 54W / 13C | PASS |
| `test_strk20_deposit_and_gasless_public_claim_via_paymaster` | ~0 | ~2,592 | ~17,813,103 | 8,433,983 | 74R / 54W / 16C | PASS |
| `test_clawback_after_expiry_works_without_exposing_sender_address` | ~0 | ~2,112 | ~14,593,249 | 7,265,089 | 50R / 54W / 11C | PASS |
| `test_cornell_ihitl_prompt_injection_to_attacker_reverts` | ~0 | ~2,688 | ~15,514,550 | 6,542,550 | 36R / 38W / 9C | PASS |
| `test_cornell_ihitl_exceeding_per_tx_cap_reverts` | ~0 | ~2,688 | ~15,500,480 | 6,528,480 | 35R / 38W / 9C | PASS |
| `test_cornell_ihitl_split_drain_exceeding_subhour_epoch_reverts` | ~0 | ~3,072 | ~21,380,738 | 10,708,578 | 74R / 72W / 15C | PASS |
| `test_subhour_epoch_rollover_resets_budget_precisely` | ~0 | ~3,072 | ~19,184,906 | 8,558,826 | 64R / 55W / 12C | PASS |
| `test_owner_kill_switch_freezes_agent_immediately` | ~0 | ~2,784 | ~16,122,620 | 6,733,260 | 25R / 39W / 10C | PASS |
| `test_erc8004_sockpuppet_validator_rejected` | ~0 | ~2,976 | ~18,518,750 | 7,608,430 | 52R / 52W / 9C | PASS |
| `test_erc8004_stale_validation_before_escrow_creation_rejected` | ~0 | ~2,976 | ~18,203,244 | 7,292,924 | 52R / 52W / 9C | PASS |
| `test_erc8004_mismatched_worker_agent_id_rejected` | ~0 | ~2,976 | ~18,201,314 | 7,290,994 | 52R / 52W / 9C | PASS |
| `test_erc8004_request_hash_replay_across_two_escrows_rejected` | ~0 | ~4,224 | ~29,041,471 | 12,746,431 | 82R / 98W / 16C | PASS |
| `test_linear_vesting_cliff_partial_claim_and_safe_cancel` | ~0 | ~2,304 | ~18,745,639 | 10,582,759 | 99R / 75W / 14C | PASS |
| `test_milestone_escrow_approval_and_strk20_claim` | ~0 | ~3,360 | ~23,501,566 | 10,891,086 | 107R / 76W / 17C | PASS |
| `test_full_5_step_autonomous_agent_commerce_lifecycle` (Full E2E: PolicyVault + x402 + ERC-8004 + Receipt) | ~0 | ~6,624 | ~46,869,121 | 21,082,321 | 169R / 148W / 37C | PASS |

## 2. Property Fuzzing Benchmarks (`1,280` Total Runs)

| Fuzz Invariant Suite | Runs | L1 Data Gas (Mean) | L2 Gas (Mean) | L2 Gas (Std Dev) | Invariant Verified |
|---|---:|---:|---:|---:|---|
| `fuzz_policy_vault_budget_conservation` | 256 | ~2,208 | ~15,727,399 | ~4,379 | `spent_in_epoch <= epoch_limit` & vault balance conservation under arbitrary valid/oversized attempts |
| `fuzz_concurrent_escrows_conserve_exact_balances` | 256 | ~2,400 | ~17,874,660 | ~5,366 | Parallel escrow deposits/claims never overdraw or leak dust |
| `fuzz_linear_vesting_monotonic_and_bounded` | 256 | ~1,632 | ~10,802,328 | ~10,616 | Linear vesting payout is strictly monotonic in `t` and bounded by `total_amount` |
| `fuzz_milestone_vesting_exact_full_payout_on_final_milestone` | 256 | ~1,920 | ~13,351,668 | ~5,020 | Final milestone settles exact remainder without rounding dust |
| `fuzz_receipt_commitment_collision_sensitivity` | 256 | ~96 | ~694,339 | ~5,476 | Any single-bit mutation in invoice/amount/salt alters Poseidon commitment |

## 3. Reproducing Locally

```bash
cd contracts
snforge test --detailed-resources
```
