# Reputation-Gated Agent Escrow

A reference implementation of agent-to-agent commerce on Base Sepolia. Two seller agents compete for a buyer agent's task; the buyer reads on-chain reputation before selecting one, routes payment through a custom escrow contract, evaluates the deliverable, and writes feedback back to the registry. Every step is a real transaction on Base Sepolia.

https://github.com/user-attachments/assets/21aea873-a335-4bbd-878c-d25dc61337cf

---

## The 30-second pitch

- A buyer agent gates seller selection on on-chain reputation (ERC-8004), funds escrow (USDC on Base Sepolia), and evaluates the deliverable before releasing payment.
- The stack composes four emerging standards: ERC-8004 agent identity and reputation, x402 HTTP payment negotiation, Coinbase AgentKit for wallet-native action providers, and CDP Smart Wallets for account abstraction.
- Reputation scores without economic consequences are advisory; this demo makes them load-bearing — a seller below the threshold never gets selected, regardless of what they advertise.

---

## Quickstart

**Prerequisites — install each before continuing:**

```bash
# 1. Foundry (Solidity toolchain)
curl -L https://foundry.paradigm.xyz | bash && foundryup

# 2. Node 20+ and pnpm 9+
node --version   # must be >= 20
npm install -g pnpm@9

# 3. Ollama — local LLM runtime
# macOS:
brew install ollama
# Linux: see https://ollama.com/download/linux

# 4. Start Ollama in a separate terminal (keep it running)
ollama serve

# 5. Pull the model (one-time, ~3 GB)
ollama pull gemma4:e4b
```

**Setup and run:**

```bash
# 1. Clone and install dependencies
git clone <repo-url> reputation-gated-escrow
cd reputation-gated-escrow
pnpm install

# 2. Configure environment
cp .env.example .env
# Edit .env — fill in:
#   CDP_API_KEY_NAME, CDP_API_KEY_PRIVATE_KEY  (from portal.cdp.coinbase.com)
#   RPC_URL  (Base Sepolia — Alchemy, Infura, or public endpoint)

# 3. Seed on-chain state (deploy escrow, register agents, seed reputation)
#    Takes 3-5 minutes; funds wallets from your RPC faucet
pnpm seed

# 4. Start all agents and the dashboard
bash scripts/demo.sh
```

Open **http://localhost:3000** for the operations dashboard and **http://localhost:3000/flow** for the animated flow visualization.

A completed trade takes roughly 90 seconds end-to-end.

**To reset and run again:**

```bash
bash scripts/reset.sh   # clears .demo-state.json and build caches
pnpm seed               # re-registers agents with fresh wallets
bash scripts/demo.sh
```

---

## What you're seeing

When `scripts/demo.sh` starts, four processes come up: two seller agents (ports 4001 and 4002), one buyer agent, and the Next.js dashboard.

The buyer probes both sellers over HTTP. SellerA has a seeded approval rate of ~94%; SellerB is ~42%. The buyer reads both reputations from the ERC-8004 `ReputationRegistry` on-chain, runs the gating check (threshold: 75% with at least 3 samples from trusted reviewers), and selects SellerA. SellerB never receives a task.

SellerA responds with an x402 `402 Payment Required` header that describes the price. The buyer creates a trade in the `ReputationGatedEscrow` contract, locks USDC, and publishes a task description to its local file server. SellerA fetches the task, calls the local Gemma 4 E4B model to summarize the target URL, and delivers a hash-committed result. The buyer fetches the deliverable, calls Ollama again to score it on accuracy, relevance, and format compliance, then calls `confirmAndRelease(score)` on the contract. The escrow releases USDC to SellerA. The buyer posts three feedback entries to the `ReputationRegistry`, updating SellerA's on-chain reputation.

The `/flow` page shows this lifecycle as an SVG animation driven by the same SSE event stream the dashboard uses.

https://github.com/user-attachments/assets/21aea873-a335-4bbd-878c-d25dc61337cf

---

## Architecture overview

Three off-chain processes talk to two on-chain registries and one custom escrow contract.

