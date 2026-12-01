#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# VeilLink v2.0 — Starknet Sepolia Deployment Script
# Deploys ReceiptRegistry, VeilEscrow (STRK20 + ERC-8004), VeilVesting,
# and VeilPolicyVault wired to canonical Starknet Sepolia registries.
# ==============================================================================

: "${STARKNET_ACCOUNT:?Set STARKNET_ACCOUNT to your sncast Sepolia account profile name}"
: "${STARKNET_OWNER_ADDRESS:?Set STARKNET_OWNER_ADDRESS to the human treasury owner address (0x...)}"

RPC_URL="${STARKNET_RPC_URL:-https://starknet-sepolia.g.alchemy.com/starknet/version/rpc/v0_8/demo}"
STRK20_POOL="${STRK20_POOL_SEPOLIA:-0x0254a6b2997ef52e9f830ce1f543f6b29768295e8d17e2267d672c552cfe0d91}"
ERC8004_IDENTITY="${ERC8004_IDENTITY_SEPOLIA:-0x0072eb37b0389e570bf8b158ce7f0e1e3489de85ba43ab3876a0594df7231631}"
ERC8004_VALIDATION="${ERC8004_VALIDATION_SEPOLIA:-0x07c8ac08e98d8259e1507a2b4b719f7071104001ed7152d4e9532a6850a62a4f}"

cd "$(dirname "$0")/.."

echo "▶ Building Cairo contracts (scarb build)..."
scarb build

declare_contract() {
  local name="$1"
  echo "▶ Declaring ${name}..." >&2
  sncast --account "${STARKNET_ACCOUNT}" declare \
    --url "${RPC_URL}" \
    --contract-name "${name}" \
    --json | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.class_hash || d.data?.class_hash || '');"
}

deploy_contract() {
  local class_hash="$1"
  shift
  echo "▶ Deploying class ${class_hash}..." >&2
  sncast --account "${STARKNET_ACCOUNT}" deploy \
    --url "${RPC_URL}" \
    --class-hash "${class_hash}" \
    --constructor-calldata "$@" \
    --json | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.contract_address || d.data?.contract_address || '');"
}

RECEIPT_CLASS=$(declare_contract "ReceiptRegistry")
ESCROW_CLASS=$(declare_contract "VeilEscrow")
VESTING_CLASS=$(declare_contract "VeilVesting")
VAULT_CLASS=$(declare_contract "VeilPolicyVault")

RECEIPT_ADDR=$(deploy_contract "${RECEIPT_CLASS}")
ESCROW_ADDR=$(deploy_contract "${ESCROW_CLASS}" "${STRK20_POOL}" "${RECEIPT_ADDR}")
VESTING_ADDR=$(deploy_contract "${VESTING_CLASS}" "${STRK20_POOL}" "${RECEIPT_ADDR}")
VAULT_ADDR=$(deploy_contract "${VAULT_CLASS}" "${STARKNET_OWNER_ADDRESS}" "${ERC8004_IDENTITY}" "${ERC8004_VALIDATION}" "${RECEIPT_ADDR}")

echo ""
echo "=============================================================================="
echo "✅ VeilLink v2.0 Deployed to Starknet Sepolia!"
echo "=============================================================================="
echo "NEXT_PUBLIC_RECEIPT_REGISTRY_SEPOLIA=${RECEIPT_ADDR}"
echo "NEXT_PUBLIC_VEIL_ESCROW_SEPOLIA=${ESCROW_ADDR}"
echo "NEXT_PUBLIC_VEIL_VESTING_SEPOLIA=${VESTING_ADDR}"
echo "NEXT_PUBLIC_VEIL_POLICY_VAULT_SEPOLIA=${VAULT_ADDR}"
echo "=============================================================================="
