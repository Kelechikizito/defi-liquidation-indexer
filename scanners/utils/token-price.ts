import { zeroAddress } from "viem";

const DEFILLAMA_CHAIN_MAP: Record<string, string> = {
  mainnet: "ethereum",
  arbitrum: "arbitrum",
  optimism: "optimism",
  avalanche: "avax",
  base: "base",
  linea: "linea",
  polygon: "polygon",
  zksync: "era",
};

const DEFAULT_PRICE_CACHE_TTL_MS = 60_000;
const DEFAULT_TIMEOUT_MS = 5_000;

interface CachedPrice {
  price: number;
  expiresAt: number;
}

const tokenPriceCache = new Map<string, CachedPrice>();

export interface ResolveTokenPriceOptions {
  fetchFn?: typeof fetch;
  ttlMs?: number;
  nowMs?: number;
}

export function clearTokenPriceCache(): void {
  tokenPriceCache.clear();
}

export async function resolveTokenUsdPrice(
  address: string,
  network: string,
  options?: ResolveTokenPriceOptions,
): Promise<number | null> {
  if (!address || address === "N/A" || address.toLowerCase() === zeroAddress) {
    return null;
  }

  const llamaChain = DEFILLAMA_CHAIN_MAP[network.toLowerCase()];
  if (!llamaChain) return null;

  const coinKey = `${llamaChain}:${address.toLowerCase()}`;
  const now = options?.nowMs ?? Date.now();
  const ttlMs = options?.ttlMs ?? DEFAULT_PRICE_CACHE_TTL_MS;

  const cached = tokenPriceCache.get(coinKey);
  if (cached && cached.expiresAt > now) {
    return cached.price;
  }

  const fetchImpl = options?.fetchFn ?? fetch;

  try {
    const url = `https://coins.llama.fi/prices/current/${encodeURIComponent(coinKey)}`;
    const response = await fetchImpl(url, {
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });

    if (!response.ok) {
      console.warn(
        `[Price] DefiLlama returned HTTP ${response.status} for ${coinKey}`,
      );
      return null;
    }

    const data = (await response.json()) as {
      coins?: Record<string, { price?: unknown }>;
    };
    const rawPrice = data?.coins?.[coinKey]?.price;

    if (typeof rawPrice !== "number" || !Number.isFinite(rawPrice) || rawPrice <= 0) {
      return null;
    }

    tokenPriceCache.set(coinKey, {
      price: rawPrice,
      expiresAt: now + ttlMs,
    });
    return rawPrice;
  } catch (error) {
    console.warn(
      `[Price] Failed to fetch USD price for ${coinKey}:`,
      error instanceof Error ? error.message : String(error),
    );
    return null;
  }
}
