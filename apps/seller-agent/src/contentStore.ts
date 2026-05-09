import { canonicalHash } from "@repo/shared";
import type { Hex } from "viem";

// In-memory store: sha256 hex (without 0x) → JSON string
const store = new Map<string, string>();

/** Store a JSON-serializable object; return its hex sha256 (with 0x prefix). */
export async function storeContent(obj: unknown): Promise<Hex> {
  const hash = await canonicalHash(obj);
  const key = hash.slice(2); // strip 0x for map key
  store.set(key, JSON.stringify(obj));
  return hash;
}

/** Retrieve stored content by sha256 hex key (with or without 0x). Returns null if missing. */
export function getContent(sha256: string): string | null {
  const key = sha256.startsWith("0x") ? sha256.slice(2) : sha256;
  return store.get(key) ?? null;
}