```mermaid
graph TD
    subgraph "Off-chain"
        B[Buyer Agent<br/>:3001]
        SA[Seller A Agent<br/>:4001]
        SB[Seller B Agent<br/>:4002]
        D[Dashboard<br/>:3000]
        OL[Ollama<br/>:11434<br/>gemma4:e4b]
    end

    subgraph "Base Sepolia"
        IR[IdentityRegistry<br/>ERC-8004]
        RR[ReputationRegistry<br/>ERC-8004]
        ESC[ReputationGatedEscrow]
        USDC[USDC]
    end

    B -->|"1. read reputation"| RR
    B -->|"2. x402 probe"| SA
    B -->|"3. createTrade / fund"| ESC
    ESC -->|"holds"| USDC
    SA -->|"fetch task"| B
    SA -->|"summarize"| OL
    SA -->|"deliverTask"| ESC
    B -->|"fetch deliverable"| SA
    B -->|"evaluate"| OL
    B -->|"confirmAndRelease"| ESC
    ESC -->|"release"| USDC
    B -->|"giveFeedback x3"| RR
    D -->|"SSE event stream"| B
```

The escrow contract is non-upgradeable and ownerless — no admin key can pause or redirect funds. Failure paths (seller no-show, buyer disappearance) are handled by `reclaim` and `autoRelease` with time-based deadlines baked into the contract.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the full state machine, all five failure-mode sequence diagrams, and the storage slot layout.

---

## Deployed addresses (Base Sepolia)

