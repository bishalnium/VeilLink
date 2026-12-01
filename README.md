# VeilLink — Spending Firewall & Proof-of-Work Escrow for Starknet AI Agents

> **Give your agent a budget, not your keys.**  
> The missing on-chain safety and job-escrow layer extending [`keep-starknet-strange/starknet-agentic`](https://github.com/keep-starknet-strange/starknet-agentic) (`ERC-8004` + `x402` + AVNU Paymaster + optional `STRK20` private settlement).

[![Cairo](https://img.shields.io/badge/Cairo-2.x-orange.svg)](https://www.cairo-lang.org/)
[![Snforge Tests](https://img.shields.io/badge/snforge-36%2F36%20passing%20%2B%201%2C280%20fuzz-brightgreen.svg)](docs/GAS_BENCHMARKS.md)
[![Packages](https://img.shields.io/badge/TypeScript-widget%20%7C%20x402%20%7C%20mcp--server-blue.svg)](#monorepo-layout)

---

## The Problem

Teams want AI agents on Starknet to pay `x402` APIs, hire sub-agents, and pay contractors autonomously. Today there are only two options:
- Hand the agent an unrestricted wallet key — one prompt injection or bug drains the entire balance.
- Require a human to approve every transaction — defeating autonomous operation.

Starknet's native account abstraction (`__validate__`) cannot call external contracts like `ERC-8004 IdentityRegistry` and rounds timestamps to the nearest hour. There is no standard, open, execution-phase spending firewall and proof-of-work escrow for Starknet agents.

---

## The Solution: Two Core Primitives

### 1. Agent Spend Firewall (`VeilPolicyVault.cairo`)
A non-custodial vault where the human owner sets rules enforced directly in Cairo contract state (not in LLM prompts):
- **Per-transaction cap** (e.g., max `$50 USDC` per spend)
- **Rolling sub-hour epoch budget** (e.g., max `$100 USDC` per 15 minutes using exact execution-phase timestamps)
- **Recipient & validator allowlists** (any unapproved destination reverts on-chain with `RECIPIENT_NOT_ALLOWED`)
- **Live canonical `ERC-8004 IdentityRegistry` verification** of agent counterparties
- **Instant owner-only kill switch** (`set_paused(true)`) + gasless spend relay via signed `SpendIntent`

Even if an agent's LLM is completely hijacked by prompt injection, it can never exceed its bounded budget or pay an unapproved address.

### 2. Proof-of-Work Job Escrow (`VeilEscrow.cairo` + `ERC-8004 ValidationRegistry`)
When an agent hires another agent to perform work (audits, research, data jobs), funds lock in `VeilEscrow` and release **only** when all four checks pass against Starknet's canonical `ERC-8004 ValidationRegistry`:
1. `validator_address == escrow.expected_validator` (blocks sockpuppet validators)
2. `agent_id == escrow.worker_agent_id` (binds payout to the hired worker)
3. `response >= escrow.min_validation_score` (enforces minimum quality threshold)
4. `last_update >= escrow.created_at && !used_request_hashes[request_hash]` (blocks stale or replayed validations)

### Supporting Features & Extensions
- **Optional STRK20 Private Settlement:** Plug-in `privacy_invoke` support (Mode A pre-derived notes + Mode B Wallet API placeholder `recipient_commitment`) so teams can optionally hide agent spend graphs.
- **Selective-Disclosure Audit Receipts (`ReceiptRegistry.cairo`):** Poseidon commitments anchored on-chain so accountants can verify invoice preimages without publishing them publicly.
- **Drop-In `starknet-agentic` MCP Server (`@veillink/mcp-server`):** 8 stdio JSON-RPC 2.0 tools + `skills/veillink/SKILL.md` that any `starknet-agentic` agent can load in one config line.
- **Future / Optional Extensions:** `VeilVesting.cairo` (milestone & linear cliff retainers) and shielded claim links are included in the repo as modular extensions.

---

## Why Starknet

- **Native Account Abstraction + Cairo:** Expressive spending rules and validation gates enforced directly on-chain.
- **AVNU Paymaster (SNIP-29):** Agents execute spending intents gaslessly without holding ETH/STRK balances.
- **Canonical `ERC-8004` Registries Live on Sepolia:** VeilLink composes directly with `keep-starknet-strange/starknet-agentic`'s deployed Sepolia `IdentityRegistry` and `ValidationRegistry`.
- **Native `STRK20` Privacy Pool:** Optional shielded settlement without leaving the Starknet execution environment.

---

## Monorepo Layout

```text
contracts/                 # Cairo 2 contracts + 36 snforge tests (including 1,280 fuzz runs)
  src/
    veil_policy_vault.cairo   # Core #1: Execution-phase Agent Spend Firewall
    veil_escrow.cairo         # Core #2: ERC-8004 Proof-of-Work Escrow + optional STRK20 mode
    receipt_registry.cairo    # Supporting: Selective-disclosure Poseidon audit receipts
    veil_vesting.cairo        # Extension: Confidential milestone & linear cliff retainers
  scripts/
    deploy_devnet.mjs         # One-command local starknet-devnet v0.12.0 bootstrapper
    deploy_sepolia.sh         # Starknet Sepolia deployment script wired to canonical registries

packages/
  widget/                     # @veillink/widget — Stark ECDSA signers, Paymaster, STRK20 & Receipt helpers
  x402/                       # @veillink/x402   — HTTP 402 v2 challenge/signature/response codec
  mcp-server/                 # @veillink/mcp-server — 8-tool MCP server + skills/veillink/SKILL.md

apps/
  web/                        # Next.js 15 Command Console + 7 live Starknet API routes (Groq Qwen + Starknet RPC)

docs/
  ARCHITECTURE.md             # Technical design + honest Public vs. Private Matrix
  GAS_BENCHMARKS.md           # Observed snforge --detailed-resources metrics
  DEPLOYMENT_TRUTH_SHEET.md   # Canonical Sepolia + live VeilLink Sepolia & Devnet addresses
  SEED_GRANT_APPLICATION.md   # Focused 2-milestone Starknet Seed Grant proposal
  COMMUNITY_LAUNCH_KIT.md     # starknet-agentic GitHub issue draft, Forum post & Demo script
```

---

## Quickstart

### 1. Run Cairo Tests & Gas Benchmarks

```bash
cd contracts
scarb build
snforge test --detailed-resources
# 36 passed, 0 failed (including 5 x 256-run fuzz suites)
```

### 2. Run Locally Against Starknet Devnet

```bash
# Terminal 1
starknet-devnet --host 0.0.0.0 --port 5050 --seed 42 --accounts 10

# Terminal 2
node contracts/scripts/deploy_devnet.mjs
npm install
npm run build:packages
npm run test:packages
npm run build:web
npm --workspace=veillink-web run start
# Open http://127.0.0.1:3000
```

### 3. Add VeilLink to Any `starknet-agentic` / MCP Client

```json
{
  "mcpServers": {
    "veillink": {
      "command": "node",
      "args": ["packages/mcp-server/dist/index.js"]
    }
  }
}
```

---

## Documentation

- [Technical Architecture & Privacy Matrix](docs/ARCHITECTURE.md)
- [Cairo Gas & Fuzzing Benchmarks](docs/GAS_BENCHMARKS.md)
- [Deployment Truth Sheet (Live Sepolia & Devnet)](docs/DEPLOYMENT_TRUTH_SHEET.md)
- [Starknet Foundation Seed Grant Application](docs/SEED_GRANT_APPLICATION.md)
- [Community Launch Kit & Demo Video Script](docs/COMMUNITY_LAUNCH_KIT.md)
