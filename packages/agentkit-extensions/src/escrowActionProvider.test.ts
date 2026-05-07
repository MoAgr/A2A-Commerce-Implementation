import { describe, test, expect, vi, beforeEach } from "vitest";
import { EscrowActionProvider, escrowActionProvider } from "./escrowActionProvider.js";
import { EvmWalletProvider } from "@coinbase/agentkit";
import { type Address } from "viem";

const TEST_ESCROW = "0x1234000000000000000000000000000000005678" as Address;

function makeMockWallet(overrides: Partial<EvmWalletProvider> = {}): EvmWalletProvider {
  return {
    readContract: vi.fn(),
    sendTransaction: vi.fn().mockResolvedValue("0xdeadbeef"),
    waitForTransactionReceipt: vi.fn().mockResolvedValue({ logs: [] }),
    getAddress: vi.fn().mockReturnValue("0x0000000000000000000000000000000000000001"),
    getNetwork: vi.fn().mockReturnValue({ chainId: "84532", protocolFamily: "evm", networkId: "base-sepolia" }),
    getBalance: vi.fn(),
    nativeTransfer: vi.fn(),
    getName: vi.fn().mockReturnValue("mock"),
    sign: vi.fn(),
    signMessage: vi.fn(),
    signTypedData: vi.fn(),
    signTransaction: vi.fn(),
    getPublicClient: vi.fn(),
    toSigner: vi.fn(),
    ...overrides,
  } as unknown as EvmWalletProvider;
}

// AgentKit prefixes action names with ClassName_: "EscrowActionProvider_create_trade"
function actionKey(name: string): string {
  return `EscrowActionProvider_${name}`;
}

type ActionEntry = { schema: { safeParse: (v: unknown) => { success: boolean } }; invoke: (args: unknown) => Promise<string>; name: string };
type ActionMap = Map<string, ActionEntry>;

function getActions(provider: EscrowActionProvider): ActionMap {
  const raw = provider.getActions(makeMockWallet());
  return new Map(raw.map((a) => [a.name, a as never]));
}

describe("EscrowActionProvider — supportsNetwork", () => {
  test("returns true for chainId 84532", () => {
    const provider = new EscrowActionProvider({ escrowAddress: TEST_ESCROW });
    expect(provider.supportsNetwork({ chainId: "84532", protocolFamily: "evm" })).toBe(true);
  });

  test("returns false for chainId 1 (mainnet)", () => {
    const provider = new EscrowActionProvider({ escrowAddress: TEST_ESCROW });
    expect(provider.supportsNetwork({ chainId: "1", protocolFamily: "evm" })).toBe(false);
  });

  test("returns false when chainId is undefined", () => {
    const provider = new EscrowActionProvider({ escrowAddress: TEST_ESCROW });
    expect(provider.supportsNetwork({ protocolFamily: "evm" })).toBe(false);
  });
});

describe("EscrowActionProvider — factory", () => {
  test("escrowActionProvider() returns an instance", () => {
    expect(escrowActionProvider({ escrowAddress: TEST_ESCROW })).toBeInstanceOf(EscrowActionProvider);
  });

  test("getActions returns 8 actions", () => {
    const provider = new EscrowActionProvider({ escrowAddress: TEST_ESCROW });
    const actions = provider.getActions(makeMockWallet());
    expect(actions).toHaveLength(8);
  });
});

