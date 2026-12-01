# VeilLink — Community Launch Kit & Demo Script

Ready-to-post templates for establishing visible ecosystem alignment before submitting your Starknet Foundation Seed Grant application.

---

## 1. GitHub Issue / Discussion Draft for `keep-starknet-strange/starknet-agentic`

**Title:** `Proposal: Optional Spend-Firewall & ERC-8004 Proof-of-Work Escrow Skill / MCP Integration (VeilLink)`

**Body:**

> Hi maintainers — huge fan of `starknet-agentic` and the canonical ERC-8004 registries on Starknet Sepolia.
>
> One gap I ran into while building autonomous treasury agents on Starknet: teams want agents to pay `x402` APIs or hire sub-agents without handing over an unrestricted wallet key (where a single prompt injection can drain the whole balance). Because Starknet's `__validate__` cannot make external contract calls to `IdentityRegistry` and rounds timestamps to the hour, I built a composable execution-phase safety & escrow layer (**VeilLink**) that plugs straight into your deployed Sepolia ERC-8004 contracts rather than replacing the account contract:
>
> 1. **`VeilPolicyVault.cairo` (Agent Spend Firewall):** Owner sets per-tx caps, rolling sub-hour budgets (e.g., `$100 / 15m`), static recipient/validator allowlists, live checks against canonical `IdentityRegistry` (`0x0072eb...1631`), and an emergency kill switch.
> 2. **`VeilEscrow.cairo` (Proof-of-Work Job Escrow):** Releases agent-to-agent job funds only when a whitelisted validator posts `response >= min_score` on canonical `ValidationRegistry` (`0x07c8ac...a4f`), with freshness (`last_update >= created_at`) and `request_hash` replay protection.
> 3. **Drop-in MCP Server & Skill (`@veillink/mcp-server` + `skills/veillink/SKILL.md`):** Exposes 8 stdio JSON-RPC tools so any `starknet-agentic` agent can check its budget, sign a policy-bounded `x402` payment, or fund a validated escrow with one config line.
>
> **Question for the maintainers:** Would you welcome a lightweight PR adding a `skills/veillink` reference example (or listing VeilLink in the ecosystem extensions doc) showing how `starknet-agentic` agents can spend from a bounded `VeilPolicyVault` instead of holding raw treasury keys?
>
> Happy to adjust the interface or skill schema to match your conventions!
>
> - Repo: `https://github.com/bishalnium/VeilLink`
> - Live Sepolia Contracts:
>   - `VeilPolicyVault` (Spend Firewall): https://sepolia.voyager.online/contract/0x290bda35a5776fb4a344f219f6dbcccd9e6ede3bb8937861ed23ef404a08327
>   - `VeilEscrow` (Proof-of-Work Escrow): https://sepolia.voyager.online/contract/0x5bd7e95f2f33fb19602aec1766784aa24a06e3024dc2020e1cd8f2db3557f3b
>   - `ReceiptRegistry`: https://sepolia.voyager.online/contract/0x652fe68e1bd2af159c70c144c94bb615070c87df6717f614b547618c1d1640c
> - Cairo Tests: `36/36 snforge tests + 1,280 fuzz runs passing (Cairo 2.22.0 / Sierra 1.10.0)`

---

## 2. Starknet Community Forum / X Launch Post

**Title:** `VeilLink: Give your Starknet AI agent a budget, not your keys (Spend Firewall + ERC-8004 Proof-of-Work Escrow on Sepolia)`

**Body:**

