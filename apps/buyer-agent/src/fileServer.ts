import express from "express";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import * as path from "path";
import { getContent } from "./contentStore.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BUYER_PORT = 3001;

export function startFileServer(): Promise<void> {
  return new Promise((resolve, reject) => {
    const app = express();
    const publicDir = path.resolve(__dirname, "../public");

    app.get("/buyer.json", (_req, res) => {
      try {
        const content = readFileSync(path.join(publicDir, "buyer.json"), "utf8");
        res.setHeader("Content-Type", "application/json");
        res.send(content);
      } catch {
        res.status(404).json({ error: "not found" });
      }
    });

    app.get("/content/:sha256", (req, res) => {
      const content = getContent(req.params.sha256);
      if (content === null) {
        res.status(404).json({ error: "not found" });
        return;
      }
      res.setHeader("Content-Type", "application/json");
      res.send(content);
    });

    const server = app.listen(BUYER_PORT, () => {
      console.log(`[buyer] file server listening on http://localhost:${BUYER_PORT}`);
      resolve();
    });
    server.on("error", reject);
  });
}

export { BUYER_PORT };
