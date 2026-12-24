import { hexToString, zeroAddress, type Address, type PublicClient } from "viem";
import { mainnetTokens } from "./mainnet-tokens.ts";
import { arbitrumTokens } from "./arbitrum-tokens.ts";
import { baseTokens } from "./base-tokens.ts";
import { optimismTokens } from "./optimism-tokens.ts";
import { polygonTokens } from "./polygon-tokens.ts";
import { avalancheTokens } from "./avalanche-tokens.ts";
import { lineaTokens } from "./linea-tokens.ts";
import { zksyncTokens } from "./zksync-tokens.ts";
import { getPublicClient } from "../../config/client.js";

export interface TokenMetadata {
  symbol: string;
  decimals: number;
}

const TOKEN_LOOKUP: Record<string, Record<string, string>> = {
  mainnet: mainnetTokens,
  arbitrum: arbitrumTokens,
  base: baseTokens,
  optimism: optimismTokens,
  polygon: polygonTokens,
  avalanche: avalancheTokens,
  linea: lineaTokens,
  zksync: zksyncTokens,
};

// Known decimals for tokens in the static lookup tables so common tokens require zero RPC calls
const KNOWN_SYMBOL_DECIMALS: Record<string, number> = {
  USDC: 6,
  "USDC.e": 6,
  USDbC: 6,
  USDT: 6,
  WBTC: 8,
  "WBTC.e": 8,
  cbBTC: 8,
  WETH: 18,
  "WETH.e": 18,
  DAI: 18,
  "DAI.e": 18,
  wstETH: 18,
  rETH: 18,
  weETH: 18,
  LINK: 18,
  AAVE: 18,
  GHO: 18,
  sDAI: 18,
  MKR: 18,
  COMP: 18,
  UNI: 18,
  BAL: 18,
  CRV: 18,
  MORPHO: 18,
  ezETH: 18,
  ETHx: 18,
  USDS: 18,
  cbETH: 18,
  sAVAX: 18,
  WAVAX: 18,
  WMATIC: 18,
  MaticX: 18,
};

const erc20MetadataAbi = [
  {
    type: "function",
    name: "symbol",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "string" }],
  },
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint8" }],
  },
] as const;

const erc20Bytes32SymbolAbi = [
  {
    type: "function",
    name: "symbol",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "bytes32" }],
  },
] as const;

const tokenMetadataCache = new Map<string, TokenMetadata>();

export function resolveTokenSymbol(address: string, network: string): string {
  if (!address || address === "N/A") return "N/A";
  const networkMap = TOKEN_LOOKUP[network.toLowerCase()] ?? {};
  return networkMap[address.toLowerCase()] ?? shortenAddress(address);
}

export async function resolveTokenMetadata(
  address: string,
  network: string,
  client?: Pick<PublicClient, "readContract">,
): Promise<TokenMetadata> {
  if (!address || address === "N/A" || address.toLowerCase() === zeroAddress) {
    return { symbol: "N/A", decimals: 18 };
  }

  const networkKey = network.toLowerCase();
  const addressKey = address.toLowerCase();
  const cacheKey = `${networkKey}:${addressKey}`;

  const cached = tokenMetadataCache.get(cacheKey);
  if (cached) return cached;

  const staticSymbol = TOKEN_LOOKUP[networkKey]?.[addressKey];
  const staticDecimals =
    staticSymbol !== undefined ? KNOWN_SYMBOL_DECIMALS[staticSymbol] : undefined;

  if (staticSymbol !== undefined && staticDecimals !== undefined) {
    const metadata = { symbol: staticSymbol, decimals: staticDecimals };
    tokenMetadataCache.set(cacheKey, metadata);
    return metadata;
  }

  const rpcClient = client ?? getPublicClient(networkKey);
  let symbol = staticSymbol;
  let decimals = staticDecimals;
  let resolvedOnChain = false;

  if (rpcClient) {
    const tokenAddress = address as Address;

    if (symbol === undefined) {
      try {
        symbol = await rpcClient.readContract({
          address: tokenAddress,
          abi: erc20MetadataAbi,
          functionName: "symbol",
        });
        resolvedOnChain = true;
      } catch {
        try {
          const bytes32Symbol = await rpcClient.readContract({
            address: tokenAddress,
            abi: erc20Bytes32SymbolAbi,
            functionName: "symbol",
          });
          symbol = hexToString(bytes32Symbol, { size: 32 }).replace(/\0+$/, "");
          resolvedOnChain = true;
        } catch {
          // Fall back to shortened address below
        }
      }
    }

    if (decimals === undefined) {
      try {
        decimals = Number(
          await rpcClient.readContract({
            address: tokenAddress,
            abi: erc20MetadataAbi,
            functionName: "decimals",
          }),
        );
        resolvedOnChain = true;
      } catch {
        // Fall back to 18 decimals below
      }
    }
  }

  const metadata: TokenMetadata = {
    symbol: symbol || shortenAddress(address),
    decimals: decimals ?? 18,
  };

  // Only cache when we resolved real metadata (avoid caching transient RPC failures)
  if (resolvedOnChain || staticSymbol !== undefined) {
    tokenMetadataCache.set(cacheKey, metadata);
  }

  return metadata;
}

function shortenAddress(address: string): string {
  if (address.length < 10) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}
