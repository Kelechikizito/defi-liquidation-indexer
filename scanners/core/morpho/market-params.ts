import type { Address, Hex, PublicClient } from "viem";
import { morphoIdToMarketParamsAbi } from "../liquidation-event-abi.ts";

export interface MorphoMarketTokens {
  loanToken: Address;
  collateralToken: Address;
}

// Morpho Blue markets are immutable once created, so marketId -> tokens can be cached indefinitely
const marketTokensCache = new Map<string, MorphoMarketTokens>();

async function resolveMorphoMarketTokens(
  client: Pick<PublicClient, "readContract">,
  morphoAddress: Address,
  chainId: number,
  marketId: Hex,
): Promise<MorphoMarketTokens> {
  const cacheKey = `${chainId}:${marketId.toLowerCase()}`;
  const cached = marketTokensCache.get(cacheKey);
  if (cached) return cached;

  // Let RPC errors propagate so the scanner retries the block range instead of persisting corrupt rows
  const [loanToken, collateralToken] = await client.readContract({
    address: morphoAddress,
    abi: morphoIdToMarketParamsAbi,
    functionName: "idToMarketParams",
    args: [marketId],
  });

  const tokens: MorphoMarketTokens = { loanToken, collateralToken };
  marketTokensCache.set(cacheKey, tokens);
  return tokens;
}

export async function enrichMorphoLogs<
  T extends { args?: Record<string, any> },
>(
  logs: T[],
  client: Pick<PublicClient, "readContract">,
  morphoAddress: Address,
  chainId: number,
): Promise<T[]> {
  if (logs.length === 0) return logs;

  const uniqueMarketIds = new Set<Hex>();
  for (const log of logs) {
    if (log.args?.id) {
      uniqueMarketIds.add(log.args.id as Hex);
    }
  }

  await Promise.all(
    Array.from(uniqueMarketIds).map((marketId) =>
      resolveMorphoMarketTokens(client, morphoAddress, chainId, marketId),
    ),
  );

  return logs.map((log) => {
    const marketId = log.args?.id as Hex | undefined;
    if (!marketId) return log;

    const tokens = marketTokensCache.get(
      `${chainId}:${marketId.toLowerCase()}`,
    );
    if (!tokens) return log;

    return {
      ...log,
      args: {
        ...log.args,
        collateralAsset: tokens.collateralToken,
        debtAsset: tokens.loanToken,
      },
    };
  });
}
