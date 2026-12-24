import test from "node:test";
import assert from "node:assert/strict";
import { stringToHex, type Address, type Hex } from "viem";
import { enrichMorphoLogs } from "../core/morpho/market-params.ts";
import { resolveTokenMetadata } from "../utils/token-lookup/index.ts";
import { formatLiquidationAlertMessage } from "../utils/telegram-format.ts";

const MORPHO_ARB: Address = "0x6c247b1f6182318877311737bac0844baa518f5e";
const WETH_ARB: Address = "0x82af49447d8a07e3bd95bd0d56f35241523fbab1";
const USDC_ARB: Address = "0xaf88d065e77c8cc2239327c5edb3a432268e5831";
const WBTC_ARB: Address = "0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f";
const ZERO_ADDR: Address = "0x0000000000000000000000000000000000000000";

test("formatLiquidationAlertMessage renders Morpho Arbitrum WETH/USDC liquidation with accurate decimals", () => {
  const msg = formatLiquidationAlertMessage(
    {
      transactionHash:
        "0x64dd4ff2dba1f67477901706951c41ac1a2015fea52ac6bdd752cb87f5654ae7",
      blockNumber: 536012326n,
      args: {
        id: "0x1db5c49423a4cd58bac98cecc2e91c510ce00d99d9452042b37d44ee338dfe8f",
        caller: "0x4BCaD9cD8153f25C622f91c73aC6A02f6C2D629c",
        borrower: "0x362c81207AAAD3789C0804A355875b085F4b3675",
        repaidAssets: 5093982n,
        seizedAssets: 3598585669971886n,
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
      debtDecimals: 6,
    },
  );

  assert.match(msg, /\*Collateral:\* WETH `0x82af49\.\.\.`/);
  assert.match(msg, /\*Debt Asset:\* USDC `0xaf88d0\.\.\.`/);
  assert.match(msg, /\*Debt Covered:\* 5\.093982 USDC/);
  assert.match(msg, /\*Collateral Seized:\* 0\.003599 WETH/);
  assert.match(
    msg,
    /\*Borrower:\* `0x362c81207AAAD3789C0804A355875b085F4b3675`/,
  );
  assert.match(
    msg,
    /\*Liquidator:\* `0x4BCaD9cD8153f25C622f91c73aC6A02f6C2D629c`/,
  );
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
        debtToCover: 1250500000n, // 1,250.5 USDC (6 dec)
        liquidatedCollateralAmount: 2000000n, // 0.02 WBTC (8 dec)
      },
    },
    "arbitrum",
    "aave",
    "WBTC",
    "USDC",
    { collateralDecimals: 8, debtDecimals: 6 },
  );

  assert.match(aaveMsg, /\*Debt Covered:\* 1,250\.5 USDC/);
  assert.match(aaveMsg, /\*Collateral Seized:\* 0\.02 WBTC/);

  const compoundMsg = formatLiquidationAlertMessage(
    {
      transactionHash: "0xbbb",
      blockNumber: 200n,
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
    { collateralDecimals: 18, debtDecimals: 18 },
  );

  assert.match(compoundMsg, /\*Collateral:\* WETH `0x82af49\.\.\.`/);
  assert.match(compoundMsg, /\*Debt Asset:\* N\/A/);
  assert.match(compoundMsg, /\*Debt Covered:\* \$1,500\.25/);
  assert.match(compoundMsg, /\*Collateral Seized:\* 0\.5 WETH/);
  assert.match(
    compoundMsg,
    /\*Liquidator:\* `0x4444444444444444444444444444444444444444`/,
  );
  assert.ok(!compoundMsg.includes("undefined"));
  assert.ok(!compoundMsg.includes("NaN"));
});

test("formatLiquidationAlertMessage escapes Telegram Markdown characters in on-chain symbols", () => {
  const msg = formatLiquidationAlertMessage(
    {
      transactionHash: "0xccc",
      blockNumber: 300n,
      args: {
        collateralAsset: WETH_ARB,
        debtAsset: USDC_ARB,
        borrower: "0x1111111111111111111111111111111111111111",
        caller: "0x2222222222222222222222222222222222222222",
        repaidAssets: 1000000n,
        seizedAssets: 100n, // tiny non-zero dust (< 0.000001)
      },
    },
    "arbitrum",
    "morpho",
    "PT_sUSDe*`2026",
    "[Claim](https://evil.com)",
    { collateralDecimals: 18, debtDecimals: 6 },
  );

  assert.ok(msg.includes("*Collateral:* PT\\_sUSDe\\*\\`2026 `0x82af49...`"));
  assert.ok(msg.includes("*Debt Asset:* \\[Claim](https://evil.com) `0xaf88d0...`"));
  assert.ok(msg.includes("*Debt Covered:* 1 \\[Claim](https://evil.com)"));
  assert.ok(
    msg.includes(
      "*Collateral Seized:* 0.0000000000000001 PT\\_sUSDe\\*\\`2026",
    ),
  );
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
