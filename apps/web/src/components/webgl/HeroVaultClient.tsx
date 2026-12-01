"use client";

import dynamic from "next/dynamic";
import type { VaultMode } from "./VeilVault3D";

const VeilVault3DDynamic = dynamic(() => import("./VeilVault3D"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center">
      <div className="h-36 w-36 rounded-full border border-white/10 bg-[#15171a] flex items-center justify-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/brand/veillink-mark.png"
          alt="VeilLink vault"
          className="h-16 w-16 rounded-lg opacity-80"
        />
      </div>
    </div>
  ),
});

export function HeroVaultClient({ mode }: { mode: VaultMode }) {
  return <VeilVault3DDynamic mode={mode} />;
}
