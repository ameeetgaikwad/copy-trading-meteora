/**
 * Formats a SOL amount from lamports to human-readable format
 * @param {number|string} lamports - Amount in lamports
 * @returns {string} Formatted SOL amount
 */
export function formatSolAmount(lamports: number | string): string {
  const sol = parseFloat(lamports.toString()) / 1000000000; // 1 SOL = 10^9 lamports
  return sol.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
}

/**
 * Shortens an address for display
 * @param {string} address - Solana address
 * @returns {string} Shortened address
 */
export function shortenAddress(address: string): string {
  if (!address) return '';
  return `${address.slice(0, 4)}...${address.slice(-4)}`;
}

export function shortenAddressWithLink(address: string): string {
  if (!address || address.length < 8) return address;
  const short = `${address.slice(0, 4)}...${address.slice(-4)}`;
  return `[${short}](https://solscan.io/account/${address})`;
}

export function shortenTxHashWithLink(txHash: string): string {
  const short = `${txHash.slice(0, 4)}...${txHash.slice(-4)}`;
  return `[${short}](https://solscan.io/tx/${txHash})`;
}
/**
 * Formats a timestamp to readable date/time
 * @param {number} timestamp - Unix timestamp
 * @returns {string} Formatted date string
 */
export function formatTimestamp(timestamp: number): string {
  return new Date(timestamp * 1000).toLocaleString();
}

/**
 * Formats a token amount based on its decimals
 * @param {string|number} amount - Raw token amount
 * @param {number} decimals - Token decimals
 * @returns {string} Formatted token amount
 */
export function formatTokenAmount(amount: string | number, decimals: number = 9): string {
  const amountNum = typeof amount === 'string' ? parseFloat(amount) : amount;
  const factor = Math.pow(10, decimals);
  const formatted = (amountNum / factor).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
  return formatted;
}

/**
 * Creates a visual representation of Meteora LP position bins
 * @param {number} lowerBinId - Lower bin ID of the position
 * @param {number} upperBinId - Upper bin ID of the position
 * @param {number} activeId - Current active bin ID
 * @param {string} token0Symbol - Symbol of token X
 * @param {string} token1Symbol - Symbol of token Y
 * @param {object} options - Additional display options
 * @returns {string} Text-based graph representation for Telegram
 */
export function formatBinGraph(
  lowerBinId: number,
  upperBinId: number,
  activeId: number,
  token0Symbol: string,
  token1Symbol: string,
  options?: {
    token0Color?: string;
    token1Color?: string;
    lowerPrice?: string;
    upperPrice?: string;
    inRange?: boolean;
    includeRangeStatus?: boolean;
  }
): string {
  // For bin IDs that might be invalid
  if (!lowerBinId && !upperBinId) {
    return `No bin data available for this position.`;
  }

  // Ensure we have valid bin IDs (non-zero, properly ordered)
  const validLowerBinId = lowerBinId || 0;
  const validUpperBinId = upperBinId || 0;
  const validActiveId = activeId || Math.floor((validLowerBinId + validUpperBinId) / 2);

  // Make sure lower is always less than upper
  const actualLowerBinId = Math.min(validLowerBinId, validUpperBinId);
  const actualUpperBinId = Math.max(validLowerBinId, validUpperBinId);

  // Colors for the tokens - use emoji for Telegram
  const token0Color = options?.token0Color || '🟪'; // Purple for token0 by default
  const token1Color = options?.token1Color || '🟦'; // Blue for token1 by default

  // Size of the graph
  const graphWidth = 10; // Number of emojis in a row
  const graphHeight = 1; // Number of rows

  // Determine if active bin is in range
  // Use provided value if available, otherwise calculate
  const inRange =
    options?.inRange !== undefined
      ? options.inRange
      : validActiveId >= actualLowerBinId && validActiveId <= actualUpperBinId;

  // Initialize arrays for token columns
  let token0Columns = 0;
  let token1Columns = 0;

  if (!inRange) {
    // When outside the range, all one color
    if (validActiveId < actualLowerBinId) {
      // All token1 if active bin is below range
      token0Columns = graphWidth;
      token1Columns = 0;
    } else {
      // All token0 if active bin is above range
      token0Columns = 0;
      token1Columns = graphWidth;
    }
  } else {
    // When in range, calculate proportional distribution
    const totalBins = actualUpperBinId - actualLowerBinId;
    if (totalBins <= 0) {
      // If bins are equal or invalid, show equal distribution
      token0Columns = Math.floor(graphWidth / 2);
      token1Columns = graphWidth - token0Columns;
    } else {
      // Calculate relative position of active bin in the range
      const relativePosition = validActiveId - actualLowerBinId;
      const relativeRatio = relativePosition / totalBins;

      // Calculate columns based on position ratio
      token0Columns = Math.floor(relativeRatio * graphWidth);
      token1Columns = graphWidth - token0Columns;

      // Ensure at least one column of each color when in range
      if (token0Columns === 0) {
        token0Columns = 1;
        token1Columns = graphWidth - 1;
      } else if (token1Columns === 0) {
        token1Columns = 1;
        token0Columns = graphWidth - 1;
      }
    }
  }

  // Generate the graph rows
  const graphRows: string[] = [];

  for (let i = 0; i < graphHeight; i++) {
    // For Telegram, the first token (token1) is on the left
    const row =
      Array(token1Columns).fill(token1Color).join('') +
      Array(token0Columns).fill(token0Color).join('');
    graphRows.push(row);
  }

  // Build the complete output
  const rangeStatus = inRange ? '🟢 In Range' : '🔴 Out of Range';

  // Token legend
  let output = `${token1Color} ${token1Symbol} | ${token0Color} ${token0Symbol}\n\n`;

  // Range status
  if (options?.includeRangeStatus !== false) {
    output += `${rangeStatus}\n\n`;
  }

  // Add the graph
  output += `${graphRows.join('\n')}\n`;

  if (options?.lowerPrice || options?.upperPrice) {
    output += `Range: ${options?.lowerPrice || '?'} - ${options?.upperPrice || '?'}`;
  }

  return output;
}

