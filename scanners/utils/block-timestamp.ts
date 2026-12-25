import type { PublicClient } from "viem";
import { getPublicClient } from "../config/client.js";

const MAX_CACHE_ENTRIES = 500;
const blockTimestampCache = new Map<string, number>();

export function clearBlockTimestampCache(): void {
  blockTimestampCache.clear();
}

export function parseUnixTimestampSeconds(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;

  let parsed: number;
  if (typeof value === "bigint") {
    parsed = Number(value);
  } else if (typeof value === "number") {
    parsed = value;
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    parsed = Number(trimmed);
  } else {
    return null;
  }

  if (!Number.isFinite(parsed) || parsed <= 0) return null;

  // Normalize millisecond timestamps to Unix seconds
  return parsed >= 1e12 ? Math.floor(parsed / 1000) : Math.floor(parsed);
}

export async function resolveBlockTimestamp(
  log: { blockTimestamp?: unknown; blockNumber?: unknown },
  network: string,
  client?: Pick<PublicClient, "getBlock">,
): Promise<number | null> {
  const fromLog = parseUnixTimestampSeconds(log?.blockTimestamp);
  if (fromLog !== null) return fromLog;

  if (log?.blockNumber === undefined || log?.blockNumber === null) {
    return null;
  }

  let blockNumber: bigint;
  try {
    blockNumber =
      typeof log.blockNumber === "bigint"
        ? log.blockNumber
        : BigInt(String(log.blockNumber));
  } catch {
    return null;
  }

  const cacheKey = `${network.toLowerCase()}:${blockNumber.toString()}`;
  const cached = blockTimestampCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const rpcClient = client ?? getPublicClient(network.toLowerCase());
  if (!rpcClient) return null;

  try {
    const block = await rpcClient.getBlock({ blockNumber });
    const ts = parseUnixTimestampSeconds(block?.timestamp);
    if (ts === null) return null;

    if (blockTimestampCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = blockTimestampCache.keys().next().value;
      if (oldestKey !== undefined) {
        blockTimestampCache.delete(oldestKey);
      }
    }
    blockTimestampCache.set(cacheKey, ts);
    return ts;
  } catch (error) {
    console.warn(
      `[Timestamp] Failed to fetch block ${blockNumber} on ${network}:`,
      error instanceof Error ? error.message : String(error),
    );
    return null;
  }
}
