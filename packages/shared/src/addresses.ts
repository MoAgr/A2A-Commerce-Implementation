// Static addresses for Base Sepolia (chainId 84532).
// NOTE: The escrow address is NOT exported here — it is dynamic per deployment.
// Consumers must read it from .demo-state.json at runtime.
import type { Address } from "viem";

export const IDENTITY_REGISTRY =
  "0x8004A818BFB912233c491871b3d84c89A494BD9e" as Address;
export const REPUTATION_REGISTRY =
  "0x8004B663056A597Dffe9eCcC1965A193B7388713" as Address;
export const USDC =
  "0x036CbD53842c5426634e7929541eC2318f3dCF7e" as Address;
export const CHAIN_ID = 84532 as const;
