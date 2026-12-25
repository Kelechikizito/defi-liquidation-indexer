import test from "node:test";
import assert from "node:assert/strict";
import { stringToHex, type Address, type Hex } from "viem";
import { enrichMorphoLogs } from "../core/morpho/market-params.ts";
import { resolveTokenMetadata } from "../utils/token-lookup/index.ts";
import {
  formatLiquidationAlertMessage,
  formatUtcTimestamp,
} from "../utils/telegram-format.ts";
import {
  clearTokenPriceCache,
  resolveTokenUsdPrice,
} from "../utils/token-price.ts";
import {
  clearBlockTimestampCache,
  parseUnixTimestampSeconds,
  resolveBlockTimestamp,
} from "../utils/block-timestamp.ts";

const MORPHO_ARB: Address = "0x6c247b1f6182318877311737bac0844baa518f5e";
const WETH_ARB: Address = "0x82af49447d8a07e3bd95bd0d56f35241523fbab1";
const USDC_ARB: Address = "0xaf88d065e77c8cc2239327c5edb3a432268e5831";
const WBTC_ARB: Address = "0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f";
const ZERO_ADDR: Address = "0x0000000000000000000000000000000000000000";

test("formatLiquidationAlertMessage renders Morpho Arbitrum WETH/USDC liquidation with USD value and UTC timestamp", () => {
  const msg = formatLiquidationAlertMessage(
    {
      transactionHash:
        "0x64dd4ff2dba1f67477901706951c41ac1a2015fea52ac6bdd752cb87f5654ae7",
      blockNumber: 536012326n,
      blockTimestamp: 1766644110n, // 2025-12-25 06:28:30 UTC
      args: {
        id: "0x1db5c49423a4cd58bac98cecc2e91c510ce00d99d9452042b37d44ee338dfe8f",
        caller: "0x4BCaD9cD8153f25C622f91c73aC6A02f6C2D629c",
        borrower: "0x362c81207AAAD3789C0804A355875b085F4b3675",
        repaidAssets: 5093982n,
        seizedAssets: 3598585669971886n, // ~0.00359858567 WETH * $2,500 = $9.00
        collateralAsset: WETH_ARB,
        debtAsset: USDC_ARB,
      },
    },
    "arbitrum",
    "morpho",
    "WETH",
    "USDC",
    {
      collateralAddress: WETH_ARB,
      debtAddress: USDC_ARB,
      collateralDecimals: 18,
      collateralPriceUsd: 2500,
    },
  );

  assert.match(msg, /\*Collateral:\* WETH `0x82af49\.\.\.`/);
  assert.match(msg, /\*Debt Asset:\* USDC `0xaf88d0\.\.\.`/);
  assert.match(msg, /\*Liquidated Value:\* \$9\.00/);
  assert.match(msg, /\*Timestamp:\* 2025-12-25 06:28:30 UTC/);
  assert.match(
    msg,
    /\*Borrower:\* `0x362c81207AAAD3789C0804A355875b085F4b3675`/,
  );
  assert.match(
    msg,
    /\*Liquidator:\* `0x4BCaD9cD8153f25C622f91c73aC6A02f6C2D629c`/,
  );
  assert.ok(!msg.includes("*Debt Covered:*"));
  assert.ok(!msg.includes("*Collateral Seized:*"));
  assert.ok(!msg.includes("*Block:*"));
  assert.ok(!msg.includes("undefined"));
  assert.ok(!msg.includes("NaN"));
});

