"use client";

import React, { createContext, useContext, useMemo, useState } from "react";
import { WalletAccount } from "starknet";
import {
  getDeployedAddresses,
  getProvider,
  isLiveContractConfigured,
  type DeployedAddresses,
  type NetworkKey,
} from "@/lib/starknet";

interface WalletContextValue {
  network: NetworkKey;
  setNetwork: (n: NetworkKey) => void;
  address: string | null;
  walletName: string | null;
  walletAccount: WalletAccount | null;
  strk20Capable: boolean;
  connecting: boolean;
  error: string | null;
  addresses: DeployedAddresses;
  isLiveOnChain: boolean;
  connectWallet: () => Promise<void>;
  disconnectWallet: () => void;
}

const WalletContext = createContext<WalletContextValue | null>(null);

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [network, setNetwork] = useState<NetworkKey>("SEPOLIA");
  const [address, setAddress] = useState<string | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [walletAccount, setWalletAccount] = useState<WalletAccount | null>(null);
  const [strk20Capable, setStrk20Capable] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addresses = useMemo(() => getDeployedAddresses(network), [network]);
  const isLiveOnChain = useMemo(
    () => isLiveContractConfigured(addresses.veilEscrow),
    [addresses.veilEscrow]
  );

  const connectWallet = async () => {
    setConnecting(true);
    setError(null);
    try {
      // Discover Starknet wallets via get-starknet v6 standard (Ready, Xverse, Braavos)
      const { createStore } = await import("@starknet-io/get-starknet-discovery");
      const store = createStore({ eip1193Adapters: [] });
      const wallets = store.getWallets();

      const starknetWindow =
        (wallets && wallets[0]) ||
        (typeof window !== "undefined"
          ? ((window as unknown as Record<string, unknown>).starknet_argentX ??
            (window as unknown as Record<string, unknown>).starknet_ready ??
            (window as unknown as Record<string, unknown>).starknet_braavos ??
            (window as unknown as Record<string, unknown>).starknet)
          : null);

      if (!starknetWindow) {
        setError(
          "No Starknet wallet detected (Ready / Xverse / Braavos). You can still test all cryptographic flows in Sandbox Mode!"
        );
        return;
      }

      const provider = getProvider(network);
      const wa = await WalletAccount.connect(provider, starknetWindow as never);
      const connectedAddr = wa.address;
      const name =
        (starknetWindow as { name?: string }).name || "Starknet Smart Account";
      const hasStrk20 = typeof (wa as unknown as { strk20InvokeTransaction?: unknown })
        .strk20InvokeTransaction === "function";

      setWalletAccount(wa);
      setAddress(connectedAddr);
      setWalletName(name);
      setStrk20Capable(hasStrk20);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Wallet connection cancelled. Sandbox Mode remains available."
      );
    } finally {
      setConnecting(false);
    }
  };

  const disconnectWallet = () => {
    setWalletAccount(null);
    setAddress(null);
    setWalletName(null);
    setStrk20Capable(false);
    setError(null);
  };

  return (
    <WalletContext.Provider
      value={{
        network,
        setNetwork,
        address,
        walletName,
        walletAccount,
        strk20Capable,
        connecting,
        error,
        addresses,
        isLiveOnChain,
        connectWallet,
        disconnectWallet,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used inside WalletProvider");
  return ctx;
}
