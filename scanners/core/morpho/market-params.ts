import type { Address, Hex, PublicClient } from "viem";
import { morphoIdToMarketParamsAbi } from "../liquidation-event-abi.ts";

export interface MorphoMarketParams {
  loanToken: Address;
  collateralToken: Address;
  oracle: Address;
  irm: Address;
  lltv: bigint;
}

// Morpho Blue markets are immutable once created, so marketId -> params can be cached indefinitely
const marketParamsCache = new Map<string, MorphoMarketParams>();

export async function resolveMorphoMarketParams(
  client: Pick<PublicClient, "readContract">,
  morphoAddress: Address,
  chainId: number,
  marketId: Hex,
): Promise<MorphoMarketParams | null> {
  const cacheKey = `${chainId}:${marketId.toLowerCase()}`;
  const cached = marketParamsCache.get(cacheKey);
  if (cached) return cached;

  try {
    const result = await client.readContract({
      address: morphoAddress,
      abi: morphoIdToMarketParamsAbi,
      functionName: "idToMarketParams",
      args: [marketId],
    });

    const [loanToken, collateralToken, oracle, irm, lltv] = result;
    const params: MorphoMarketParams = {
      loanToken,
      collateralToken,
      oracle,
      irm,
      lltv,
    };

    marketParamsCache.set(cacheKey, params);
    return params;
  } catch (error) {
    console.error(
      `[Morpho] Failed to resolve market params for ${marketId} on chain ${chainId}:`,
      error instanceof Error ? error.message : String(error),
    );
    return null;
  }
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
      resolveMorphoMarketParams(client, morphoAddress, chainId, marketId),
    ),
  );

  return logs.map((log) => {
    const marketId = log.args?.id as Hex | undefined;
    if (!marketId) return log;

    const params = marketParamsCache.get(
      `${chainId}:${marketId.toLowerCase()}`,
    );
    if (!params) return log;

    return {
      ...log,
      args: {
        ...log.args,
        collateralAsset: params.collateralToken,
        debtAsset: params.loanToken,
      },
    };
  });
}