test("formatLiquidationAlertMessage handles Aave V3 and Compound V3 events", () => {
  const aaveMsg = formatLiquidationAlertMessage(
    {
      transactionHash: "0xaaa",
      blockNumber: 100n,
      args: {
        collateralAsset: WBTC_ARB,
        debtAsset: USDC_ARB,
        user: "0x1111111111111111111111111111111111111111",
        liquidator: "0x2222222222222222222222222222222222222222",
        debtToCover: 1250500000n,
        liquidatedCollateralAmount: 2000000n, // 0.02 WBTC (8 dec) * $95,000 = $1,900.00
      },
    },
    "arbitrum",
    "aave",
    "WBTC",
    "USDC",
    {
      collateralDecimals: 8,
      collateralPriceUsd: 95000,
      blockTimestamp: 1700000000, // 2023-11-14 22:13:20 UTC
    },
  );

  assert.match(aaveMsg, /\*Liquidated Value:\* \$1,900\.00/);
  assert.match(aaveMsg, /\*Timestamp:\* 2023-11-14 22:13:20 UTC/);
  assert.ok(!aaveMsg.includes("*Debt Covered:*"));
  assert.ok(!aaveMsg.includes("*Block:*"));

  const compoundMsg = formatLiquidationAlertMessage(
    {
      transactionHash: "0xbbb",
      blockNumber: 200n,
      blockTimestamp: 1700000060n,
      args: {
        asset: WETH_ARB,
        borrower: "0x3333333333333333333333333333333333333333",
        absorber: "0x4444444444444444444444444444444444444444",
        collateralAbsorbed: 500000000000000000n, // 0.5 WETH
        usdValue: 150025000000n, // $1,500.25 (8 dec)
      },
    },
    "arbitrum",
    "compound",
    "WETH",
    "N/A",
    { collateralDecimals: 18 },
  );

  assert.match(compoundMsg, /\*Collateral:\* WETH `0x82af49\.\.\.`/);
  assert.match(compoundMsg, /\*Debt Asset:\* N\/A/);
  assert.match(compoundMsg, /\*Liquidated Value:\* \$1,500\.25/);
  assert.match(compoundMsg, /\*Timestamp:\* 2023-11-14 22:14:20 UTC/);
  assert.match(
    compoundMsg,
    /\*Liquidator:\* `0x4444444444444444444444444444444444444444`/,
  );
  assert.ok(!compoundMsg.includes("*Debt Covered:*"));
  assert.ok(!compoundMsg.includes("*Collateral Seized:*"));
  assert.ok(!compoundMsg.includes("*Block:*"));
  assert.ok(!compoundMsg.includes("undefined"));
  assert.ok(!compoundMsg.includes("NaN"));
});

test("formatLiquidationAlertMessage escapes Markdown and handles zero, sub-cent, blank, and missing values", () => {
  const dustMsg = formatLiquidationAlertMessage(
    {
      transactionHash: "0xccc",
      blockNumber: 300n,
      args: {
        collateralAsset: WETH_ARB,
        debtAsset: USDC_ARB,
        borrower: "0x1111111111111111111111111111111111111111",
        caller: "0x2222222222222222222222222222222222222222",
        repaidAssets: 1000000n,
        seizedAssets: 100n, // tiny non-zero dust
      },
    },
    "arbitrum",
    "morpho",
    "PT_sUSDe*`2026",
    "[Claim](https://evil.com)",
    { collateralDecimals: 18, collateralPriceUsd: 2500 },
  );

  assert.ok(dustMsg.includes("*Collateral:* PT\\_sUSDe\\*\\`2026 `0x82af49...`"));
  assert.ok(
    dustMsg.includes("*Debt Asset:* \\[Claim](https://evil.com) `0xaf88d0...`"),
  );
  assert.ok(dustMsg.includes("*Liquidated Value:* <$0.000001"));
  assert.ok(dustMsg.includes("*Timestamp:* N/A"));

  // Zero USD value ($0.00) and sub-cent USD value ($0.005)
  const zeroMsg = formatLiquidationAlertMessage(
    {
      transactionHash: "0xzero",
      args: { asset: WETH_ARB, usdValue: 0n },
    },
    "arbitrum",
    "compound",
    "WETH",
    "N/A",
  );
  assert.ok(zeroMsg.includes("*Liquidated Value:* $0.00"));

  const subCentMsg = formatLiquidationAlertMessage(
    {
      transactionHash: "0xsubcent",
      args: { asset: WETH_ARB, usdValue: 500000n }, // $0.005 (8 dec)
    },
    "arbitrum",
    "compound",
    "WETH",
    "N/A",
  );
  assert.ok(subCentMsg.includes("*Liquidated Value:* $0.005"));

  // Blank string amounts must not coerce via BigInt("") to $0.00
  const blankAmountMsg = formatLiquidationAlertMessage(
    {
      transactionHash: "0xblank",
      args: { collateralAsset: WETH_ARB, usdValue: "", seizedAssets: "   " },
    },
    "arbitrum",
    "morpho",
    "WETH",
    "USDC",
    { collateralDecimals: 18, collateralPriceUsd: 2500 },
  );
  assert.ok(blankAmountMsg.includes("*Liquidated Value:* N/A"));

  const noPriceMsg = formatLiquidationAlertMessage(
    {
      transactionHash: "0xddd",
      blockNumber: 301n,
      args: {
        collateralAsset: WETH_ARB,
        debtAsset: USDC_ARB,
        borrower: "0x1111111111111111111111111111111111111111",
        caller: "0x2222222222222222222222222222222222222222",
        seizedAssets: 1000000000000000000n,
      },
    },
    "arbitrum",
    "morpho",
    "WETH",
    "USDC",
    { collateralDecimals: 18, collateralPriceUsd: null },
  );

  assert.ok(noPriceMsg.includes("*Liquidated Value:* N/A"));
  assert.equal(formatUtcTimestamp(undefined), "N/A");
  assert.equal(formatUtcTimestamp("0x12xyz"), "N/A");
  assert.equal(formatUtcTimestamp("0x676b9e2e"), "2024-12-25 05:54:54 UTC");
});

