import { formatUnits } from "viem";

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

function formatTokenAmount(
  rawValue: unknown,
  decimals: number,
): string | null {
  if (rawValue === undefined || rawValue === null) return null;

  let bigintValue: bigint;
  try {
    bigintValue =
      typeof rawValue === "bigint" ? rawValue : BigInt(String(rawValue));
  } catch {
    return null;
  }

  const formatted = formatUnits(bigintValue, decimals);
  const num = Number(formatted);
  if (!Number.isFinite(num)) return formatted;
  if (num > 0 && num < 0.000001) {
    return formatted.replace(/0+$/, "").replace(/\.$/, "");
  }
  return num.toLocaleString("en-US", { maximumFractionDigits: 6 });
}

function hasUsableSymbol(symbol: string): boolean {
  return Boolean(symbol && symbol !== "N/A" && symbol !== "Unknown");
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
  const debtDecimals = options?.debtDecimals ?? 18;

  const explorerBase = EXPLORERS[chain] ?? "https://etherscan.io/tx";
  const txUrl = `${explorerBase}/${log.transactionHash}`;

  const borrower = args.user || args.borrower || "N/A";
  const liquidator = args.liquidator || args.caller || args.absorber || "N/A";

  let debtCoveredDisplay = "N/A";
  if (args.debtToCover !== undefined || args.repaidAssets !== undefined) {
    const rawDebt = args.debtToCover ?? args.repaidAssets;
    const formattedDebt = formatTokenAmount(rawDebt, debtDecimals);
    if (formattedDebt !== null) {
      debtCoveredDisplay = hasUsableSymbol(debtSymbol)
        ? `${formattedDebt} ${escapeTelegramMarkdown(debtSymbol)}`
        : formattedDebt;
    }
  } else if (args.usdValue !== undefined) {
    // Compound V3 AbsorbCollateral emits usdValue with 8 decimals
    const formattedUsd = formatTokenAmount(args.usdValue, 8);
    if (formattedUsd !== null) {
      debtCoveredDisplay = `$${formattedUsd}`;
    }
  }

  const rawCollateral =
    args.liquidatedCollateralAmount ??
    args.seizedAssets ??
    args.collateralAbsorbed;
  const formattedCollateral = formatTokenAmount(
    rawCollateral,
    collateralDecimals,
  );
  const collateralSeizedLine =
    formattedCollateral !== null
      ? `\n*Collateral Seized:* ${formattedCollateral}${hasUsableSymbol(collateralSymbol) ? ` ${escapeTelegramMarkdown(collateralSymbol)}` : ""}`
      : "";

  return `
🚨 *Liquidation Alert*

*Protocol:* ${protocol}
*Chain:* ${chain}
*Collateral:* ${formatAssetDisplay(collateralSymbol, collateralAddress)}
*Debt Asset:* ${formatAssetDisplay(debtSymbol, debtAddress)}
*Borrower:* \`${borrower}\`
*Debt Covered:* ${debtCoveredDisplay}${collateralSeizedLine}
*Liquidator:* \`${liquidator}\`
*Block:* ${log.blockNumber}
*Tx:* [View on Explorer](${txUrl})
  `.trim();
}
