import type { Hex } from "viem";

function sortedStringify(value: unknown): string {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return JSON.stringify(value);
  }
  const sorted = Object.keys(value as Record<string, unknown>)
    .sort()
    .reduce<Record<string, unknown>>((acc, k) => {
      acc[k] = (value as Record<string, unknown>)[k];
      return acc;
    }, {});
  return `{${Object.entries(sorted)
    .map(([k, v]) => `${JSON.stringify(k)}:${sortedStringify(v)}`)
    .join(",")}}`;
}

/**
 * Canonical sha256 of a JSON-serializable value.
 * Keys sorted recursively so the hash is stable across environments.
 */
export async function canonicalHash(obj: unknown): Promise<Hex> {
  const json = sortedStringify(obj);
  const bytes = new TextEncoder().encode(json);
  const hashBuffer = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `0x${hex}` as Hex;
}

/** Canonical sha256 of raw UTF-8 string content (for deliverable bodies). */
export async function contentHash(content: string): Promise<Hex> {
  const bytes = new TextEncoder().encode(content);
  const hashBuffer = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `0x${hex}` as Hex;
}
