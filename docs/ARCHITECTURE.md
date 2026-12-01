# VeilLink — Technical Architecture & Privacy Matrix

## 1. Core Architecture (Two Primitives Extending `starknet-agentic`)

VeilLink provides an execution-phase **Agent Spend Firewall** (`VeilPolicyVault.cairo`) and **Proof-of-Work Escrow** (`VeilEscrow.cairo`) that compose directly with `keep-starknet-strange/starknet-agentic`'s canonical `ERC-8004` registries, `x402` payment flows, AVNU SNIP-29 Paymaster, and optional `STRK20` shielded pool.

```mermaid
flowchart LR
  Owner["Human Treasury Owner"] -->|"set_policy / set_paused / allowlists"| Vault["VeilPolicyVault.cairo (Spend Firewall)"]
  Agent["AI Agent (Groq Qwen / MCP)"] -->|"Signed SpendIntent (Off-chain)"| Relayer["x402 Facilitator / AVNU Paymaster"]
  Relayer -->|"execute_authorized_transfer / execute_validated_escrow"| Vault
  Vault -->|"owner_of(agent_id)"| ID["Canonical ERC-8004 IdentityRegistry"]
  Vault -->|"deposit + 4-check gate"| Escrow["VeilEscrow.cairo (Proof-of-Work Escrow)"]
  Vault -->|"anchor_receipt"| Registry["ReceiptRegistry.cairo"]
  Val["Whitelisted ERC-8004 Validator"] -->|"validation_response(score >= min)"| ValReg["Canonical ERC-8004 ValidationRegistry"]
  Escrow -->|"get_validation_status(request_hash)"| ValReg
  Pool["Optional: STRK20 PrivacyPool"] <-.->|"privacy_invoke (Mode A & Mode B)"| Escrow
```

---

## 2. Why Execution-Phase `VeilPolicyVault` Instead of `__validate__`

Starknet's native `__validate__` entrypoint has two protocol constraints:
1. **No external contract calls:** `__validate__` cannot query live `ERC-8004 IdentityRegistry` state.
2. **Timestamp rounding:** `get_block_timestamp()` inside `__validate__` is rounded to the nearest hour, preventing exact sub-hour rolling caps.

Implementing `VeilPolicyVault.cairo` as an execution-phase treasury vault solves both:
- Works alongside **any** Starknet wallet or `starknet-agentic` account without replacing the user's account contract.
- Enforces **exact sub-hour rolling epoch windows** (e.g., `epoch_duration = 900s`) using execution-phase timestamps.
- Performs live cross-contract checks against canonical `ERC-8004 IdentityRegistry.owner_of(agent_id)`.
- Relays spends gaslessly via any `x402` facilitator or AVNU Paymaster verifying domain-separated Stark ECDSA signatures (`VEILLINK_VAULT_TX_V1` / `VEILLINK_VAULT_ESC_V1`).

---

## 3. Four-Check Anti-Sybil Gate (`VeilEscrow.claim_validated_escrow_public`)

When an agent funds a proof-of-work job escrow via `VeilPolicyVault.execute_validated_escrow`, `VeilEscrow` stores `(expected_validator, worker_agent_id, min_validation_score, created_at)`. Release queries canonical `IValidationRegistry.get_validation_status(request_hash)` and enforces all four invariants in Cairo:

1. **Whitelisted Validator Match:** `validator_address == escrow.expected_validator` (blocks sockpuppet validators).
2. **Worker Identity Match:** `agent_id == escrow.worker_agent_id`.
3. **Quality Threshold:** `response >= escrow.min_validation_score` (and `last_update > 0`).
4. **Freshness & Replay Protection:** `last_update >= escrow.created_at` AND `!used_request_hashes[request_hash]` (marked `true` on release so a single validation cannot unlock two escrows).

---

## 4. Optional Supporting Feature: STRK20 `privacy_invoke` (Mode A + Mode B)

For teams that want to hide agent spend graphs, `VeilEscrow.cairo` supports optional `STRK20` `privacy_invoke` settlement in two modes:
- **Mode A (3-felt payload `[escrow_id, sig_r, sig_s]`):** For direct SDK/CLI callers who pre-derive `open_note_id`.
- **Mode B (4-felt payload `[escrow_id, recipient_commitment, sig_r, sig_s]`):** Signs `recipient_commitment` instead of `open_note_id` and verifies `open_note_owner == recipient_commitment` in Cairo, allowing Wallet API `${openNoteIds[0]}` placeholder substitution at prove time.

---

## 5. Honest Public vs. Private Matrix

| Flow | Sender Identity | Recipient Identity | Amount Visibility | Invoice / Memo |
|---|---|---|---|---|
| **Spend Firewall (`x402` API Payment)** | Vault address (pooled treasury) | Whitelisted vendor address | Fixed denomination tier (e.g. `$5.00 USDC`) | **Private** (salted Poseidon hash in `ReceiptRegistry`) |
| **Proof-of-Work Escrow (`ERC-8004`)** | Vault address | Worker payout address | Visible in escrow | **Private** (Poseidon hash + off-chain proof URI) |
| **Optional STRK20 Private Settlement (`privacy_invoke`)** | **Hidden** (pool severs depositor address) | **Hidden** (re-shielded into new note) | **Visible at pool boundary** (mitigated by fixed denominations) | **Private** (salted Poseidon hash) |
| **Selective-Disclosure Audit Receipt** | Disclosed only to chosen auditor | Disclosed only to chosen auditor | Disclosed only to chosen auditor | Verifiable via `ReceiptRegistry.verify_receipt(commitment)` |