> AI agents on Starknet already have ERC-8004 identities and `x402` payment flows — what's missing is a standard on-chain spending limit so one prompt injection can't drain a team's treasury.
>
> I built **VeilLink**, an open-source spending firewall and proof-of-work escrow in Cairo 2 that extends `starknet-agentic`:
>
> - **Spend Firewall (`VeilPolicyVault`):** Owner sets per-tx limits, rolling sub-hour budgets, recipient allowlists, live `ERC-8004 IdentityRegistry` checks, and an instant kill switch enforced in Cairo — not in prompts.
> - **Proof-of-Work Escrow (`VeilEscrow`):** Agent A hires Agent B; funds release only when an approved validator scores the deliverable above threshold on Starknet's canonical `ERC-8004 ValidationRegistry` (with replay protection).
> - **Optional STRK20 Private Settlement & Receipts:** Plug-in privacy mode + selective-disclosure Poseidon receipts for accounting.
> - **Drop-in MCP Server (`@veillink/mcp-server`):** 8 tools ready for Claude, Cursor, or OpenClaw agents.
>
> Everything is live on **Starknet Sepolia** with verified Voyager transactions and `36/36 snforge tests + 1,280 fuzz runs`.
>
> Looking for builder feedback on the policy schema and `starknet-agentic` skill integration!
>
> - Demo Video (2.5 min): `<YOUR_VIDEO_URL>`
> - GitHub: `https://github.com/bishalnium/VeilLink`
> - Live Sepolia `VeilPolicyVault`: https://sepolia.voyager.online/contract/0x290bda35a5776fb4a344f219f6dbcccd9e6ede3bb8937861ed23ef404a08327
> - Live Sepolia `VeilEscrow`: https://sepolia.voyager.online/contract/0x5bd7e95f2f33fb19602aec1766784aa24a06e3024dc2020e1cd8f2db3557f3b
> - Live Sepolia `ReceiptRegistry`: https://sepolia.voyager.online/contract/0x652fe68e1bd2af159c70c144c94bb615070c87df6717f614b547618c1d1640c

---

## 3. 2.5-Minute Demo Video Script (Screen Recording Checklist)

1. **0:00 – 0:25 | The Problem & One-Line Pitch**
   - Show the VeilLink Command Console (`http://127.0.0.1:3000`).
   - Say: *"Teams want AI agents on Starknet to pay x402 APIs and hire sub-agents, but handing an agent a raw private key means one prompt injection drains the treasury. VeilLink gives your agent a Cairo-enforced budget — not your keys."*
2. **0:25 – 1:05 | Live Demo Flow 1: Prompt-Injection Attack Blocked in Cairo**
   - Click **Test Prompt-Injection Drain** (or **Run Full 5-Step Live Agent Demo**).
   - Point out Groq `qwen/qwen3.8-27b` agent reasoning in the live terminal, followed by the **real on-chain Cairo revert: `RECIPIENT_NOT_ALLOWED`**.
   - Emphasize: *"Even with a valid compromised agent signature, 0 USDC leaves the vault."*
3. **1:05 – 1:40 | Live Demo Flow 2: Policy-Bounded HTTP 402 API Payment**
   - Show the live `POST /api/x402/alpha` → HTTP `402 Payment Required` → signed `VeilPolicyVault` execution (`$5.00 USDC`) → confirmed tx hash & anchored Poseidon audit receipt.
   - Show the vault treasury and 15-minute rolling budget decrementing live on-chain.
4. **1:40 – 2:15 | Live Demo Flow 3: ERC-8004 Proof-of-Work Job Escrow**
   - Show `$20.00 USDC` locked in `VeilEscrow`, the whitelisted validator posting `94/100` to `ValidationRegistry`, and the gasless release to Worker Agent #2 with replay protection (`used_request_hashes`).
5. **2:15 – 2:35 | Live Sepolia Contracts on Voyager & Next Steps**
   - Open your live **Starknet Sepolia Voyager** contract links (`VeilPolicyVault`, `VeilEscrow`, `ReceiptRegistry`, `VeilVesting`) showing real deployed bytecode wired to Starknet's canonical Sepolia `ERC-8004` registries and `STRK20` Pool.
   - Close with: *"Open-source Cairo + TypeScript SDK + 8-tool MCP server extending `starknet-agentic`."*