describe("EscrowActionProvider — create_trade schema validation", () => {
  let provider: EscrowActionProvider;
  beforeEach(() => { provider = new EscrowActionProvider({ escrowAddress: TEST_ESCROW }); });

  const validCreateTrade = {
    sellerAgentId: "2",
    buyerAgentId: "1",
    amount: "1000000",
    taskURI: "https://example.com/task.json",
    taskHash: `0x${"ab".repeat(32)}`,
    gatingObservedRate: 8000,
    gatingObservedCount: 5,
    gatingThresholdRate: 7000,
    noFeedbackOptIn: false,
  };

  test("accepts all 9 required fields", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("create_trade"))!.schema.safeParse(validCreateTrade);
    expect(result.success).toBe(true);
  });

  test("rejects when sellerAgentId is missing", () => {
    const actions = getActions(provider);
    const { sellerAgentId: _sellerAgentId, ...rest } = validCreateTrade;
    void _sellerAgentId;
    const result = actions.get(actionKey("create_trade"))!.schema.safeParse(rest);
    expect(result.success).toBe(false);
  });

  test("rejects when taskHash is not 32-byte hex", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("create_trade"))!.schema.safeParse({
      ...validCreateTrade,
      taskHash: "0xshort",
    });
    expect(result.success).toBe(false);
  });

  test("rejects when taskURI is not a URL", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("create_trade"))!.schema.safeParse({
      ...validCreateTrade,
      taskURI: "not-a-url",
    });
    expect(result.success).toBe(false);
  });

  test("rejects when gatingObservedRate exceeds 10000", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("create_trade"))!.schema.safeParse({
      ...validCreateTrade,
      gatingObservedRate: 10001,
    });
    expect(result.success).toBe(false);
  });
});

describe("EscrowActionProvider — fund_trade schema validation", () => {
  let provider: EscrowActionProvider;
  beforeEach(() => { provider = new EscrowActionProvider({ escrowAddress: TEST_ESCROW }); });

  test("rejects when tradeId is missing", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("fund_trade"))!.schema.safeParse({ amount: "1000000" });
    expect(result.success).toBe(false);
  });

  test("rejects when amount is not a numeric string", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("fund_trade"))!.schema.safeParse({ tradeId: "1", amount: "abc" });
    expect(result.success).toBe(false);
  });

  test("accepts valid tradeId and amount", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("fund_trade"))!.schema.safeParse({ tradeId: "1", amount: "1000000" });
    expect(result.success).toBe(true);
  });
});

describe("EscrowActionProvider — acknowledge_task schema validation", () => {
  let provider: EscrowActionProvider;
  beforeEach(() => { provider = new EscrowActionProvider({ escrowAddress: TEST_ESCROW }); });

  test("rejects when tradeId is missing", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("acknowledge_task"))!.schema.safeParse({});
    expect(result.success).toBe(false);
  });

  test("rejects non-numeric tradeId", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("acknowledge_task"))!.schema.safeParse({ tradeId: "abc" });
    expect(result.success).toBe(false);
  });
});

describe("EscrowActionProvider — deliver_task schema validation", () => {
  let provider: EscrowActionProvider;
  beforeEach(() => { provider = new EscrowActionProvider({ escrowAddress: TEST_ESCROW }); });

  const validDeliver = {
    tradeId: "1",
    deliverableURI: "https://example.com/deliverable.json",
    deliverableHash: `0x${"cd".repeat(32)}`,
  };

  test("accepts valid inputs", () => {
    const actions = getActions(provider);
    expect(actions.get(actionKey("deliver_task"))!.schema.safeParse(validDeliver).success).toBe(true);
  });

  test("rejects when deliverableURI is not a URL", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("deliver_task"))!.schema.safeParse({
      ...validDeliver,
      deliverableURI: "not-a-url",
    });
    expect(result.success).toBe(false);
  });

  test("rejects when deliverableHash is malformed", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("deliver_task"))!.schema.safeParse({
      ...validDeliver,
      deliverableHash: "0xshort",
    });
    expect(result.success).toBe(false);
  });
});

describe("EscrowActionProvider — confirm_and_release schema validation", () => {
  let provider: EscrowActionProvider;
  beforeEach(() => { provider = new EscrowActionProvider({ escrowAddress: TEST_ESCROW }); });

  test("rejects score > 100", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("confirm_and_release"))!.schema.safeParse({ tradeId: "1", score: 101 });
    expect(result.success).toBe(false);
  });

  test("rejects score < 0", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("confirm_and_release"))!.schema.safeParse({ tradeId: "1", score: -1 });
    expect(result.success).toBe(false);
  });

  test("accepts score of 0", () => {
    const actions = getActions(provider);
    expect(actions.get(actionKey("confirm_and_release"))!.schema.safeParse({ tradeId: "1", score: 0 }).success).toBe(true);
  });

  test("accepts score of 100", () => {
    const actions = getActions(provider);
    expect(actions.get(actionKey("confirm_and_release"))!.schema.safeParse({ tradeId: "1", score: 100 }).success).toBe(true);
  });
});

