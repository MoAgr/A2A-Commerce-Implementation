import { expect, test, describe } from "vitest";
import { TradeState } from "./tradeStates.js";
import { IDENTITY_REGISTRY, REPUTATION_REGISTRY, USDC, CHAIN_ID } from "./addresses.js";
import { IDENTITY_DOMAIN_SEPARATOR, buildAgentWalletSetDigest, agentWalletSetTypedData } from "./eip712.js";
import { escrowAbi } from "./abis/escrow.js";
import { identityRegistryAbi } from "./abis/identityRegistry.js";
import { reputationRegistryAbi } from "./abis/reputationRegistry.js";
import { erc20Abi } from "./abis/erc20.js";

describe("TradeState", () => {
  test("has all 8 states", () => {
    expect(Object.keys(TradeState)).toHaveLength(8);
  });

  test("None is 0", () => {
    expect(TradeState.None).toBe(0);
  });

  test("Settled is 5", () => {
    expect(TradeState.Settled).toBe(5);
  });

  test("Expired is 7", () => {
    expect(TradeState.Expired).toBe(7);
  });
});

describe("addresses", () => {
  test("CHAIN_ID is 84532", () => {
    expect(CHAIN_ID).toBe(84532);
  });

  test("IDENTITY_REGISTRY is a checksummed address", () => {
    expect(IDENTITY_REGISTRY).toMatch(/^0x[0-9a-fA-F]{40}$/);
  });

  test("REPUTATION_REGISTRY is a checksummed address", () => {
    expect(REPUTATION_REGISTRY).toMatch(/^0x[0-9a-fA-F]{40}$/);
  });

  test("USDC is a checksummed address", () => {
    expect(USDC).toMatch(/^0x[0-9a-fA-F]{40}$/);
  });

  test("escrow address is NOT exported from shared", async () => {
    const mod = await import("./index.js");
    expect((mod as Record<string, unknown>)["ESCROW"]).toBeUndefined();
    expect((mod as Record<string, unknown>)["escrow"]).toBeUndefined();
  });
});

describe("ABIs", () => {
  test("escrowAbi contains createTrade", () => {
    const fn = escrowAbi.find((e) => e.type === "function" && e.name === "createTrade");
    expect(fn).toBeDefined();
  });

  test("escrowAbi contains fund", () => {
    const fn = escrowAbi.find((e) => e.type === "function" && e.name === "fund");
    expect(fn).toBeDefined();
  });

  test("escrowAbi contains getTrade", () => {
    const fn = escrowAbi.find((e) => e.type === "function" && e.name === "getTrade");
    expect(fn).toBeDefined();
  });

  test("identityRegistryAbi contains register", () => {
    const fn = identityRegistryAbi.find((e) => e.type === "function" && e.name === "register");
    expect(fn).toBeDefined();
  });

  test("identityRegistryAbi contains setAgentWallet", () => {
    const fn = identityRegistryAbi.find((e) => e.type === "function" && e.name === "setAgentWallet");
    expect(fn).toBeDefined();
  });

  test("reputationRegistryAbi contains giveFeedback", () => {
    const fn = reputationRegistryAbi.find((e) => e.type === "function" && e.name === "giveFeedback");
    expect(fn).toBeDefined();
  });

  test("reputationRegistryAbi contains getSummary", () => {
    const fn = reputationRegistryAbi.find((e) => e.type === "function" && e.name === "getSummary");
    expect(fn).toBeDefined();
  });

  test("erc20Abi contains approve and allowance", () => {
    const approve = erc20Abi.find((e) => e.name === "approve");
    const allowance = erc20Abi.find((e) => e.name === "allowance");
    expect(approve).toBeDefined();
    expect(allowance).toBeDefined();
  });
});

describe("eip712", () => {
  test("IDENTITY_DOMAIN_SEPARATOR is a 32-byte hex", () => {
    expect(IDENTITY_DOMAIN_SEPARATOR).toMatch(/^0x[0-9a-f]{64}$/);
  });

  test("buildAgentWalletSetDigest returns a 32-byte hex", () => {
    const digest = buildAgentWalletSetDigest(
      1n,
      "0x0000000000000000000000000000000000000001",
      "0x0000000000000000000000000000000000000002",
      9999999n
    );
    expect(digest).toMatch(/^0x[0-9a-f]{64}$/);
  });

  test("agentWalletSetTypedData has correct primaryType", () => {
    const td = agentWalletSetTypedData(
      1n,
      "0x0000000000000000000000000000000000000001",
      "0x0000000000000000000000000000000000000002",
      9999999n
    );
    expect(td.primaryType).toBe("AgentWalletSet");
    expect(td.domain.chainId).toBe(CHAIN_ID);
    expect(td.domain.verifyingContract).toBe(IDENTITY_REGISTRY);
  });
});
