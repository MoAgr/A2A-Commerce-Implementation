import { describe, it, expect } from "vitest";
import request from "supertest";
import { createServer } from "./server.js";
import { USDC } from "@repo/shared";

const SELLER_WALLET = "0xB78C9F2d5Fd5D5243b71E1dEd2053c19B6FAeE5A";
const TEST_PORT = 14001;

const app = createServer({
  port: TEST_PORT,
  agentJsonFile: "sellerA.json",
  sellerWallet: SELLER_WALLET,
});

describe("seller x402 endpoint — SPEC §4.4 schema", () => {
  it("returns HTTP 402 for GET /summarize", async () => {
    const res = await request(app)
      .get("/summarize?url=https://example.com")
      .expect(402);

    expect(res.body).toBeDefined();
  });

  it("x402Version is 1", async () => {
    const res = await request(app).get("/summarize?url=https://example.com");
    expect(res.body.x402Version).toBe(1);
  });

  it("accepts is a non-empty array", async () => {
    const res = await request(app).get("/summarize?url=https://example.com");
    expect(Array.isArray(res.body.accepts)).toBe(true);
    expect((res.body.accepts as unknown[]).length).toBeGreaterThan(0);
  });

  it("accepts[0].scheme is 'exact'", async () => {
    const res = await request(app).get("/summarize?url=https://example.com");
    expect(res.body.accepts[0].scheme).toBe("exact");
  });

  it("accepts[0].network is 'base-sepolia'", async () => {
    const res = await request(app).get("/summarize?url=https://example.com");
    expect(res.body.accepts[0].network).toBe("base-sepolia");
  });

  it("accepts[0].asset is the USDC contract address", async () => {
    const res = await request(app).get("/summarize?url=https://example.com");
    expect(res.body.accepts[0].asset).toBe(USDC);
  });

  it("accepts[0].amount is a decimal integer string", async () => {
    const res = await request(app).get("/summarize?url=https://example.com");
    expect(typeof res.body.accepts[0].amount).toBe("string");
    expect(/^\d+$/.test(String(res.body.accepts[0].amount))).toBe(true);
  });

  it("accepts[0].payTo is an EVM address", async () => {
    const res = await request(app).get("/summarize?url=https://example.com");
    expect(/^0x[0-9a-fA-F]{40}$/.test(String(res.body.accepts[0].payTo))).toBe(true);
    expect(res.body.accepts[0].payTo).toBe(SELLER_WALLET);
  });

  it("accepts[0].resource is a valid URL", async () => {
    const res = await request(app).get("/summarize?url=https://example.com");
    expect(() => new URL(String(res.body.accepts[0].resource))).not.toThrow();
  });

  it("accepts[0].maxTimeoutSeconds is 60", async () => {
    const res = await request(app).get("/summarize?url=https://example.com");
    expect(res.body.accepts[0].maxTimeoutSeconds).toBe(60);
  });

  it("accepts[0].mimeType is 'application/json'", async () => {
    const res = await request(app).get("/summarize?url=https://example.com");
    expect(res.body.accepts[0].mimeType).toBe("application/json");
  });

  it("accepts[0].description is a non-empty string", async () => {
    const res = await request(app).get("/summarize?url=https://example.com");
    expect(typeof res.body.accepts[0].description).toBe("string");
    expect((res.body.accepts[0].description as string).length).toBeGreaterThan(0);
  });

  it("GET /content/:sha256 returns 404 for unknown hash", async () => {
    await request(app)
      .get("/content/aabbccdd")
      .expect(404);
  });
});
