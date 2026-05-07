import { describe, test, expect, vi, beforeEach } from "vitest";
import { Erc8004ActionProvider, erc8004ActionProvider } from "./erc8004ActionProvider.js";
import { EvmWalletProvider } from "@coinbase/agentkit";

function makeMockWallet(overrides: Partial<EvmWalletProvider> = {}): EvmWalletProvider {
  return {
    readContract: vi.fn(),
    sendTransaction: vi.fn().mockResolvedValue("0xdeadbeef"),
    waitForTransactionReceipt: vi.fn().mockResolvedValue({ logs: [] }),
    getAddress: vi.fn().mockReturnValue("0x0000000000000000000000000000000000000001"),
    getNetwork: vi.fn().mockReturnValue({ chainId: "84532", protocolFamily: "evm", networkId: "base-sepolia" }),
    signTypedData: vi.fn().mockResolvedValue("0xsig"),
    getBalance: vi.fn(),
    nativeTransfer: vi.fn(),
    getName: vi.fn().mockReturnValue("mock"),
    sign: vi.fn(),
    signMessage: vi.fn(),
    signTransaction: vi.fn(),
    getPublicClient: vi.fn(),
    toSigner: vi.fn(),
    ...overrides,
  } as unknown as EvmWalletProvider;
}

// AgentKit prefixes action names with ClassName_: "Erc8004ActionProvider_register_agent"
function actionKey(name: string): string {
  return `Erc8004ActionProvider_${name}`;
}

type ActionMap = Map<string, { schema: { safeParse: (v: unknown) => { success: boolean } }; invoke: (args: unknown) => Promise<string> }>;

function getActions(provider: Erc8004ActionProvider): ActionMap {
  const raw = provider.getActions(makeMockWallet());
  return new Map(raw.map((a) => [a.name, a as never]));
}

describe("Erc8004ActionProvider — supportsNetwork", () => {
  test("returns true for chainId 84532", () => {
    const provider = new Erc8004ActionProvider();
    expect(provider.supportsNetwork({ chainId: "84532", protocolFamily: "evm" })).toBe(true);
  });

  test("returns false for chainId 1 (mainnet)", () => {
    const provider = new Erc8004ActionProvider();
    expect(provider.supportsNetwork({ chainId: "1", protocolFamily: "evm" })).toBe(false);
  });

  test("returns false when chainId is undefined", () => {
    const provider = new Erc8004ActionProvider();
    expect(provider.supportsNetwork({ protocolFamily: "evm" })).toBe(false);
  });
});

describe("Erc8004ActionProvider — factory", () => {
  test("erc8004ActionProvider() returns an instance", () => {
    expect(erc8004ActionProvider()).toBeInstanceOf(Erc8004ActionProvider);
  });

  test("getActions returns 5 actions", () => {
    const provider = erc8004ActionProvider();
    const actions = provider.getActions(makeMockWallet());
    expect(actions).toHaveLength(5);
  });
});

describe("Erc8004ActionProvider — register_agent schema validation", () => {
  let provider: Erc8004ActionProvider;
  beforeEach(() => { provider = new Erc8004ActionProvider(); });

  test("rejects when agentURI is missing", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("register_agent"))!.schema.safeParse({});
    expect(result.success).toBe(false);
  });

  test("rejects when agentURI is not a URL", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("register_agent"))!.schema.safeParse({ agentURI: "not-a-url" });
    expect(result.success).toBe(false);
  });

  test("accepts a valid HTTPS agentURI", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("register_agent"))!.schema.safeParse({
      agentURI: "https://example.com/agent.json",
    });
    expect(result.success).toBe(true);
  });
});

describe("Erc8004ActionProvider — set_agent_wallet schema validation", () => {
  let provider: Erc8004ActionProvider;
  beforeEach(() => { provider = new Erc8004ActionProvider(); });

  test("rejects when agentId is not a numeric string", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("set_agent_wallet"))!.schema.safeParse({
      agentId: "abc",
      newWallet: "0x0000000000000000000000000000000000000001",
      deadline: 9999999,
    });
    expect(result.success).toBe(false);
  });

  test("rejects when newWallet is not a valid address", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("set_agent_wallet"))!.schema.safeParse({
      agentId: "1",
      newWallet: "not-an-address",
      deadline: 9999999,
    });
    expect(result.success).toBe(false);
  });

  test("rejects when deadline is missing", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("set_agent_wallet"))!.schema.safeParse({
      agentId: "1",
      newWallet: "0x0000000000000000000000000000000000000001",
    });
    expect(result.success).toBe(false);
  });

  test("accepts valid inputs", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("set_agent_wallet"))!.schema.safeParse({
      agentId: "42",
      newWallet: "0x0000000000000000000000000000000000000001",
      deadline: 9999999,
    });
    expect(result.success).toBe(true);
  });
});

