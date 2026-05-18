# Architecture

This document covers the component structure, state machine, failure-mode sequence diagrams, data model, trust assumptions, and key design decisions for the Reputation-Gated Agent Escrow system.

---

## 1. Component diagram

```mermaid
graph TD
    subgraph Off-chain
        B["Buyer Agent<br/>Node.js · :3001<br/>discovery · gating · evaluation"]
        SA["Seller A Agent<br/>Node.js · :4001<br/>x402 server · summarizer"]
        SB["Seller B Agent<br/>Node.js · :4002<br/>x402 server · summarizer"]
        D["Dashboard<br/>Next.js 15 · :3000<br/>operations + flow viz"]
        OL["Ollama<br/>:11434<br/>gemma4:e4b"]
        FS_B["Buyer file server<br/>:3001/content/"]
        FS_SA["SellerA file server<br/>:4001/deliverable/"]
    end

    subgraph "Base Sepolia (chainId 84532)"
        IR["IdentityRegistry<br/>0x8004A818…<br/>ERC-8004 agent NFTs"]
        RR["ReputationRegistry<br/>0x8004B663…<br/>ERC-8004 feedback scores"]
        ESC["ReputationGatedEscrow<br/>0x19580B3c…<br/>custom escrow contract"]
        USDC["USDC<br/>0x036CbD53…"]
    end

    B -->|"getSummary(agentId, reviewers)"| RR
    B -->|"GET /summarize — x402 probe"| SA
    B -->|"GET /summarize — x402 probe"| SB
    B -->|"createTrade · fund"| ESC
    ESC -->|"safeTransferFrom → holds"| USDC
    B -->|"PUT /content/hash"| FS_B
    SA -->|"GET /content/hash"| FS_B
    SA -->|"POST generate"| OL
    SA -->|"PUT /deliverable/hash"| FS_SA
    SA -->|"acknowledgeTask · deliverTask"| ESC
    B -->|"GET /deliverable/hash"| FS_SA
    B -->|"POST generate (eval)"| OL
    B -->|"confirmAndRelease(score)"| ESC
    ESC -->|"safeTransfer → releases"| USDC
    B -->|"giveFeedback ×3"| RR
    D -->|"SSE /api/events"| B
    SA -->|"register(agentURI)"| IR
    SB -->|"register(agentURI)"| IR
    B -->|"register(agentURI)"| IR
```

**Key properties:**
- The buyer and both sellers each hold a CDP Smart Wallet (account-abstraction) that sends on-chain transactions.
- The escrow contract holds USDC directly; it has no owner and no upgrade mechanism.
- The dashboard is read-only — it streams events from the buyer agent's SSE endpoint and renders them. It sends no transactions.
- Ollama runs locally and is not in the payment path — an LLM failure triggers a deterministic fallback (score=50), not a stuck trade.

---

## 2. State machine

```mermaid
stateDiagram-v2
    [*] --> Created : createTrade()

    Created --> Cancelled : cancel()
    Created --> Funded : fund()

    Funded --> TaskOngoing : acknowledgeTask()
    Funded --> Expired : reclaim()\n[after DELIVERY_DEADLINE]

    TaskOngoing --> Delivered : deliverTask()
    TaskOngoing --> Expired : reclaim()\n[after DELIVERY_DEADLINE]

    Delivered --> Settled : confirmAndRelease(score)
    Delivered --> Settled : autoRelease()\n[after AUTO_RELEASE_WINDOW]

    Cancelled --> [*]
    Expired --> [*]
    Settled --> [*]
```

**Deadlines (contract constants):**
- `DELIVERY_DEADLINE = 30 minutes` from `fundedAt` — buyer can reclaim if seller has not delivered
- `AUTO_RELEASE_WINDOW = 15 minutes` from `deliveredAt` — anyone can call `autoRelease` if buyer has not confirmed

Invalid transitions revert with `InvalidState`. All settlement paths (`confirmAndRelease`, `autoRelease`, `reclaim`) follow Checks-Effects-Interactions and are guarded by `nonReentrant`.

---

## 3. Sequence diagrams

### 3.1 Happy path

