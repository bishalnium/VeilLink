# Starknet Foundation Seed Grant Application — VeilLink

**Project Name:** VeilLink — Spending Firewall & Proof-of-Work Escrow for Starknet AI Agents  
**One-Line Pitch:** *Give your Starknet AI agent a budget, not your keys.*  
**Official Form:** https://airtable.com/appfoRv2ottjRfTpL/pag0G55zA8aU4V9bD/form (`https://tinyurl.com/starknet-seed-grants`)  
**Program Page:** https://www.starknet.io/grants/seed-grants/  
**Category (`Project category`):** `AI`, `Tooling`  
**Applying As:** `Individual` (`Open Source` — MIT License)

---

## 1. Ready-to-Paste Core Form Answers (Mapped to Live Airtable Fields)

### Section 1 & 4: General Info & Project Overview
- **One liner:** VeilLink is an open-source, Cairo-enforced spending firewall and ERC-8004 proof-of-work escrow for Starknet AI agents — give your agent an enforceable on-chain budget, not your raw keys.
- **Current phase:** `MVP/Development`
- **Project live:** `Yes` (with `Starknet Testnet or Mainnet`: **`Yes - Testnet`** — live on Starknet Sepolia)

### Section 5: Technical Information
- **Tools, infrastructure & frameworks:** Cairo `2.22.0` (`Sierra 1.10.0`), Scarb `2.22.0`, Starknet Foundry (`snforge 0.65.0`), `starknet.js`, `@veillink/widget`, `@veillink/x402`, `@veillink/mcp-server`, AVNU Paymaster (SNIP-29), Groq/LLM planner, and Starknet's canonical Sepolia **ERC-8004 `IdentityRegistry`** (`0x0072eb...1631`), **`ValidationRegistry`** (`0x07c8ac...a4f`), and **`STRK20 PrivacyPool`** (`0x0254a6...0d91`).
- **Starknet specifics:** Built natively for Starknet (not an EVM port).
- **Starknet language:** Built from scratch in Cairo 2 (`VeilPolicyVault`, `VeilEscrow`, `ReceiptRegistry`, `VeilVesting`) with **36 / 36 passing `snforge` tests** including **5 × 256-run fuzz suites (1,280 fuzz runs)**.
- **Already Deployed on Starknet Sepolia (Proof of Concept):**
  - `VeilPolicyVault` (Spend Firewall): `0x290bda35a5776fb4a344f219f6dbcccd9e6ede3bb8937861ed23ef404a08327`
  - `VeilEscrow` (Proof-of-Work Escrow + STRK20): `0x5bd7e95f2f33fb19602aec1766784aa24a06e3024dc2020e1cd8f2db3557f3b`
  - `ReceiptRegistry` (Poseidon Audit Proofs): `0x652fe68e1bd2af159c70c144c94bb615070c87df6717f614b547618c1d1640c` (verified live write+read tx `0x2a446e82...024c`)
  - `VeilVesting` (Retainer Extension): `0x2894d2da75db11aa5889173f036c2d4c830273dbfa0389b643d941ede0efa15`
- **Proposed solution:**
  Teams want AI agents on Starknet to pay `x402` APIs and hire sub-agents without handing over an unrestricted wallet key. Because Starknet `__validate__` cannot make external calls to `ERC-8004 IdentityRegistry` and rounds timestamps to the hour, VeilLink implements two composable execution-phase Cairo primitives extending `keep-starknet-strange/starknet-agentic`:
  1. **Agent Spend Firewall (`VeilPolicyVault.cairo`):** Enforces per-tx caps, exact sub-hour rolling budgets, recipient & validator allowlists, live `ERC-8004` identity checks, and an instant owner kill switch directly in Cairo (relayed gaslessly via AVNU Paymaster).
  2. **Proof-of-Work Job Escrow (`VeilEscrow.cairo`):** Releases agent-to-agent job funds only when an approved validator scores work above threshold on canonical `ERC-8004 ValidationRegistry` (blocking sockpuppet validators, stale scores, and `request_hash` replay).
  *(Supporting features: optional `STRK20 privacy_invoke` settlement + selective-disclosure Poseidon receipts; `VeilVesting` retainers maintained as a modular extension.)*

