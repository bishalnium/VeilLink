# VeilLink — 90-Second Demo Video & Launch X Thread Script

## 90-Second YouTube / X Demo Video Script

- **0:00–0:12 (Hook — Screen: `/` Home Page):**
  *"STRK20 and strkBTC brought compliant privacy to Starknet—but how do you privately pay someone who has 0 STRK gas and no viewing key yet, and still prove payment to your accountant? Meet VeilLink."*
- **0:12–0:32 (Create Link — Screen: `/send`):**
  *"On VeilLink, I pick 0.05 strkBTC, choose STRK20 Shielded Pool, attach Invoice #1042 for a selective-disclosure receipt, and hit Generate. Under the hood, my browser creates an ephemeral Stark-curve keypair, locks funds via Cairo `privacy_invoke`, and embeds the secret strictly in the URL `#fragment`—never touching a server."*
- **0:32–0:55 (Zero-Gas Claim + Anti-Front-Run — Screen: `/claim`):**
  *"Now the recipient opens the link on a brand-new wallet with zero gas. First, let's toggle our Front-Run Attack simulator: if a malicious relayer tries to hijack the recipient address, Cairo's native `check_ecdsa_signature` instantly reverts with `INVALID_SIGNATURE`. Now let's claim normally via AVNU Paymaster—0 STRK gas, settled atomically."*
- **0:55–1:12 (Confidential Milestone Escrow — Screen: `/escrow`):**
  *"For DAOs and freelance grants, VeilLink's `VeilVesting` lets you lock 3-milestone or linear vesting streams funded via STRK20—approving milestones with ephemeral keys so neither treasury nor contributor addresses leak."*
- **1:12–1:25 (Selective-Disclosure Receipt — Screen: `/verify`):**
  *"Finally, hand your client or accountant the Audit Receipt JSON. Paste it into `/verify`—VeilLink recomputes the Cairo Poseidon commitment to prove Invoice #1042 was settled, and if anyone tampers with even 1 satoshi, verification fails instantly."*
- **1:25–1:30 (CTA):**
  *"100% open-source Cairo 2.18, 11/11 `snforge` tests passing, built exclusively for Starknet. Try the live link below!"*

---

## Launch X Thread Draft

**Tweet 1/4:**
How do you send private Bitcoin (`strkBTC`) over a link to someone with `$0` gas and no viewing key—and still hand your accountant a cryptographic invoice receipt?

Introducing **VeilLink** — open-source STRK20 shielded claim links, confidential milestone escrows & selective-disclosure receipts built natively for @Starknet. 🧵👇

**Tweet 2/4:**
Why this is ONLY possible on Starknet:
• `VeilEscrow` & `VeilVesting` implement STRK20 `privacy_invoke` + `OpenNoteDeposit`
• Claim secrets live strictly in the URL `#fragment` & sign recipient-bound Stark ECDSA proofs (`check_ecdsa_signature`) — zero relayer front-running
• @avnu_fi Paymaster sponsors `$0` gas claims for brand-new wallets

**Tweet 3/4:**
DAOs & freelancers also get:
• Confidential 3-milestone & linear cliff vesting streams (safe unvested clawback protects earned pay)
• Poseidon selective-disclosure audit receipts (`ReceiptRegistry`) — prove Invoice #1042 settled without doxxing your shielded wallet balance

**Tweet 4/4:**
100% MIT open-source:
• Cairo 2.18 contracts (11/11 `snforge` tests passing)
• `@veillink/widget` TypeScript SDK
• Live Sepolia + Interactive Cryptographic Sandbox UI

Try it + inspect the Cairo code: [GitHub Link] | [Live App Link]
Feedback welcome from @StarknetFndn & the STRK20 privacy community!
