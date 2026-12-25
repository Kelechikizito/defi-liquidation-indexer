import { formatUnits } from "viem";
import { parseUnixTimestampSeconds } from "./block-timestamp.ts";

export const EXPLORERS: Record<string, string> = {
  mainnet: "https://etherscan.io/tx",
  arbitrum: "https://arbiscan.io/tx",
  optimism: "https://optimistic.etherscan.io/tx",
  base: "https://basescan.org/tx",
  polygon: "https://polygonscan.com/tx",
  avalanche: "https://snowtrace.io/tx",
  linea: "https://lineascan.build/tx",
  zksync: "https://explorer.zksync.io/tx",
};

export interface LiquidationAlertOptions {
  collateralAddress?: string;
  debtAddress?: string;
  collateralDecimals?: number;
  debtDecimals?: number;
  collateralPriceUsd?: number | null;
  liquidatedValueUsd?: number | null;
  blockTimestamp?: number | bigint | string | null;
}

function escapeTelegramMarkdown(value: string): string {
  return value.replace(/([_*`\[])/g, "\\$1");
}

function formatAssetDisplay(symbol: string, address: string): string {
  const safeSymbol = escapeTelegramMarkdown(symbol || "N/A");
  if (address && address.startsWith("0x") && address.length >= 10) {
    return `${safeSymbol} \`${address.slice(0, 8)}...\``;
  }
  return safeSymbol;
}

function parseBigIntValue(rawValue: unknown): bigint | null {
  if (rawValue === undefined || rawValue === null) return null;
  try {
    return typeof rawValue === "bigint" ? rawValue : BigInt(String(rawValue));
  } catch {
    return null;
  }
}

function formatUsdAmount(usdValue: number): string | null {
  if (!Number.isFinite(usdValue) || usdValue < 0) return null;
  if (usdValue === 0) return "$0.00";
  if (usdValue < 0.000001) return "<$0.000001";
  if (usdValue < 0.01) {
    return `$${usdValue.toLocaleString("en-US", { maximumFractionDigits: 6 })}`;
  }
  return `$${usdValue.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function resolveLiquidatedValueUsd(
  args: Record<string, any>,
  collateralDecimals: number,
  options?: LiquidationAlertOptions,
): number | null {
  if (
    options?.liquidatedValueUsd !== undefined &&
    options.liquidatedValueUsd !== null &&
    Number.isFinite(options.liquidatedValueUsd) &&
    options.liquidatedValueUsd >= 0
  ) {
    return options.liquidatedValueUsd;
  }

  // Compound V3 AbsorbCollateral emits usdValue directly scaled by 1e8
  const rawUsdValue = parseBigIntValue(args.usdValue);
  if (rawUsdValue !== null) {
    const parsedUsd = Number(formatUnits(rawUsdValue, 8));
    if (Number.isFinite(parsedUsd) && parsedUsd >= 0) {
      return parsedUsd;
    }
  }

  const collateralPriceUsd = options?.collateralPriceUsd;
  if (
    collateralPriceUsd !== undefined &&
    collateralPriceUsd !== null &&
    Number.isFinite(collateralPriceUsd) &&
    collateralPriceUsd >= 0
  ) {
    const rawCollateral = parseBigIntValue(
      args.liquidatedCollateralAmount ??
        args.seizedAssets ??
        args.collateralAbsorbed,
    );
    if (rawCollateral !== null) {
      const collateralAmount = Number(
        formatUnits(rawCollateral, collateralDecimals),
      );
      const usd = collateralAmount * collateralPriceUsd;
      if (Number.isFinite(usd) && usd >= 0) {
        return usd;
      }
    }
  }

  return null;
}

export function formatUtcTimestamp(rawTimestamp: unknown): string {
  const seconds = parseUnixTimestampSeconds(rawTimestamp);
  if (seconds === null) return "N/A";

  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return "N/A";

  return date.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC");
}

export function formatLiquidationAlertMessage(
  log: any,
  chain: string,
  protocol: string,
  collateralSymbol: string = "Unknown",
  debtSymbol: string = "Unknown",
  options?: LiquidationAlertOptions,
): string {
  const args = log?.args ?? {};
  const collateralAddress =
    options?.collateralAddress ?? args.collateralAsset ?? args.asset ?? "";
  const debtAddress = options?.debtAddress ?? args.debtAsset ?? "";
  const collateralDecimals = options?.collateralDecimals ?? 18;

  const explorerBase = EXPLORERS[chain] ?? "https://etherscan.io/tx";
  const txUrl = `${explorerBase}/${log.transactionHash}`;

  const borrower = args.user || args.borrower || "N/A";
  const liquidator = args.liquidator || args.caller || args.absorber || "N/A";

  const liquidatedValueUsd = resolveLiquidatedValueUsd(
    args,
    collateralDecimals,
    options,
  );
  const liquidatedValueDisplay =
    liquidatedValueUsd !== null
      ? (formatUsdAmount(liquidatedValueUsd) ?? "N/A")
      : "N/A";

  const timestampDisplay = formatUtcTimestamp(
    options?.blockTimestamp ?? log?.blockTimestamp,
  );

  return `
🚨 *Liquidation Alert*

*Protocol:* ${protocol}
*Chain:* ${chain}
*Collateral:* ${formatAssetDisplay(collateralSymbol, collateralAddress)}
*Debt Asset:* ${formatAssetDisplay(debtSymbol, debtAddress)}
*Borrower:* \`${borrower}\`
*Liquidated Value:* ${liquidatedValueDisplay}
*Liquidator:* \`${liquidator}\`
*Timestamp:* ${timestampDisplay}
*Tx:* [View on Explorer](${txUrl})
  `.trim();
}
