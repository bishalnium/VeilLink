# VeilLink — Deployment Truth Sheet (Live Starknet Sepolia + Devnet)

This document lists **100% verified, live on-chain deployments** on **Starknet Sepolia Testnet** (with clickable Voyager links), canonical upstream ecosystem contracts, and local Devnet test deployments.

---

## A. Live Starknet Sepolia Deployment (Deployed & Verified On-Chain)

- **Deployer / Owner Account:** [`0x1f23d95fe10bbf84e63fe6c96772df08c7c95b276611c0c43c427ac37296e98`](https://sepolia.voyager.online/contract/0x1f23d95fe10bbf84e63fe6c96772df08c7c95b276611c0c43c427ac37296e98)
- **Account Deploy TX:** [`0x419fd1a8109f39d901f9cd0313afffc29c1f5236c7ac1ed5d7cf03efd51704f`](https://sepolia.voyager.online/tx/0x419fd1a8109f39d901f9cd0313afffc29c1f5236c7ac1ed5d7cf03efd51704f)
- **Compiler:** `Scarb 2.22.0` (`Cairo 2.22.0`, `Sierra 1.10.0`)

| Contract | Role | Live Sepolia Address | Class Hash | Deploy Transaction |
|---|---|---|---|---|
| **`VeilPolicyVault`** | Core #1: Agent Spend Firewall | [`0x290bda35a5776fb4a344f219f6dbcccd9e6ede3bb8937861ed23ef404a08327`](https://sepolia.voyager.online/contract/0x290bda35a5776fb4a344f219f6dbcccd9e6ede3bb8937861ed23ef404a08327) | `0x42030dd2d3ed029978b9a157e2270251fc23215dc6e204deb7b6b6755f801e5` | [`0x6ebfe9a0...59dea`](https://sepolia.voyager.online/tx/0x6ebfe9a013771e549d98f231eec368476125668bc376ea8e6865816d7459dea) |
| **`VeilEscrow`** | Core #2: Proof-of-Work Escrow + STRK20 | [`0x5bd7e95f2f33fb19602aec1766784aa24a06e3024dc2020e1cd8f2db3557f3b`](https://sepolia.voyager.online/contract/0x5bd7e95f2f33fb19602aec1766784aa24a06e3024dc2020e1cd8f2db3557f3b) | `0x761c51dc28aeddc295740458bc46517624c4b2863bc15309cb6d227959e4e9` | [`0x12b13f98...bf782`](https://sepolia.voyager.online/tx/0x12b13f988809690a6ec46be983485501c02ab396ddb9c131ff14d5c194bf782) |
| **`ReceiptRegistry`** | Supporting: Poseidon Audit Receipts | [`0x652fe68e1bd2af159c70c144c94bb615070c87df6717f614b547618c1d1640c`](https://sepolia.voyager.online/contract/0x652fe68e1bd2af159c70c144c94bb615070c87df6717f614b547618c1d1640c) | `0x63d3f94c73b1b5118cdea278197691ccae0a35d229bd8e0e8c3ce0db7732d06` | [`0x249adb33...bfc86`](https://sepolia.voyager.online/tx/0x249adb33bfcbf0d6f5e485e771a399e398a40703ccfcd47ec8c069573cbfc86) |
| **`VeilVesting`** | Extension: Milestone & Linear Retainers | [`0x2894d2da75db11aa5889173f036c2d4c830273dbfa0389b643d941ede0efa15`](https://sepolia.voyager.online/contract/0x2894d2da75db11aa5889173f036c2d4c830273dbfa0389b643d941ede0efa15) | `0x760f043513c9860a7d691bd3aa2fa0e70f96ccab6f0ef60f895eb3f87ec2b12` | [`0x797f0cf2...cf64e`](https://sepolia.voyager.online/tx/0x797f0cf27c4d3a6a1ce130df24ca31641bb4a202d4a8b688186ffb1794cf64e) |

### Verified Live Sepolia Contract Wiring & Interaction Proof
- `VeilPolicyVault.get_identity_registry()` confirmed live: `0x0072eb37b0389e570bf8b158ce7f0e1e3489de85ba43ab3876a0594df7231631`
- `VeilPolicyVault.get_validation_registry()` confirmed live: `0x07c8ac08e98d8259e1507a2b4b719f7071104001ed7152d4e9532a6850a62a4f`
- **Live Sepolia Write + Read Proof (`ReceiptRegistry.anchor_receipt` → `verify_receipt` = `exists: true` at Block `#18,965,696`):**  
  [`0x2a446e82f6ec34399b7bb59c4e2c290345b185e50175f59670430b9d9be024c`](https://sepolia.voyager.online/tx/0x2a446e82f6ec34399b7bb59c4e2c290345b185e50175f59670430b9d9be024c)

---

## B. Canonical Upstream Starknet Sepolia Ecosystem Contracts Wired Into VeilLink

| Protocol / Standard | Contract | Starknet Sepolia Address | Verification |
|---|---|---|---|
| **ERC-8004 Agent Identity** | `IdentityRegistry` | [`0x0072eb37b0389e570bf8b158ce7f0e1e3489de85ba43ab3876a0594df7231631`](https://sepolia.voyager.online/contract/0x0072eb37b0389e570bf8b158ce7f0e1e3489de85ba43ab3876a0594df7231631) | Live (`starknet-agentic`) |
| **ERC-8004 Validation** | `ValidationRegistry` | [`0x07c8ac08e98d8259e1507a2b4b719f7071104001ed7152d4e9532a6850a62a4f`](https://sepolia.voyager.online/contract/0x07c8ac08e98d8259e1507a2b4b719f7071104001ed7152d4e9532a6850a62a4f) | Live (`starknet-agentic`) |
| **STRK20 Shielded Pool** | `PrivacyPool` | [`0x0254a6b2997ef52e9f830ce1f543f6b29768295e8d17e2267d672c552cfe0d91`](https://sepolia.voyager.online/contract/0x0254a6b2997ef52e9f830ce1f543f6b29768295e8d17e2267d672c552cfe0d91) | Live (StarkWare STRK20) |
| **SNIP-29 Gasless Paymaster** | AVNU Paymaster RPC | `https://sepolia.paymaster.avnu.fi` | Live |

---

## C. Starknet Mainnet Status

VeilLink has **not yet** been deployed to **Starknet Mainnet**. Mainnet deployment is scheduled for **Milestone 2** after completing an independent Cairo security review of `VeilPolicyVault` and `VeilEscrow`.