test("resolveTokenUsdPrice fetches from DefiLlama, caches with TTL, and retries failures", async () => {
  clearTokenPriceCache();
  let fetchCalls = 0;
  let shouldFail = true;

  const mockFetch = (async (input: string | URL | Request) => {
    fetchCalls++;
    const url = String(input);
    assert.ok(
      url.includes(encodeURIComponent(`arbitrum:${WETH_ARB.toLowerCase()}`)),
    );
    if (shouldFail) {
      return new Response("rate limited", { status: 429 });
    }
    return new Response(
      JSON.stringify({
        coins: {
          [`arbitrum:${WETH_ARB.toLowerCase()}`]: { price: 2450.75 },
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;

  // First call fails -> returns null and must NOT be cached
  const failed = await resolveTokenUsdPrice(WETH_ARB, "arbitrum", {
    fetchFn: mockFetch,
    nowMs: 1_000,
    ttlMs: 60_000,
  });
  assert.equal(failed, null);
  assert.equal(fetchCalls, 1);

  // Second call succeeds -> cached
  shouldFail = false;
  const price1 = await resolveTokenUsdPrice(WETH_ARB, "arbitrum", {
    fetchFn: mockFetch,
    nowMs: 2_000,
    ttlMs: 60_000,
  });
  assert.equal(price1, 2450.75);
  assert.equal(fetchCalls, 2);

  // Third call within TTL hits cache
  const price2 = await resolveTokenUsdPrice(WETH_ARB, "arbitrum", {
    fetchFn: mockFetch,
    nowMs: 30_000,
    ttlMs: 60_000,
  });
  assert.equal(price2, 2450.75);
  assert.equal(fetchCalls, 2);

  // Fourth call after TTL expires re-fetches
  const price3 = await resolveTokenUsdPrice(WETH_ARB, "arbitrum", {
    fetchFn: mockFetch,
    nowMs: 65_000,
    ttlMs: 60_000,
  });
  assert.equal(price3, 2450.75);
  assert.equal(fetchCalls, 3);

  // Zero/empty addresses return null without fetching
  assert.equal(
    await resolveTokenUsdPrice(ZERO_ADDR, "arbitrum", { fetchFn: mockFetch }),
    null,
  );
  assert.equal(fetchCalls, 3);
});

test("resolveBlockTimestamp uses log.blockTimestamp first, caches RPC fallback, and retries RPC errors", async () => {
  clearBlockTimestampCache();
  assert.equal(parseUnixTimestampSeconds(1700000000n), 1700000000);
  assert.equal(parseUnixTimestampSeconds(1700000000000), 1700000000);
  assert.equal(parseUnixTimestampSeconds("0x676b9e2e"), 1735106094);
  assert.equal(parseUnixTimestampSeconds("0x12xyz"), null);
  assert.equal(parseUnixTimestampSeconds(undefined), null);

  let getBlockCalls = 0;
  let shouldFail = false;
  const mockClient = {
    getBlock: async ({ blockNumber }: { blockNumber: bigint }) => {
      getBlockCalls++;
      if (shouldFail) throw new Error("429 Too Many Requests");
      return { timestamp: 1700000000n + blockNumber } as any;
    },
  };

  // Uses log.blockTimestamp directly with zero RPC calls
  const fromLog = await resolveBlockTimestamp(
    { blockTimestamp: 1766644110n, blockNumber: 123n },
    "arbitrum",
    mockClient,
  );
  assert.equal(fromLog, 1766644110);
  assert.equal(getBlockCalls, 0);

  // Missing blockTimestamp falls back to getBlock and caches
  const fromRpc1 = await resolveBlockTimestamp(
    { blockNumber: 500n },
    "arbitrum",
    mockClient,
  );
  assert.equal(fromRpc1, 1700000500);
  assert.equal(getBlockCalls, 1);

  const fromRpc2 = await resolveBlockTimestamp(
    { blockNumber: 500n },
    "arbitrum",
    mockClient,
  );
  assert.equal(fromRpc2, 1700000500);
  assert.equal(getBlockCalls, 1);

  // RPC failure returns null without caching, so subsequent retry succeeds
  shouldFail = true;
  const failedRpc = await resolveBlockTimestamp(
    { blockNumber: 501n },
    "arbitrum",
    mockClient,
  );
  assert.equal(failedRpc, null);
  assert.equal(getBlockCalls, 2);

  shouldFail = false;
  const retriedRpc = await resolveBlockTimestamp(
    { blockNumber: 501n },
    "arbitrum",
    mockClient,
  );
  assert.equal(retriedRpc, 1700000501);
  assert.equal(getBlockCalls, 3);
});

test("enrichMorphoLogs caches market tokens and propagates RPC failures", async () => {
  const marketId: Hex =
    "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  let rpcCalls = 0;

  const mockClient = {
    readContract: async () => {
      rpcCalls++;
      return [USDC_ARB, WETH_ARB, ZERO_ADDR, ZERO_ADDR, 860000000000000000n] as const;
    },
  };

  const logs = [
    { args: { id: marketId, repaidAssets: 100n } },
    { args: { id: marketId, repaidAssets: 200n } },
  ];

  const enriched = await enrichMorphoLogs(logs, mockClient as any, MORPHO_ARB, 42161);
  assert.equal(rpcCalls, 1);
  assert.equal((enriched[0].args as any).collateralAsset, WETH_ARB);
  assert.equal((enriched[0].args as any).debtAsset, USDC_ARB);
  assert.equal((enriched[1].args as any).collateralAsset, WETH_ARB);

  // Calling again hits the cache
  await enrichMorphoLogs([logs[0]], mockClient as any, MORPHO_ARB, 42161);
  assert.equal(rpcCalls, 1);

  // Uncached market whose RPC call fails must throw instead of silently returning corrupt logs
  const failingMarketId: Hex =
    "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
  const failingClient = {
    readContract: async () => {
      throw new Error("RPC timeout");
    },
  };

  await assert.rejects(
    () =>
      enrichMorphoLogs(
        [{ args: { id: failingMarketId } }],
        failingClient as any,
        MORPHO_ARB,
        42161,
      ),
    /RPC timeout/,
  );
});

test("resolveTokenMetadata uses zero-RPC fast path for static tokens and does not cache partial RPC failures", async () => {
  const neverCalledClient = {
    readContract: async () => {
      throw new Error("should not call RPC for static tokens");
    },
  };

  assert.deepEqual(
    await resolveTokenMetadata(USDC_ARB, "arbitrum", neverCalledClient as any),
    { symbol: "USDC", decimals: 6 },
  );
  assert.deepEqual(
    await resolveTokenMetadata(WBTC_ARB, "arbitrum", neverCalledClient as any),
    { symbol: "WBTC", decimals: 8 },
  );

  // Unlisted token: first call fails decimals(), second call succeeds and must not be stuck at 18
  const unlistedToken: Address = "0x0000000000000000000000000000000000001234";
  let decimalsAttempt = 0;
  let totalCalls = 0;

  const flakyClient = {
    readContract: async ({ functionName }: { functionName: string }) => {
      totalCalls++;
      if (functionName === "symbol") return "EURC";
      if (functionName === "decimals") {
        decimalsAttempt++;
        if (decimalsAttempt === 1) throw new Error("429 Too Many Requests");
        return 6;
      }
      throw new Error("unexpected");
    },
  };

  const first = await resolveTokenMetadata(
    unlistedToken,
    "arbitrum",
    flakyClient as any,
  );
  assert.deepEqual(first, { symbol: "EURC", decimals: 18 });

  // Retry succeeds with real 6 decimals and caches
  const second = await resolveTokenMetadata(
    unlistedToken,
    "arbitrum",
    flakyClient as any,
  );
  assert.deepEqual(second, { symbol: "EURC", decimals: 6 });

  const callsAfterSecond = totalCalls;
  const third = await resolveTokenMetadata(
    unlistedToken,
    "arbitrum",
    flakyClient as any,
  );
  assert.deepEqual(third, { symbol: "EURC", decimals: 6 });
  assert.equal(totalCalls, callsAfterSecond);

  // bytes32 symbol fallback
  const bytes32Token: Address = "0x0000000000000000000000000000000000005678";
  const bytes32Client = {
    readContract: async ({
      functionName,
      abi,
    }: {
      functionName: string;
      abi: any;
    }) => {
      if (functionName === "symbol") {
        if (abi[0]?.outputs?.[0]?.type === "string") {
          throw new Error("cannot decode bytes32 as string");
        }
        return stringToHex("MKR", { size: 32 });
      }
      return 18;
    },
  };

  const bytes32Meta = await resolveTokenMetadata(
    bytes32Token,
    "mainnet",
    bytes32Client as any,
  );
  assert.deepEqual(bytes32Meta, { symbol: "MKR", decimals: 18 });
});