describe("Erc8004ActionProvider — get_agent_wallet schema validation", () => {
  let provider: Erc8004ActionProvider;
  beforeEach(() => { provider = new Erc8004ActionProvider(); });

  test("rejects when agentId is non-numeric", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("get_agent_wallet"))!.schema.safeParse({ agentId: "abc" });
    expect(result.success).toBe(false);
  });

  test("accepts a valid numeric agentId", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("get_agent_wallet"))!.schema.safeParse({ agentId: "1" });
    expect(result.success).toBe(true);
  });
});

describe("Erc8004ActionProvider — get_reputation_summary schema validation", () => {
  let provider: Erc8004ActionProvider;
  beforeEach(() => { provider = new Erc8004ActionProvider(); });

  test("rejects empty clientAddresses array", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("get_reputation_summary"))!.schema.safeParse({
      agentId: "1",
      clientAddresses: [],
      tag1: "quality",
    });
    expect(result.success).toBe(false);
  });

  test("rejects invalid address in clientAddresses", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("get_reputation_summary"))!.schema.safeParse({
      agentId: "1",
      clientAddresses: ["not-an-address"],
      tag1: "quality",
    });
    expect(result.success).toBe(false);
  });

  test("rejects when agentId is missing", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("get_reputation_summary"))!.schema.safeParse({
      clientAddresses: ["0x0000000000000000000000000000000000000001"],
      tag1: "quality",
    });
    expect(result.success).toBe(false);
  });

  test("accepts valid inputs with optional tag2 omitted", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("get_reputation_summary"))!.schema.safeParse({
      agentId: "1",
      clientAddresses: ["0x0000000000000000000000000000000000000001"],
      tag1: "quality",
    });
    expect(result.success).toBe(true);
  });

  test("accepts valid inputs with tag2 provided", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("get_reputation_summary"))!.schema.safeParse({
      agentId: "1",
      clientAddresses: [
        "0x0000000000000000000000000000000000000001",
        "0x0000000000000000000000000000000000000002",
      ],
      tag1: "quality",
      tag2: "speed",
    });
    expect(result.success).toBe(true);
  });
});

describe("Erc8004ActionProvider — give_feedback schema validation", () => {
  let provider: Erc8004ActionProvider;
  beforeEach(() => { provider = new Erc8004ActionProvider(); });

  test("rejects when tag1 is empty string", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("give_feedback"))!.schema.safeParse({
      agentId: "1",
      value: 80,
      valueDecimals: 0,
      tag1: "",
    });
    expect(result.success).toBe(false);
  });

  test("rejects when valueDecimals exceeds 255", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("give_feedback"))!.schema.safeParse({
      agentId: "1",
      value: 80,
      valueDecimals: 256,
      tag1: "quality",
    });
    expect(result.success).toBe(false);
  });

  test("accepts valid minimal inputs", () => {
    const actions = getActions(provider);
    const result = actions.get(actionKey("give_feedback"))!.schema.safeParse({
      agentId: "1",
      value: 80,
      valueDecimals: 0,
      tag1: "quality",
    });
    expect(result.success).toBe(true);
  });
});

describe("Erc8004ActionProvider — happy path mocks", () => {
  test("get_agent_wallet returns address string", async () => {
    const wallet = makeMockWallet({
      readContract: vi.fn().mockResolvedValue("0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"),
    });
    const provider = new Erc8004ActionProvider();
    const actions = provider.getActions(wallet);
    const action = actions.find((a) => a.name === actionKey("get_agent_wallet"))!;
    const result = await action.invoke({ agentId: "1" });
    expect(result).toBe("0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
  });

  test("give_feedback returns txHash and null feedbackIndex", async () => {
    const wallet = makeMockWallet();
    const provider = new Erc8004ActionProvider();
    const actions = provider.getActions(wallet);
    const action = actions.find((a) => a.name === actionKey("give_feedback"))!;
    const result = JSON.parse(
      await action.invoke({
        agentId: "1",
        value: 80,
        valueDecimals: 0,
        tag1: "quality",
        tag2: "",
        endpoint: "",
        feedbackURI: "",
        feedbackHash: `0x${"00".repeat(32)}`,
      })
    );
    expect(result).toHaveProperty("txHash");
    expect(result.feedbackIndex).toBeNull();
  });
});