/**
 * Format position details to be displayed in the bot
 * @param position The position to format
 * @param extraData Additional data to include in the details
 * @returns Object containing formatted message text and inline keyboard markup
 */
export function formatPositionDetails(
  position: any,
  extraData: any = {}
): { text: string; buttons: any[] } {
  // Make sure we have consistent naming convention for values
  // Convert token0/token1 to lowercase for case-insensitivity when checking properties
  const positionLower = Object.entries(position).reduce(
    (acc, [key, value]) => {
      acc[key.toLowerCase()] = value;
      return acc;
    },
    {} as Record<string, any>
  );

  // Get token data with fallbacks for different property names
  const token0Symbol = position.token0Symbol || position.token0symbol || 'Token0';
  const token1Symbol = position.token1Symbol || position.token1symbol || 'Token1';

  // Get token decimals with fallbacks
  const token0Decimals = position.token0Decimals || extraData?.token0Decimals || 9;
  const token1Decimals = position.token1Decimals || extraData?.token1Decimals || 9;

  // Get token amounts with fallbacks for different property names
  const token0Amount =
    position.token0Amount || positionLower.tokenxamount || positionLower.totalxamount || '0';

  const token1Amount =
    position.token1Amount || positionLower.tokenyamount || positionLower.totalyamount || '0';

  // Get token mints with fallbacks
  const token0Mint = position.token0Mint || position.token0mint || position.tokenxmint || '';

  // Get fee amounts with fallbacks
  const token0FeeAmount = position.totalClaimableFeeX || '0';

  const token1FeeAmount = position.totalClaimableFeeY || '0';

  // Get pool data with fallbacks
  const poolName = `${token0Symbol}-${token1Symbol}`;

  const poolAddress = position.poolAddress || position.pairAddress || '';

  const token0Price = Number(extraData?.token0Price) || 0;
  const token1Price = Number(extraData?.token1Price) || 0;

  // Calculate position value with fallbacks
  const initialTotalvalue = position.totalValueUsd;
  const currentTotalValue =
    (parseFloat(token0Amount.toString()) / 10 ** token0Decimals) * token0Price +
    (parseFloat(token1Amount.toString()) / 10 ** token1Decimals) * token1Price;
  let il = 0;
  if (initialTotalvalue && currentTotalValue) {
    il = currentTotalValue - initialTotalvalue;
  }
  const totalValue =
    position.totalValueUsd ||
    extraData?.totalValueUSD ||
    (parseFloat(token0Amount.toString()) / 10 ** token0Decimals) * token0Price +
      (parseFloat(token1Amount.toString()) / 10 ** token1Decimals) * token1Price;

  // Determine if position is in range
  const lowerBinId = position.lowerBinId || 0;
  const upperBinId = position.upperBinId || 0;
  const activeId = position.activeId || 0;

  const isInRange =
    position.isInRange !== undefined
      ? position.isInRange
      : activeId && lowerBinId && upperBinId
        ? activeId >= lowerBinId && activeId <= upperBinId
        : false;

  // Destructure additional data
  const { lowerPrice, upperPrice } = extraData;

  // Format bin graph if available
  let binGraphDisplay = '';
  if (position.binGraph) {
    // If binGraph is already formatted, use it directly
    binGraphDisplay = position.binGraph;
  } else if (lowerBinId && upperBinId) {
    // If we have bin IDs, format them into a graph - don't include range status in graph
    const currentActiveId = activeId || Math.floor((lowerBinId + upperBinId) / 2);
    binGraphDisplay = formatBinGraph(
      lowerBinId,
      upperBinId,
      currentActiveId,
      token0Symbol,
      token1Symbol,
      {
        includeRangeStatus: false, // We'll add this manually later
        inRange: isInRange,
      }
    );
  }

  // Format links for Telegram - disable link previews is handled at the message level
  const meteoraLink = `https://app.meteora.ag/pool/${poolAddress}`;
  const dexScreenerLink = `https://dexscreener.com/solana/${poolAddress}`;
  const gmgnLink = `https://gmgn.ai/token/${token0Mint || poolAddress}`;

  // Format token prices for display
  const token0PriceDisplay = token0Price
    ? `$${token0Price < 0.01 ? token0Price.toExponential(2) : token0Price.toFixed(4)}`
    : 'N/A';

  const token1PriceDisplay = token1Price
    ? `$${token1Price < 0.01 ? token1Price.toExponential(2) : token1Price.toFixed(4)}`
    : 'N/A';

  // Calculate token values
  const token0Value = (token0Amount / 10 ** token0Decimals) * token0Price;
  const token1Value = (token1Amount / 10 ** token1Decimals) * token1Price;

  // Calculate fee values
  const token0FeeValue = (token0FeeAmount / 10 ** token0Decimals) * token0Price;
  const token1FeeValue = (token1FeeAmount / 10 ** token1Decimals) * token1Price;

  // Create the formatted message text
  const messageText =
    `🔷 *${poolName}* 🔷\n` +
    (poolAddress ? `\`${poolAddress}\`\n` : '') +
    `\n💰 *Position Value:* $${totalValue > 0 ? totalValue.toFixed(2) : '0.00'}\n` +
    `📉 *Impermanent Loss:* $${il > 0 ? il.toFixed(2) : '0.00'}\n\n` +
    `📊 *Token Info:*\n` +
    `• *${token0Symbol}:* ${formatTokenAmount(token0Amount, token0Decimals)} @ ${token0PriceDisplay}\n` +
    `  _Value:_ $${formatUsdValue(token0Value)}\n` +
    `• *${token1Symbol}:* ${formatTokenAmount(token1Amount, token1Decimals)} @ ${token1PriceDisplay}\n` +
    `  _Value:_ $${formatUsdValue(token1Value)}\n\n` +
    `💸 *Unclaimed Fees:*\n` +
    `• *${token0Symbol}:* ${formatTokenAmount(token0FeeAmount, token0Decimals)}\n` +
    `  _Value:_ $${formatUsdValue(token0FeeValue)}\n` +
    `• *${token1Symbol}:* ${formatTokenAmount(token1FeeAmount, token1Decimals)}\n` +
    `  _Value:_ $${formatUsdValue(token1FeeValue)}\n\n` +
    (lowerPrice && upperPrice
      ? `🔍 *Price Range:*\n` +
        `• *Min:* ${lowerPrice} ${token1Symbol}/${token0Symbol}\n` +
        `• *Max:* ${upperPrice} ${token1Symbol}/${token0Symbol}\n\n`
      : '') +
    `🎯 *Liquidity Distribution* ${isInRange ? '🟢 In Range' : '🔴 Out of Range'}\n\n` +
    binGraphDisplay;

  // Create inline keyboard buttons for the links
  const buttons = [
    [
      { text: '🔮 Meteora', url: meteoraLink },
      { text: '📊 DexScreener', url: dexScreenerLink },
      { text: '📈 GmGn', url: gmgnLink },
    ],
  ];

  return { text: messageText, buttons };
}

// Helper function to format USD values in a nice way - used internally by formatPositionDetails
function formatUsdValue(value: number): string {
  if (value === 0) return '0.00';

  if (value < 0.01) return '<0.01';
  if (value < 1) return value.toFixed(2);
  if (value < 1000) return value.toFixed(2);
  if (value < 10000) return value.toFixed(1);

  return value.toLocaleString('en-US', { maximumFractionDigits: 0 });
}
