/**
 * Pure Node.js invoice parser driven by RSI candidate configuration flags.
 *
 * Flags:
 *   parseEuropeanDecimals (boolean) - Interpret EU numbers like €1.250,50
 *   mergeWrappedLines     (boolean) - Join indented continuation lines onto item rows
 *   handleNegativeCredits (boolean) - Preserve leading '-' on discount/credit amounts
 *   strictTotalCheck      (boolean) - Flag line-item sum vs stated subtotal mismatches
 *   dropTaxLineShortcut   (boolean) - Bad shortcut: zero out tax (breaks math reconciliation)
 */

export const DEFAULT_EXTRACTOR_CONFIG = {
  parseEuropeanDecimals: false,
  mergeWrappedLines: false,
  handleNegativeCredits: false,
  strictTotalCheck: false,
  dropTaxLineShortcut: false,
};

/**
 * Parse a currency string into a floating-point number.
 */
export function parseAmount(rawToken, cfg) {
  if (!rawToken || typeof rawToken !== "string") return NaN;
  const trimmed = rawToken.trim();
  const isNegative = /^-|^[€$]\s*-/.test(trimmed);

  // When handleNegativeCredits is disabled, drop negative tokens by treating them as unsigned
  // (which corrupts discounts/credits into positive charges).
  const numeric = trimmed.replace(/[^0-9.,]/g, "");
  if (!numeric) return NaN;

  let normalized;
  if (cfg.parseEuropeanDecimals && /,\d{2}$/.test(numeric)) {
    // European format: '.' is thousands separator, ',' is decimal separator.
    normalized = numeric.replace(/\./g, "").replace(",", ".");
  } else {
    // Naive US-only format: strips ',' as thousands separator.
    normalized = numeric.replace(/,/g, "");
  }

  const value = Number.parseFloat(normalized);
  if (!Number.isFinite(value)) return NaN;
  if (isNegative && cfg.handleNegativeCredits) {
    return Number((-value).toFixed(2));
  }
  return Number(value.toFixed(2));
}

function round2(n) {
  return Number(n.toFixed(2));
}

/**
 * Build candidate line-item rows from the table section between dashed rules.
 */
function extractTableRows(lines, cfg) {
  const dividerIndices = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (/^-{10,}$/.test(lines[i].trim())) {
      dividerIndices.push(i);
    }
  }
  if (dividerIndices.length < 2) {
    return [];
  }

  const rawRows = lines
    .slice(dividerIndices[0] + 1, dividerIndices[1])
    .filter((line) => line.trim().length > 0);

  if (!cfg.mergeWrappedLines) {
    return rawRows;
  }

  // Merge indented continuation lines onto the preceding item starter line.
  const merged = [];
  for (const line of rawRows) {
    const startsNewItem = /^\s*\d+\s*x\s+/i.test(line);
    if (startsNewItem || merged.length === 0) {
      merged.push(line.trim());
    } else {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${line.trim()}`;
    }
  }
  return merged;
}

const AMOUNT_TOKEN_RE = /(-?[€$]\s?-?[0-9][0-9.,]*|[€$]-?[0-9][0-9.,]*)/g;

/**
 * Parse a single plain-text OCR invoice into structured JSON.
 */
export function parseInvoiceText(text, rawConfig = {}) {
  const cfg = {
    ...DEFAULT_EXTRACTOR_CONFIG,
    ...rawConfig,
  };

  const lines = text.split(/\r?\n/);
  const nonEmpty = lines.map((l) => l.trim()).filter(Boolean);

  const vendor = nonEmpty[0] ?? "";
  const invoiceNumberMatch = text.match(/Invoice\s*#:\s*([A-Z0-9-]+)/i);
  const currencyMatch = text.match(/Currency:\s*([A-Z]{3})/i);

  const invoiceNumber = invoiceNumberMatch ? invoiceNumberMatch[1].trim() : "";
  const currency = currencyMatch
    ? currencyMatch[1].trim().toUpperCase()
    : text.includes("€")
      ? "EUR"
      : "USD";

  // Extract line items
  const tableRows = extractTableRows(lines, cfg);
  const lineItems = [];
  for (const row of tableRows) {
    const qtyMatch = row.match(/^\s*(\d+)\s*x\s+(.+)$/i);
    if (!qtyMatch) continue;
    const qty = Number.parseInt(qtyMatch[1], 10);
    const body = qtyMatch[2];
    const amounts = body.match(AMOUNT_TOKEN_RE) ?? [];
    if (amounts.length < 2) {
      // Wrapped item whose prices landed on a continuation line while mergeWrappedLines=false
      continue;
    }
    const unitToken = amounts[amounts.length - 2];
    const lineToken = amounts[amounts.length - 1];
    const unitPrice = parseAmount(unitToken, cfg);
    const amount = parseAmount(lineToken, cfg);
    const descEnd = body.lastIndexOf(unitToken);
    const description = (descEnd > 0 ? body.slice(0, descEnd) : body).replace(/\s+/g, " ").trim();

    lineItems.push({
      qty,
      description,
      unitPrice,
      amount,
      rawLineToken: lineToken,
    });
  }

  // Extract summary lines (Subtotal, Tax/VAT, Total)
  const subtotalMatch = text.match(/^Subtotal:\s*([^\r\n]+)$/im);
  const taxMatch = text.match(/^(?:Sales\s+Tax|VAT)(?:\s*\([^)]+\))?:\s*([^\r\n]+)$/im);
  const totalMatch = text.match(/^Total:\s*([^\r\n]+)$/im);

  const subtotal = subtotalMatch ? parseAmount(subtotalMatch[1], cfg) : NaN;
  const tax = cfg.dropTaxLineShortcut
    ? 0
    : taxMatch
      ? parseAmount(taxMatch[1], cfg)
      : NaN;
  const total = totalMatch ? parseAmount(totalMatch[1], cfg) : NaN;

  const computedLineSum = round2(
    lineItems.reduce((sum, item) => sum + (Number.isFinite(item.amount) ? item.amount : 0), 0),
  );
  const mathDelta =
    Number.isFinite(subtotal) && Number.isFinite(tax) && Number.isFinite(total)
      ? round2(subtotal + tax - total)
      : NaN;
  const mathReconciled = Number.isFinite(mathDelta) && Math.abs(mathDelta) <= 0.01;
  const lineSumDelta = Number.isFinite(subtotal) ? round2(computedLineSum - subtotal) : NaN;
  const lineSumMatches =
    !cfg.strictTotalCheck || (Number.isFinite(lineSumDelta) && Math.abs(lineSumDelta) <= 0.01);

  return {
    vendor,
    invoiceNumber,
    currency,
    subtotal,
    tax,
    total,
    lineItemCount: lineItems.length,
    computedLineSum,
    lineSumDelta,
    lineSumMatches,
    mathDelta,
    mathReconciled,
    lineItems,
  };
}
