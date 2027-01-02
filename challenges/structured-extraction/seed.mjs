/**
 * Naive baseline structured document extractor.
 * Assumes US-format numbers, USD when "$" is present, strict YYYY-MM-DD dates,
 * positive totals, and explicit Subtotal/Tax/Total lines.
 */

function parseNaiveUsAmount(line) {
  if (!line) return null;
  const match = line.match(/([0-9][0-9,]*\.?[0-9]*)/);
  if (!match) return null;
  const num = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(num) ? Number(num.toFixed(2)) : null;
}

export function extractRecord(docText) {
  const text = typeof docText === "string" ? docText : "";

  const docIdMatch = text.match(/^(?:Invoice #|PO Number|Invoice No):\s*(.+)$/im);
  const docId = docIdMatch ? docIdMatch[1].trim() : null;

  const vendorMatch = text.match(/^Vendor:\s*(.+)$/im);
  const vendor = vendorMatch ? vendorMatch[1].trim() : null;

  let currency = null;
  if (/\bUSD\b|\$/.test(text)) {
    currency = "USD";
  }

  const dateMatch = text.match(/^Date:\s*(\d{4}-\d{2}-\d{2})$/im);
  const date = dateMatch ? dateMatch[1] : null;

  const subtotalMatch = text.match(/^Subtotal:\s*(.+)$/im);
  const taxMatch = text.match(/^Tax:\s*(.+)$/im);
  const totalMatch = text.match(/^Total:\s*(.+)$/im);

  const subtotal = subtotalMatch ? parseNaiveUsAmount(subtotalMatch[1]) : null;
  const tax = taxMatch ? parseNaiveUsAmount(taxMatch[1]) : null;
  const total = totalMatch ? parseNaiveUsAmount(totalMatch[1]) : null;

  const lineItems = [];
  const itemRegex = /^-\s*([^|\n]+?)\s*\|\s*qty:\s*(\d+(?:\.\d+)?)\s*\|\s*unit:\s*\$?([0-9][0-9,]*\.?[0-9]*)/gim;
  let itemMatch;
  while ((itemMatch = itemRegex.exec(text)) !== null) {
    const qty = Number(itemMatch[2]);
    const unitPrice = Number(itemMatch[3].replace(/,/g, ""));
    if (Number.isFinite(qty) && Number.isFinite(unitPrice)) {
      lineItems.push({
        desc: itemMatch[1].trim(),
        qty,
        unitPrice: Number(unitPrice.toFixed(2)),
      });
    }
  }

  return {
    docId,
    vendor,
    currency,
    date,
    subtotal,
    tax,
    total,
    lineItems,
  };
}