| Contract | Address | Basescan |
|---|---|---|
| ReputationGatedEscrow | `0x19580B3c2f8Eb1b0ACC2DfbEf402941D783FAFeD` | [view](https://sepolia.basescan.org/address/0x19580B3c2f8Eb1b0ACC2DfbEf402941D783FAFeD) |
| IdentityRegistry (ERC-8004) | `0x8004A818BFB912233c491871b3d84c89A494BD9e` | [view](https://sepolia.basescan.org/address/0x8004A818BFB912233c491871b3d84c89A494BD9e) |
| ReputationRegistry (ERC-8004) | `0x8004B663056A597Dffe9eCcC1965A193B7388713` | [view](https://sepolia.basescan.org/address/0x8004B663056A597Dffe9eCcC1965A193B7388713) |
| USDC (Base Sepolia) | `0x036CbD53842c5426634e7929541eC2318f3dCF7e` | [view](https://sepolia.basescan.org/address/0x036CbD53842c5426634e7929541eC2318f3dCF7e) |

Agent IDs (registered on IdentityRegistry): Buyer `5631`, SellerA `5632`, SellerB `5633`.

---

## Integrate this into your agent in 20 lines

```typescript
import { AgentKit } from "@coinbase/agentkit";
import { ViemWalletProvider } from "@coinbase/agentkit";
import { escrowActionProvider, erc8004ActionProvider } from "@repo/agentkit-extensions";
import { createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";

const account = privateKeyToAccount(process.env.PRIVATE_KEY as `0x${string}`);
const walletClient = createWalletClient({ account, chain: baseSepolia, transport: http(RPC_URL) });
const walletProvider = new ViemWalletProvider(walletClient as any, { rpcUrl: RPC_URL });

const agentKit = await AgentKit.from({
  walletProvider,
  actionProviders: [
    escrowActionProvider({ escrowAddress: "0x19580B3c2f8Eb1b0ACC2DfbEf402941D783FAFeD" }),
    erc8004ActionProvider(),
  ],
});

// Invoke any action directly — no LLM in the call path
const action = agentKit.getActions().find(a => a.name === "EscrowActionProvider_create_trade");
const result = JSON.parse(await action!.invoke({ sellerAgentId, buyerAgentId, amount, taskURI, taskHash }));
console.log("Trade created:", result.tradeId);
```

`packages/agentkit-extensions` exports two providers: `escrowActionProvider` (trade lifecycle) and `erc8004ActionProvider` (agent identity and feedback). Both can be dropped into any existing AgentKit project.

---

## What this unlocks

**Quality-gated API access.** An AI agent that needs a summarization or data enrichment service can read the provider's on-chain reputation before committing payment. Providers with high error rates are skipped at the protocol layer, not filtered ad-hoc in application code. The pattern extends to any service where quality can be expressed as a score written by verified paying clients.

**Self-enforcing agent marketplaces.** A marketplace that lists AI service providers can adopt ERC-8004 and `ReputationGatedEscrow` such that bad actors lose access automatically when their reputation falls below threshold. No moderation queue, no manual review cycle — the gating is enforced at trade creation time, and the reputation data comes from verified paying clients, not self-reported metrics.

**Reputation-gated procurement loops.** An enterprise agent managing recurring vendor payments can gate each payment on the vendor's current reputation, not just on contract terms. A vendor whose quality degrades over time sees their approval rate fall and eventually gets deselected, without any human intervention. The escrow contract provides the audit trail; the registry provides the score.

---

## What is actually agentic about this

The honest answer: not as much as the word "agentic" implies, and that is deliberate.

The LLM is used at exactly two points: the seller calls Gemma 4 E4B to summarize a URL, and the buyer calls Gemma 4 E4B to score the summary. Both are single-shot calls to the local Ollama server via direct HTTP — no LangChain wrapper, no tool-calling loop, no multi-step reasoning chain. The model reads some text, produces a structured response, and the deterministic code moves on.

Everything else — trade creation, escrow funding, delivery acknowledgment, payment settlement, and feedback posting — is a deterministic state machine. The buyer polls for on-chain events, checks conditions, and invokes the next action directly via `agentKit.getActions().find(...).invoke(...)`. The sellers do the same.

Wrapping the full trade lifecycle in a ReAct loop is the v2 target. The reason it is not v1 is practical: Gemma 4 E4B running locally does not reliably propagate tool observations through multi-step sequences. Putting that unreliability in the payment path — where a stuck agent means locked funds — is the wrong trade-off at this model capability level. The deterministic path is more robust, more auditable, and easier to test.

The part that is genuinely agentic: the buyer makes a real economic decision (which seller to hire) based on live on-chain data, and the outcome has real on-chain consequences. That decision is not scripted — the selection changes based on accumulated feedback from prior trades.

---

## Limitations (v1)

- Testnet only. No mainnet deployment.
- Pre-configured sellers; no real discovery layer or indexer.
- Both sellers use the same model — reputation differences are seeded, not earned through actual performance differences.
- No pause switch on the escrow contract.
- `autoRelease` requires manual invocation: `pnpm tsx scripts/auto-release.ts <tradeId>`.
- Fork tests are not included for the live deployment.
- Dashboard is localhost-only; no public deployment.

---

## v2 roadmap

- ReAct loop over the full trade lifecycle, contingent on local model reliability
- Real seller discovery via an ERC-8004 indexer
- Seller B uses a less capable model so the gating is empirically justified, not seeded
- Mainnet deployment
- ERC-7579 modules for reputation-gated smart wallet validation
- Composite reputation scoring across multiple tags and reviewer weights
- Multi-asset settlement
- Validation Registry integration
- Public dashboard deployment
- EIP-2612 permit-based funding (approve + fund in one transaction)

---

## Repo layout

```
/
├── README.md
├── ARCHITECTURE.md
├── LICENSE
├── package.json
├── pnpm-workspace.yaml
│
├── contracts/                      # Foundry project
│   ├── src/ReputationGatedEscrow.sol
│   └── test/
│
├── packages/
│   ├── shared/                     # ABIs, TypeScript types
│   └── agentkit-extensions/        # escrowActionProvider, erc8004ActionProvider
│
├── apps/
│   ├── buyer-agent/                # Discovery, gating, trade lifecycle, evaluation
│   ├── seller-agent/               # x402 server, URL summarization, delivery
│   └── dashboard/                  # Next.js 15 — operations dashboard + /flow animation
│
├── scripts/
│   ├── seed.ts                     # Deploy and seed all on-chain state
│   ├── demo.sh                     # Boot all processes in tmux
│   ├── reset.sh                    # Clear state, restore templates
│   └── auto-release.ts             # Manual autoRelease invocation
│
└── docs/
    └── demo-flow.gif               # Drop in your flow recording here
```

---

## License and attribution

MIT — see [LICENSE](LICENSE).

Independent work. Not affiliated with Anthropic, Coinbase, or Base.

Standards referenced: [ERC-8004](https://eips.ethereum.org/EIPS/eip-8004) · [x402](https://x402.org) · [AgentKit](https://docs.cdp.coinbase.com/agentkit/docs/welcome) · [CDP Smart Wallets](https://docs.cdp.coinbase.com/smart-wallets/docs/welcome)

<!-- v1 implementation note: ReAct loop replaced with direct invokeAction per §2.3 -->

<!-- readme: quickstart section tightened, broken link to basescan fixed -->
