---
name: veillink
description: Use when building or operating Starknet AI agents that require execution-phase spend policy enforcement (VeilPolicyVault), private STRK20 escrows (strkBTC/USDC), ERC-8004 validation-gated releases, private x402 API settlement, or selective-disclosure audit receipts.
---

# VeilLink Starknet Agent Settlement Skill

VeilLink extends `keep-starknet-strange/starknet-agentic`, `NethermindEth/x402-starknet`, and StarkWare's `STRK20` stack with:
1. **`VeilPolicyVault.cairo`**: Execution-phase non-custodial policy vault enforcing exact sub-hour rolling spend caps, static vendor allowlists, live ERC-8004 Identity/Validator checks, and owner kill switch (immune to LLM prompt-injection cap escalation).
2. **`VeilEscrow.cairo`**: STRK20 `privacy_invoke` anonymizer + canonical `ERC-8004 ValidationRegistry` 4-invariant job escrow + front-run-proof AVNU Paymaster gasless claim links.
3. **`ReceiptRegistry.cairo`**: Selective-disclosure Poseidon invoice receipts.

## Install & Run MCP Server
```bash
npm install
npm --workspace=@veillink/mcp-server run build
node packages/mcp-server/dist/index.js
```

## Security Boundary
Only inject a scoped ephemeral session key (`VEILLINK_AGENT_SESSION_KEY`) with hard caps set by the human/DAO owner in `VeilPolicyVault`. Never place owner treasury private keys inside an agent runtime.