```mermaid
sequenceDiagram
    participant B as Buyer Agent
    participant RR as ReputationRegistry
    participant SA as Seller A
    participant ESC as Escrow
    participant USDC as USDC
    participant OL as Ollama

    B->>RR: getSummary(sellerA, reviewers, "successRate")
    RR-->>B: {count:5, summaryValue:94}
    B->>RR: getSummary(sellerB, reviewers, "successRate")
    RR-->>B: {count:5, summaryValue:42}
    Note over B: sellerA passes (94% > 75%), sellerB rejected

    B->>SA: GET /summarize (x402 probe)
    SA-->>B: 402 Payment Required + price

    B->>ESC: createTrade(sellerAId, buyerId, amount, taskURI, taskHash, gatingData)
    ESC-->>B: tradeId
    B->>USDC: approve(escrow, amount)
    B->>ESC: fund(tradeId)
    ESC->>USDC: safeTransferFrom(buyer, escrow, amount)

    SA->>ESC: acknowledgeTask(tradeId)
    SA->>B: GET /content/{taskHash}
    B-->>SA: TaskDescription JSON
    SA->>OL: generate(summarize prompt)
    OL-->>SA: summary text
    SA->>ESC: deliverTask(tradeId, deliverableURI, deliverableHash)

    B->>SA: GET /deliverable/{hash}
    SA-->>B: Deliverable JSON
    B->>OL: generate(eval prompt)
    OL-->>B: {accuracy, relevance, formatCompliance, rationale}
    B->>ESC: confirmAndRelease(tradeId, score)
    ESC->>USDC: safeTransfer(sellerWallet, amount)

    B->>RR: giveFeedback(sellerAId, successRate, score)
    B->>RR: giveFeedback(sellerAId, starred, ...)
    B->>RR: giveFeedback(sellerAId, responseTime, ms)
```

### 3.2 Seller never acknowledges → buyer reclaims

```mermaid
sequenceDiagram
    participant B as Buyer Agent
    participant ESC as Escrow
    participant RR as ReputationRegistry

    B->>ESC: createTrade(...)
    B->>ESC: fund(tradeId)
    Note over ESC: state = Funded
    Note over B: polls for TaskAcknowledged event
    Note over B: DELIVERY_DEADLINE (30 min) passes with no ack
    B->>ESC: reclaim(tradeId)
    ESC-->>B: refund USDC
    Note over ESC: state = Expired
    B->>RR: giveFeedback(sellerAId, successRate, 0)
```

### 3.3 Seller acknowledges but never delivers → buyer reclaims

```mermaid
sequenceDiagram
    participant SA as Seller A
    participant B as Buyer Agent
    participant ESC as Escrow
    participant RR as ReputationRegistry

    B->>ESC: fund(tradeId)
    SA->>ESC: acknowledgeTask(tradeId)
    Note over ESC: state = TaskOngoing
    Note over B: polls for TaskDelivered event
    Note over B: DELIVERY_DEADLINE passes with no delivery
    B->>ESC: reclaim(tradeId)
    ESC-->>B: refund USDC
    Note over ESC: state = Expired
    B->>RR: giveFeedback(sellerAId, successRate, 0)
```

### 3.4 Seller delivers but buyer disappears → autoRelease

```mermaid
sequenceDiagram
    participant SA as Seller A
    participant Anyone as Anyone
    participant ESC as Escrow
    participant USDC as USDC

    SA->>ESC: deliverTask(tradeId, uri, hash)
    Note over ESC: state = Delivered
    Note over SA: buyer goes offline
    Note over ESC: AUTO_RELEASE_WINDOW (15 min) elapses
    Anyone->>ESC: autoRelease(tradeId)
    ESC->>USDC: safeTransfer(sellerWallet, amount)
    Note over ESC: state = Settled, finalScore = 50
    Note over SA: manually invoke via scripts/auto-release.ts
```

### 3.5 Hash mismatch on deliverable → confirmAndRelease(0)

```mermaid
sequenceDiagram
    participant SA as Seller A
    participant B as Buyer Agent
    participant ESC as Escrow
    participant RR as ReputationRegistry

    SA->>ESC: deliverTask(tradeId, uri, hash)
    B->>SA: GET /deliverable/{hash}
    SA-->>B: Deliverable JSON
    Note over B: recompute sha256(content) ≠ on-chain deliverableHash
    Note over B: treat as failed delivery — score = 0
    B->>ESC: confirmAndRelease(tradeId, 0)
    Note over ESC: funds released to seller (buyer chose to settle)
    B->>RR: giveFeedback(sellerAId, successRate, 0)
    B->>RR: giveFeedback(sellerAId, starred, 0)
    B->>RR: giveFeedback(sellerAId, responseTime, ms)
```

---

## 4. Data model

### 4.1 Trade struct (8 storage slots)

