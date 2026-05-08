# @repo/agentkit-extensions

Custom AgentKit action providers for the reputation-gated agent escrow demo.

## Importing

```ts
import {
  erc8004ActionProvider,
  escrowActionProvider,
  Erc8004ActionProvider,
  EscrowActionProvider,
} from "@repo/agentkit-extensions";
```

## Usage

```ts
import { AgentKit } from "@coinbase/agentkit";
import { erc8004ActionProvider, escrowActionProvider } from "@repo/agentkit-extensions";
import { readFileSync } from "fs";

const state = JSON.parse(readFileSync(".demo-state.json", "utf-8"));

const agentKit = await AgentKit.from({
  walletProvider,
  actionProviders: [
    erc8004ActionProvider(),
    escrowActionProvider({ escrowAddress: state.escrow }),
  ],
});

// Invoke actions directly — no LangChain in the call path
const action = agentKit.getActions().find(a => a.name === "EscrowActionProvider_create_trade");
const result = JSON.parse(await action!.invoke({ sellerAgentId, buyerAgentId, amount, taskURI, taskHash }));
```

## Action providers

### `erc8004ActionProvider()` — ERC-8004 Identity + Reputation

| Action name | Inputs | Output |
|---|---|---|
| `register_agent` | `agentURI: string (URL)` | `{ agentId: string }` |
| `set_agent_wallet` | `agentId, newWallet, deadline` | `{ txHash }` |
| `get_agent_wallet` | `agentId: string` | `address` string |
| `get_reputation_summary` | `agentId, clientAddresses[] (min 1), tag1, tag2?` | `{ count, summaryValue, summaryValueDecimals }` |
| `give_feedback` | `agentId, value, valueDecimals, tag1, tag2?, endpoint?, feedbackURI?, feedbackHash?` | `{ txHash, feedbackIndex: null }` |

### `escrowActionProvider({ escrowAddress })` — ReputationGatedEscrow

| Action name | Inputs | Output |
|---|---|---|
| `create_trade` | 9 params matching `createTrade` struct | `{ tradeId: string }` |
| `fund_trade` | `tradeId, amount` | `{ approveTx, fundTx }` |
| `acknowledge_task` | `tradeId` | `{ txHash }` |
| `deliver_task` | `tradeId, deliverableURI, deliverableHash` | `{ txHash }` |
| `confirm_and_release` | `tradeId, score (0–100)` | `{ txHash }` |
| `auto_release` | `tradeId` | `{ txHash }` |
| `reclaim_trade` | `tradeId` | `{ txHash }` |
| `read_trade` | `tradeId` | JSON-serialized `Trade` (bigints as strings) |

## Network

Both providers return `supportsNetwork() = true` only for `chainId === "84532"` (Base Sepolia). All other networks are rejected.

## Dead-code caveat

`register_agent` and `set_agent_wallet` are **not on the demo hot path**. The seed script (`pnpm seed`) handles both `IdentityRegistry.register()` and `setAgentWallet()` for all three agents before the demo runs. These actions exist for spec parity and SE-narrative completeness ("agents can self-register"), but are not invoked by the buyer or seller agents during a normal demo execution.

## Notes

- `feedbackIndex` is always `null` in the `give_feedback` response — the deployed `IReputationRegistry.giveFeedback` returns `void` and emits no index event. This is a v2 improvement item.
- `fund_trade` issues two sequential transactions: `USDC.approve()` then `escrow.fund()`. The return value contains both tx hashes.
- The escrow address is passed at construction time, not hardcoded. Read it from `.demo-state.json`.
