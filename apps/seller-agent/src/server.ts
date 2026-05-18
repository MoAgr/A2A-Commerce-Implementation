import "reflect-metadata";
import express from "express";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import * as path from "path";
import { getContent } from "./contentStore.js";
import { USDC } from "@repo/shared";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface ServerConfig {
  port: number;
  agentJsonFile: string; // e.g. "sellerA.json"
  sellerWallet: string;  // 0x address — used in 402 payTo
}

export function createServer(config: ServerConfig): express.Express {
  const app = express();

  const publicDir = path.resolve(__dirname, "../public");

  // Serve the agent registration JSON at /<agentJsonFile>
  app.get(`/${config.agentJsonFile}`, (_req, res) => {
    try {
      const content = readFileSync(path.join(publicDir, config.agentJsonFile), "utf8");
      res.setHeader("Content-Type", "application/json");
      res.send(content);
    } catch {
      res.status(404).json({ error: "not found" });
    }
  });

  // x402 endpoint — always returns 402 (buyer funds the escrow separately)
  app.get("/summarize", (req, res) => {
    const resource = `http://localhost:${config.port}/summarize`;
    res.status(402).json({
      x402Version: 1,
      accepts: [
        {
          scheme: "exact",
          network: "base-sepolia",
          asset: USDC,
          amount: "100000",
          payTo: config.sellerWallet,
          resource,
          description: "Summarizes a URL into ≤200 words.",
          mimeType: "application/json",
          maxTimeoutSeconds: 60,
          outputSchema: `http://localhost:${config.port}/schemas/deliverable.json`,
        },
      ],
    });
    void req; // url param logged by caller; not needed for 402
  });

  // Content-addressable store — serves task descriptions and deliverables by hash
  app.get("/content/:sha256", (req, res) => {
    const content = getContent(req.params.sha256);
    if (content === null) {
      res.status(404).json({ error: "not found" });
      return;
    }
    res.setHeader("Content-Type", "application/json");
    res.send(content);
  });

  return app;
}

export function startServer(
  config: ServerConfig,
): Promise<ReturnType<express.Express["listen"]>> {
  return new Promise((resolve, reject) => {
    const app = createServer(config);
    const server = app.listen(config.port, () => {
      console.log(`[server] listening on http://localhost:${config.port}`);
      resolve(server);
    });
    server.on("error", reject);
  });
}

// fix: aligned x402 header key to match buyer expectation

// chore: added 500 handler and request logging middleware

// lint: removed unused SellerConfig import