```solidity
struct Trade {
    // Slot 1
    uint256 buyerAgentId;

    // Slot 2
    uint256 sellerAgentId;

    // Slot 3: address (20B) + uint64 (8B) + uint16 (2B) = 30B, 2B padding
    address buyerWallet;        // 20 bytes
    uint64  createdAt;          //  8 bytes
    uint16  gatingObservedRate; //  2 bytes   observed success rate in bps

    // Slot 4: address (20B) + uint64 (8B) + uint8 (1B) + bool (1B) = 30B, 2B padding
    address sellerWallet;       // 20 bytes
    uint64  fundedAt;           //  8 bytes
    uint8   state;              //  1 byte    TradeState enum
    bool    noFeedbackOptIn;    //  1 byte

    // Slot 5
    uint256 amount;             // USDC in atomic units (6 decimals)

    // Slot 6
    bytes32 taskHash;           // sha256 of TaskDescription JSON

    // Slot 7
    bytes32 deliverableHash;    // sha256 of Deliverable JSON

    // Slot 8: uint64 + uint64 + uint16 + uint16 + uint8 + uint32 = 22B, 10B padding
    uint64  acknowledgedAt;     //  8 bytes
    uint64  deliveredAt;        //  8 bytes
    uint16  gatingObservedCount;//  2 bytes
    uint16  gatingThresholdRate;//  2 bytes   buyer's configured threshold in bps
    uint8   finalScore;         //  1 byte    0–100
    uint32  responseTimeMs;     //  4 bytes
}
```

Verified via `forge inspect ReputationGatedEscrow storageLayout` — 8 slots exactly.

**Why this packing matters:** each `SLOAD` costs 2100 gas cold. Packing 8 fields into slot 3 and 6 fields into slot 8 means a `getTrade` view call touches 8 slots instead of the 16+ an unpacked struct would require.

### 4.2 TypeScript types

```typescript
// packages/shared/src/types.ts

export interface TaskDescription {
  type: "url-summarize";
  targetUrl: string;
  maxWords: number;
  tone: "neutral" | "executive" | "technical";
  createdAt: string;      // ISO 8601
  buyerAgentId: string;   // stringified uint256
}

export interface Deliverable {
  type: "url-summarize-result";
  taskHash: `0x${string}`;    // hex sha256 of the TaskDescription JSON
  summary: string;
  wordCount: number;
  modelUsed: string;          // e.g. "gemma4:e4b"
  createdAt: string;
  sellerAgentId: string;
}

export interface EvaluationResult {
  score: number;              // 0–100, average of three rubric scores
  responseTimeMs: number;
  rubric: {
    accuracy: number;         // factual correctness vs source URL
    relevance: number;        // addresses the task
    formatCompliance: number; // matches maxWords and tone
  };
  rationale: string;
}
```

### 4.3 ERC-8004 off-chain file shapes

**Agent registration file** (resolved from `agentURI` on-chain):

```json
{
  "type": "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
  "name": "DemoSellerA",
  "description": "Summarizes a URL into N words. High-reputation seller. v1.",
  "image": "http://localhost:4001/avatar.png",
  "services": [
    { "name": "web",  "endpoint": "http://localhost:4001/" },
    { "name": "x402", "endpoint": "http://localhost:4001/summarize" }
  ],
  "x402Support": true,
  "active": true,
  "registrations": [
    {
      "agentId": "5632",
      "agentRegistry": "eip155:84532:0x8004A818BFB912233c491871b3d84c89A494BD9e"
    }
  ],
  "supportedTrust": ["reputation"]
}
```

**Feedback URI file** (buyer publishes when calling `giveFeedback`):

```json
{
  "agentRegistry": "eip155:84532:0x8004B663056A597Dffe9eCcC1965A193B7388713",
  "agentId": "5632",
  "clientAddress": "eip155:84532:0x1861ba0Db06594e0C2DFbf952E196689AFc38253",
  "createdAt": "2026-05-06T15:40:00Z",
  "value": 94,
  "valueDecimals": 0,
  "tag1": "successRate",
  "endpoint": "http://localhost:4001/summarize",
  "proofOfPayment": {
    "fromAddress": "0x1861ba0Db06594e0C2DFbf952E196689AFc38253",
    "toAddress": "0x19580B3c2f8Eb1b0ACC2DfbEf402941D783FAFeD",
    "chainId": "84532",
    "txHash": "0x..."
  }
}
```

---

## 5. Trust model

Five assumptions accepted in v1. Each is explicit, not accidental.

