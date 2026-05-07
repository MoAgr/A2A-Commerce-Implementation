# @repo/shared

Shared TypeScript types, ABI exports, and constants for the reputation-gated agent escrow demo.

## Importing

```ts
import {
  TradeState,
  escrowAbi,
  identityRegistryAbi,
  reputationRegistryAbi,
  erc20Abi,
  IDENTITY_REGISTRY,
  REPUTATION_REGISTRY,
  USDC,
  CHAIN_ID,
  type Trade,
  type TaskDescription,
  type Deliverable,
  type EvaluationResult,
  type DemoState,
} from "@repo/shared";
```

## Exports

| Export | Description |
|---|---|
| `TradeState` | Enum-like const object mapping state names to uint8 values (0–7) |
| `escrowAbi` | Full ABI for `ReputationGatedEscrow` (source: `contracts/out/`) |
| `identityRegistryAbi` | ABI for `IIdentityRegistry` (source: `contracts/out/`) |
| `reputationRegistryAbi` | ABI for `IReputationRegistry` (source: `contracts/out/`) |
| `erc20Abi` | Minimal ERC-20 ABI (approve + allowance only) |
| `IDENTITY_REGISTRY` | Static address of the deployed `ERC8004IdentityRegistry` on Base Sepolia |
| `REPUTATION_REGISTRY` | Static address of the deployed `ERC8004ReputationRegistry` on Base Sepolia |
| `USDC` | USDC address on Base Sepolia (`0x036CbD53842c5426634e7929541eC2318f3dCF7e`) |
| `CHAIN_ID` | `84532` (Base Sepolia) |
| `Trade` | TypeScript interface mirroring the `getTrade()` ABI output struct |
| `TaskDescription` | Off-chain task description JSON schema |
| `Deliverable` | Off-chain deliverable JSON schema |
| `EvaluationResult` | Buyer's evaluation rubric type |
| `DemoState` | Type for `.demo-state.json` (documentation only — see note below) |
| `IDENTITY_DOMAIN_SEPARATOR` | Precomputed EIP-712 domain separator for `ERC8004IdentityRegistry` |
| `buildAgentWalletSetDigest` | Builds the inner EIP-712 digest for `AgentWalletSet` signed messages |
| `agentWalletSetTypedData` | Returns the full typed-data object for `walletProvider.signTypedData()` |

## Escrow address

The escrow contract address is **not** exported from this package — it is deployment-specific and changes each time the seed script runs. Consumers must read it from `.demo-state.json` at runtime and pass it to `escrowActionProvider({ escrowAddress })`.

Static registry addresses (`IDENTITY_REGISTRY`, `REPUTATION_REGISTRY`) are permanent ERC-8004 deployments on Base Sepolia and are safe to hardcode.