### Section 6 & 7: Strategy, KPIs & Financials (Zero User-Quota Dependency)
- **Project KPIs:** Engineering & ecosystem-readiness milestones (no arbitrary user-count promises): (1) Live Sepolia Voyager proofs for all 3 end-to-end agent flows, (2) `@veillink/widget`, `@veillink/x402`, `@veillink/mcp-server` published to npm, (3) Integration PR submitted to `keep-starknet-strange/starknet-agentic`, (4) Independent Cairo security review with 0 unresolved critical/high findings, (5) Live conservative Mainnet deployment + public walkthrough videos & forum reports.
- **User acquisition strategy (Developer Adoption):** Open-source MIT distribution via npm + an 8-tool MCP server (`skills/veillink/SKILL.md`), direct integration PR to `starknet-agentic`, Starknet Community Forum deep-dives, developer quickstart template (*"Give your agent a $50/day budget in 5 minutes"*), and video demos.
- **Business model:** MIT-licensed core infrastructure (public good for Starknet ecosystem). Long-term sustainability via optional enterprise/DAO managed policy monitoring, custom validator attestations, and optional flat relay fees on hosted infrastructure — zero rent-seeking on the core Cairo contracts.

---

## 2. Official 3-Milestone Project Plan (Aligned to Airtable `Section 8`)

*Note: On the official Airtable form, Milestone 1 defaults to `Upfront payment` (optional upon Grant Agreement + KYC), and Milestones 2 & 3 mark major advancements.*

- **Total Funding Requested:** **`$25,000`** (paid in `STRK`) across **3 milestones** (`~$8k + $8.5k + $8.5k` or `2` milestones `$12.5k + $12.5k`):

### Option A (2 Milestones — `$12,500` + `$12,500`) or Option B (3 Milestones with Upfront M1):
1. **Milestone 1 (`Upfront / Activation` — `$5,000` USD in STRK, Upon Agreement + KYC):**
   - Complete onboarding & Kickoff; wire Sepolia Voyager E2E test runner against our already-deployed Sepolia contracts + canonical `ERC-8004` registries + AVNU Paymaster.
2. **Milestone 2 (`Sepolia E2E + Ecosystem PR + npm Release` — `$10,000` USD in STRK, Month 1–2):**
   - Publish live Sepolia tx proofs for: (a) prompt-injection transfer blocked in Cairo, (b) live HTTP 402 payment settled via AVNU Paymaster, (c) live `ERC-8004 ValidationRegistry` job release, and (d) Mode-B `STRK20` Pool test.
   - Publish `@veillink/widget`, `@veillink/x402`, and `@veillink/mcp-server` to npm; submit integration PR/skill to `keep-starknet-strange/starknet-agentic`; publish demo video & Starknet Forum technical post.
3. **Milestone 3 (`Security Review + Mainnet Launch + Quickstart` — `$10,000` USD in STRK, Month 3):**
   - Complete third-party Cairo security review of `VeilPolicyVault` & `VeilEscrow` + publish public remediation & fuzz report.
   - Deploy conservative-cap contracts live to **Starknet Mainnet** with AVNU Paymaster support.
   - Release *"5-Minute Agent Spend Firewall"* quickstart repo + final 3-month check-in report & video demo.

---

## 3. Budget Breakdown (`$25,000` USD in STRK)

| Category | Amount | Purpose |
|---|---:|---|
| Core Engineering (3 months solo builder) | `$14,000` | Sepolia E2E flows, STRK20 pool verification, npm/MCP releases, `starknet-agentic` PR, Mainnet launch |
| Independent Cairo Security Review | `$8,000` | Third-party smart contract review & invariant verification before Mainnet launch |
| Infrastructure, RPC & Paymaster Float | `$3,000` | Alchemy RPC, AVNU Paymaster sponsorship float for public demo, CI & docs |
| **Total** | **`$25,000`** | Non-dilutive STRK Seed Grant |