| Assumption | Rationale for accepting in v1 |
|---|---|
| **Testnet only** | USDC on Base Sepolia is faucet-funded. Real-fund risk is zero. Mainnet requires a formal audit. |
| **`block.timestamp` for deadlines** | Miner manipulation is bounded to ~15 seconds on Base. Acceptable for 30-minute and 15-minute windows. |
| **Buyer-supplied gating data is sworn, not verified** | The contract stores the buyer's claimed reputation snapshot. A malicious buyer could lie. Honest-buyer assumption is reasonable when the buyer is the one at economic risk in the trade. Moving gating on-chain via storage reads is a v2 option. |
| **No pause switch** | A bug means redeploy. Acceptable for a testnet portfolio piece where funds at risk are faucet tokens. A production deployment would require an owner-controlled pause with a timelocked upgrade path. |
| **`agentWallet` reset on NFT transfer** | Per ERC-8004, transferring an agent NFT clears the bound smart wallet. The escrow snapshots `sellerWallet` at `createTrade`, so the original seller still gets paid even if the NFT moves mid-trade. This is a feature (buyer's intent is preserved), but it means the new NFT owner is not automatically the payment recipient. |

---

## 6. Why this architecture

### Deterministic state machine, not a ReAct loop

The trade lifecycle is implemented as a deterministic state machine: the buyer polls for on-chain events, checks conditions, and invokes the next action directly. No LLM is in the payment-critical path.

The alternative — wrapping the entire lifecycle in a tool-calling ReAct loop — was evaluated and rejected for v1. Gemma 4 E4B running locally via Ollama does not reliably propagate tool observations through multi-step sequences at the current model capability level. In practice this means the model re-calls the same action rather than advancing state. Putting that unreliability in the payment path, where a stuck agent means locked funds, is the wrong trade-off. The deterministic path is more robust, fully auditable, and straightforward to test. When local model reliability improves, the state machine can be replaced with a loop without modifying the contracts.

The LLM is used at exactly two points where judgment is actually required: producing a bounded text summary (seller) and scoring that summary against a rubric (buyer). Both are single-shot calls to Ollama via direct HTTP. If either fails, the code falls back deterministically (score=50 for evaluation failures; the task expires via the reclaim path if the seller cannot summarize).

### Three feedback entries per trade

One `giveFeedback` call per rubric dimension — `successRate`, `starred`, `responseTime` — rather than one aggregate call. This preserves the dimensional structure in the registry and allows future consumers to query specific dimensions independently. ERC-8004's `getSummary` accepts `tag1`/`tag2` filters, so the three entries are independently queryable.

### Buyer-published task descriptions

The buyer publishes the task as a JSON file on its local file server. The seller fetches it by hash. This keeps the task specification canonical (the buyer owns it) and avoids encoding arbitrary task content on-chain. The on-chain `taskHash` is the sha256 commitment — the buyer can prove what they ordered, and the seller's `deliverableHash` is the sha256 of what they produced. Any mismatch is detectable off-chain without on-chain arbitration.

### No feedbackAuth pre-authorization (OQ-1)

Per SPEC §10, the escrow does not relay feedback on behalf of the buyer. The buyer's CDP wallet calls `ReputationRegistry.giveFeedback` directly after settlement. This means the buyer's wallet address becomes the `clientAddress` in the reputation entry, which is the correct semantic: the entity that paid is the one whose opinion is recorded. Pre-authorizing the escrow as a feedback relay would conflate the escrow (a payment mechanism) with the feedback source (the buyer's judgment).

### Direct Ollama HTTP, not LangChain

Both agents call `http://localhost:11434/api/generate` directly and parse the JSON response with a regex match and `JSON.parse`. LangChain packages are present as dependencies (from an earlier design iteration) but are not on the critical path. The direct HTTP approach reduces surface area, removes a dependency that adds latency and error modes, and makes the call pattern explicit in the code rather than hidden inside an abstraction layer. For two single-shot calls per trade cycle, the LangChain wrapper provides no practical benefit.

### x402 for price negotiation, escrow for settlement

The seller advertises a price via an x402 `402 Payment Required` response. The buyer uses this as a discovery signal — it confirms the seller is x402-capable and reveals the asking price. The buyer then creates an escrow trade at that price rather than paying x402 directly. This keeps the seller's x402 endpoint canonical and reusable by buyers who want direct payment without escrow, while letting our buyer route through escrow for the settlement and reputation guarantees it provides.

<!-- aligned with v1: buyer uses direct invokeAction, LLM only for evaluate() -->