describe("EscrowActionProvider — auto_release, reclaim_trade, read_trade schema validation", () => {
  let provider: EscrowActionProvider;
  beforeEach(() => { provider = new EscrowActionProvider({ escrowAddress: TEST_ESCROW }); });

  test("auto_release rejects missing tradeId", () => {
    const actions = getActions(provider);
    expect(actions.get(actionKey("auto_release"))!.schema.safeParse({}).success).toBe(false);
  });

  test("reclaim_trade rejects missing tradeId", () => {
    const actions = getActions(provider);
    expect(actions.get(actionKey("reclaim_trade"))!.schema.safeParse({}).success).toBe(false);
  });

  test("read_trade rejects missing tradeId", () => {
    const actions = getActions(provider);
    expect(actions.get(actionKey("read_trade"))!.schema.safeParse({}).success).toBe(false);
  });
});

describe("EscrowActionProvider — happy path mocks", () => {
  test("read_trade serializes bigints as strings", async () => {
    const trade = {
      buyerAgentId: 1n,
      sellerAgentId: 2n,
      buyerWallet: "0x0000000000000000000000000000000000000001",
      createdAt: 1700000000n,
      gatingObservedRate: 8000,
      sellerWallet: "0x0000000000000000000000000000000000000002",
      fundedAt: 0n,
      state: 1,
      noFeedbackOptIn: false,
      amount: 1000000n,
      taskHash: `0x${"ab".repeat(32)}`,
      deliverableHash: `0x${"00".repeat(32)}`,
      acknowledgedAt: 0n,
      deliveredAt: 0n,
      gatingObservedCount: 5,
      gatingThresholdRate: 7000,
      finalScore: 0,
      responseTimeMs: 0,
    };
    const wallet = makeMockWallet({ readContract: vi.fn().mockResolvedValue(trade) });
    const provider = new EscrowActionProvider({ escrowAddress: TEST_ESCROW });
    const actions = provider.getActions(wallet);
    const action = actions.find((a) => a.name === actionKey("read_trade"))!;
    const result = JSON.parse(await action.invoke({ tradeId: "1" }));
    expect(result.buyerAgentId).toBe("1");
    expect(result.amount).toBe("1000000");
  });

  test("create_trade returns a tradeId field", async () => {
    const wallet = makeMockWallet({
      sendTransaction: vi.fn().mockResolvedValue("0xhash1"),
      waitForTransactionReceipt: vi.fn().mockResolvedValue({
        logs: [{ topics: ["0xtopic0", "0x0000000000000000000000000000000000000000000000000000000000000001"] }],
      }),
    });
    const provider = new EscrowActionProvider({ escrowAddress: TEST_ESCROW });
    const actions = provider.getActions(wallet);
    const action = actions.find((a) => a.name === actionKey("create_trade"))!;
    const result = JSON.parse(
      await action.invoke({
        sellerAgentId: "2",
        buyerAgentId: "1",
        amount: "1000000",
        taskURI: "https://example.com/task.json",
        taskHash: `0x${"ab".repeat(32)}`,
        gatingObservedRate: 8000,
        gatingObservedCount: 5,
        gatingThresholdRate: 7000,
        noFeedbackOptIn: false,
      })
    );
    expect(result).toHaveProperty("tradeId");
  });

  test("fund_trade returns both approveTx and fundTx", async () => {
    let callCount = 0;
    const wallet = makeMockWallet({
      sendTransaction: vi.fn().mockImplementation(() => {
        callCount++;
        return Promise.resolve(callCount === 1 ? "0xapprovehash" : "0xfundhash");
      }),
    });
    const provider = new EscrowActionProvider({ escrowAddress: TEST_ESCROW });
    const actions = provider.getActions(wallet);
    const action = actions.find((a) => a.name === actionKey("fund_trade"))!;
    const result = JSON.parse(await action.invoke({ tradeId: "1", amount: "1000000" }));
    expect(result).toHaveProperty("approveTx");
    expect(result).toHaveProperty("fundTx");
    expect(result.approveTx).toBe("0xapprovehash");
    expect(result.fundTx).toBe("0xfundhash");
  });
});
