import { Call, num, PaymasterRpc } from "starknet";
import { AVNU_PAYMASTER_URLS } from "./constants.js";

export interface AvnuPaymasterConfig {
  network: "DEVNET" | "SEPOLIA" | "MAINNET";
  apiKey?: string;
  endpointOverride?: string;
}

export interface GaslessClaimCallParams {
  veilEscrowAddress: string;
  escrowId: string;
  recipient: string;
  sigR: string;
  sigS: string;
}

export function buildPublicClaimCall(params: GaslessClaimCallParams): Call {
  return {
    contractAddress: num.toHex(params.veilEscrowAddress),
    entrypoint: "claim_escrow_public",
    calldata: [
      num.toHex(params.escrowId),
      num.toHex(params.recipient),
      num.toHex(params.sigR),
      num.toHex(params.sigS),
    ],
  };
}

/**
 * Creates a SNIP-29 compliant starknet.js v10 `PaymasterRpc` client targeting AVNU Paymaster.
 */
export function createAvnuPaymasterRpc(config: AvnuPaymasterConfig): PaymasterRpc {
  const nodeUrl = config.endpointOverride ?? AVNU_PAYMASTER_URLS[config.network];
  return new PaymasterRpc({
    nodeUrl,
    headers: config.apiKey ? { "x-paymaster-api-key": config.apiKey } : undefined,
  });
}

export async function checkAvnuPaymasterStatus(
  config: AvnuPaymasterConfig
): Promise<{ available: boolean; endpoint: string; status?: unknown }> {
  const endpoint = config.endpointOverride ?? AVNU_PAYMASTER_URLS[config.network];
  try {
    const rpc = createAvnuPaymasterRpc(config);
    const available = await rpc.isAvailable();
    return { available, endpoint, status: { snip29: true, available } };
  } catch {
    return { available: false, endpoint };
  }
}
