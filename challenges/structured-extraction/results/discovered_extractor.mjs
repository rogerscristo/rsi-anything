/**
 * Structured document extractor (H007: single-pass line scan, integer date validation, fast-path amount parsing).
 */

const ISO_COMBINED_REGEX = /\b(AUD|CAD|CHF|EUR|GBP|JPY|INR|USD)\b/;
const AU_DOLLAR_REGEX = /(?<![A-Za-z])AU?\$/;
const CA_DOLLAR_REGEX = /(?<![A-Za-z])CA?\$/;
const US_DOLLAR_REGEX = /(?<![A-Za-z])US\$/;
const PLAIN_DOLLAR_REGEX = /(?<![A-Za-z])\$/;

const DOC_ID_KEY_REGEX =
  /^(?:Invoice\s*(?:#|No\.?|Number|ID)|PO\s*(?:#|No\.?|Number)|Order\s*(?:#|No\.?|Number)|Credit\s+(?:Memo|Note)\s*(?:#|No\.?|Number|ID)?|Memo\s*(?:#|No\.?)|Doc(?:ument)?\s*(?:ID|#|No\.?)|Beleg[- ]?(?:Nr\.?|Nummer)|Rechnungs(?:nr\.?|nummer)|Rechnung\s*(?:Nr\.?|#)|Facture\s*(?:N[°o]\.?|#)|Bill\s*(?:#|No\.?)|Receipt\s*(?:#|No\.?)|Ref(?:erence)?\s*(?:#|No\.?)?)$/i;
const VENDOR_KEY_REGEX = /^(?:Vendor|Supplier|Merchant|Seller|From)$/i;
const SUBTOTAL_KEY_REGEX =
  /^(?:Sub[- ]?total|Net(?: Total| Amount)?|Sous[- ]?total|Zwischensumme|Netto)(?:\s*\([^)\n]*\))?$/i;
const TAX_KEY_REGEX =
  /^(?:Sales\s+)?(?:Tax|VAT|GST|HST|PST|MwSt|TVA)(?:\s*\([^)\n]*\)|\s+\d+(?:[.,]\d+)?\s*%)?$/i;
const TOTAL_KEY_REGEX =
  /^(?:Grand\s+|Invoice\s+|Credit\s+)?(?:Total|Amount\s+Due|Balance\s+Due|Gesamt(?:betrag)?|Summe)(?:\s+TTC|\s+Due|\s+Amount)?(?:\s*\([^)\n]*\))?$/i;
const DATE_KEY_REGEX =
  /^(?:Invoice\s+|Issue\s+|Receipt\s+|Credit\s+|PO\s+|Order\s+)?(?:Date|Issued|Datum)$/i;
const DATE_FORMAT_HINT_REGEX =
  /\b(DD[-/.]MM[-/.]YYYY|MM[-/.]DD[-/.]YYYY|YYYY[-/.]MM[-/.]DD)\b/i;

const LINE_ITEM_REGEX =
  /^-\s*([^|\n]+?)\s*\|\s*qty:\s*([0-9]+(?:[.,][0-9]+)?)\s*\|\s*unit:\s*([^|\n]+)$/i;

const INCL_KEYWORD_REGEX =
  /(?:gst|vat|tax|mwst|tva)[- ]?(?:inclusive|included|incl\.?|inkl\.?)|\b(?:inclusive|included)\s+of\s+(?:gst|vat|tax)|\b(?:incl\.?|inkl\.?|includes?|including)\s+(?:of\s+)?\d+(?:[.,]\d+)?\s*%|\bttc\b/i;
const RATE_PATTERNS = [
  /(?:incl\.?|inkl\.?|inclusive|including|includes?)\s*(?:of\s*)?(\d+(?:[.,]\d+)?)\s*%\s*(?:GST|VAT|tax|MwSt|TVA)?/i,
  /(\d+(?:[.,]\d+)?)\s*%\s*(?:GST|VAT|tax|MwSt|TVA)?\s*(?:included|inclusive|incl\.?|inkl\.?)/i,
  /(?:GST|VAT|tax|MwSt|TVA)\s*(?:included|inclusive|incl\.?|inkl\.?)[^0-9\n]{0,20}(\d+(?:[.,]\d+)?)\s*%/i,
];
const FALLBACK_RATE_REGEX = /\b(\d+(?:[.,]\d+)?)\s*%\s*(?:GST|VAT|tax|MwSt|TVA)\b/i;

const PAREN_NEG_REGEX =
  /\(\s*(?:[-−–]?\s*(?:[A-Za-z]{1,3}\s*|[$€£¥₹]\s*)?)?[0-9]+(?:[\s\u00A0\u202F',.][0-9]+)*(?!\s*%)(?:\s*[A-Za-z]{3})?\s*\)/;
const LEADING_NEG_REGEX =
  /(?:^|[\s:(])[-−–]\s*(?:[A-Za-z]{1,3}\s*|[$€£¥₹]\s*)*[0-9]/;
const LEADING_SYM_NEG_REGEX = /(?:[A-Za-z]{1,3}|[$€£¥₹])\s*[-−–]\s*[0-9]/;
const TRAILING_NEG_REGEX =
  /[0-9]+(?:[\s\u00A0\u202F',.][0-9]+)*\s*[-−–](?:\s|$|[A-Za-z]{3})/;
const NUMBER_TOKEN_REGEX = /[0-9]+(?:[\s\u00A0\u202F',.][0-9]+)*/;
const WS_APOS_REGEX = /[\s\u00A0\u202F']/g;
const EU_DECIMAL_HINT_REGEX = /,\d{2}(?:\s|$|\b)/;
const THOUSANDS_COMMA_REGEX = /^\d{1,3}(?:,\d{3})+$/;
const TWO_DIGIT_COMMA_REGEX = /,\d{1,2}$/;
const EU_SINGLE_DOT_THOUSANDS_REGEX = /^\d{1,3}\.\d{3}$/;

const ISO_DATE_REGEX =
  /^([0-9OolI|]{4})([-/.])([0-9OolI|]{1,2})\2([0-9OolI|]{1,2})(?:\b|$)/;
const DMY_DATE_REGEX =
  /^([0-9OolI|]{1,2})([-/.])([0-9OolI|]{1,2})\2([0-9OolI|]{4})(?:\b|$)/;
const MDY_TEXT_REGEX =
  /^([A-Za-zäöüÄÖÜéèêûîôàç]+)\.?\s+([0-9OolI|]{1,2})(?:st|nd|rd|th)?,?\s+([0-9OolI|]{4})/i;
const DMY_TEXT_REGEX =
  /^([0-9OolI|]{1,2})(?:st|nd|rd|th)?\.?[\s-]+([A-Za-zäöüÄÖÜéèêûîôàç]+)\.?[\s,-]+([0-9OolI|]{4})/i;
const OCR_ZERO_REGEX = /[Oo]/g;
const OCR_ONE_REGEX = /[lI|]/g;

const MONTH_DAYS = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTH_MAP = {
  jan: 1, january: 1, januar: 1, janvier: 1,
  feb: 2, february: 2, februar: 2, fevrier: 2, février: 2,
  mar: 3, march: 3, maerz: 3, märz: 3, mars: 3,
  apr: 4, april: 4, avril: 4,
  may: 5, mai: 5,
  jun: 6, june: 6, juni: 6, juin: 6,
  jul: 7, july: 7, juli: 7, juillet: 7,
  aug: 8, august: 8, aout: 8, août: 8,
  sep: 9, sept: 9, september: 9, septembre: 9,
  oct: 10, october: 10, oktober: 10, octobre: 10,
  nov: 11, november: 11, novembre: 11,
  dec: 12, december: 12, dezember: 12, decembre: 12, décembre: 12,
};

function round2(n) {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r;
}

function detectCurrency(text, currencyHeader) {
  if (currencyHeader) {
    const code = currencyHeader.trim().toUpperCase();
    if (code.length === 3) return code;
  }
  const isoMatch = text.match(ISO_COMBINED_REGEX);
  if (isoMatch) return isoMatch[1];
  if (text.includes("$")) {
    if (AU_DOLLAR_REGEX.test(text)) return "AUD";
    if (CA_DOLLAR_REGEX.test(text)) return "CAD";
    if (US_DOLLAR_REGEX.test(text)) return "USD";
    if (PLAIN_DOLLAR_REGEX.test(text)) return "USD";
  }
  if (text.includes("€")) return "EUR";
  if (text.includes("£")) return "GBP";
  if (text.includes("¥")) return "JPY";
  if (text.includes("₹")) return "INR";
  return null;
}

function normalizeNumberToken(token, isEuContext) {
  const cleaned =
    token.indexOf(" ") !== -1 ||
    token.indexOf("\u00A0") !== -1 ||
    token.indexOf("\u202F") !== -1 ||
    token.indexOf("'") !== -1
      ? token.replace(WS_APOS_REGEX, "")
      : token;

  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");

  if (lastComma === -1) {
    if (lastDot === -1) return cleaned;
    const firstDot = cleaned.indexOf(".");
    if (firstDot !== lastDot) {
      return cleaned.replace(/\./g, "");
    }
    if (isEuContext && EU_SINGLE_DOT_THOUSANDS_REGEX.test(cleaned)) {
      return cleaned.replace(".", "");
    }
    return cleaned;
  }

  if (lastDot !== -1) {
    return lastComma > lastDot
      ? cleaned.replace(/\./g, "").replace(",", ".")
      : cleaned.replace(/,/g, "");
  }

  const firstComma = cleaned.indexOf(",");
  if (firstComma !== lastComma || THOUSANDS_COMMA_REGEX.test(cleaned)) {
    return cleaned.replace(/,/g, "");
  }
  if (TWO_DIGIT_COMMA_REGEX.test(cleaned)) {
    return cleaned.replace(",", ".");
  }
  return cleaned.replace(/,/g, "");
}

function parseLocaleAmount(line, isEuContext) {
  if (!line) return null;
  const trimmed = line.trim();
  const hasParen = trimmed.indexOf("(") !== -1;
  const hasDash =
    trimmed.indexOf("-") !== -1 ||
    trimmed.indexOf("−") !== -1 ||
    trimmed.indexOf("–") !== -1;
  const isNegative =
    (hasParen && PAREN_NEG_REGEX.test(trimmed)) ||
    (hasDash &&
      (LEADING_NEG_REGEX.test(trimmed) ||
        LEADING_SYM_NEG_REGEX.test(trimmed) ||
        TRAILING_NEG_REGEX.test(trimmed)));

  const match = trimmed.match(NUMBER_TOKEN_REGEX);
  if (!match) return null;
  const rawNum = Number(normalizeNumberToken(match[0], isEuContext));
  if (!Number.isFinite(rawNum)) return null;
  return round2(isNegative ? -Math.abs(rawNum) : rawNum);
}

function detectTaxInclusiveRate(text, totalLine) {
  if (
    totalLine.indexOf("%") === -1 &&
    text.indexOf("%") === -1 &&
    !INCL_KEYWORD_REGEX.test(text)
  ) {
    return null;
  }
  if (!INCL_KEYWORD_REGEX.test(text)) return null;

  const sources = totalLine ? [totalLine, text] : [text];
  for (let s = 0; s < sources.length; s += 1) {
    const src = sources[s];
    for (let p = 0; p < RATE_PATTERNS.length; p += 1) {
      const m = src.match(RATE_PATTERNS[p]);
      if (m) {
        const rate = Number(m[1].replace(",", "."));
        if (Number.isFinite(rate) && rate > 0 && rate < 100) return rate;
      }
    }
  }
  const fallback = text.match(FALLBACK_RATE_REGEX);
  if (fallback) {
    const rate = Number(fallback[1].replace(",", "."));
    if (Number.isFinite(rate) && rate > 0 && rate < 100) return rate;
  }
  return null;
}

function formatIsoDate(year, month, day) {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) {
    return null;
  }
  let maxDay = MONTH_DAYS[month];
  if (month === 2 && (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0))) {
    maxDay = 29;
  }
  if (day > maxDay) return null;
  const mStr = month < 10 ? `0${month}` : String(month);
  const dStr = day < 10 ? `0${day}` : String(day);
  return `${year}-${mStr}-${dStr}`;
}

function fixOcrDigits(token) {
  return token.replace(OCR_ZERO_REGEX, "0").replace(OCR_ONE_REGEX, "1");
}

function parseNormalizedDate(rawDate, fullText) {
  if (!rawDate) return null;
  const trimmed = rawDate.trim();

  const isoMatch = trimmed.match(ISO_DATE_REGEX);
  if (isoMatch) {
    return formatIsoDate(
      Number(fixOcrDigits(isoMatch[1])),
      Number(fixOcrDigits(isoMatch[3])),
      Number(fixOcrDigits(isoMatch[4])),
    );
  }

  const dmyMatch = trimmed.match(DMY_DATE_REGEX);
  if (dmyMatch) {
    const a = Number(fixOcrDigits(dmyMatch[1]));
    const sep = dmyMatch[2];
    const b = Number(fixOcrDigits(dmyMatch[3]));
    const year = Number(fixOcrDigits(dmyMatch[4]));
    const hintMatch = fullText.match(DATE_FORMAT_HINT_REGEX);
    const hint = hintMatch ? hintMatch[1].toUpperCase() : "";

    let day;
    let month;
    if (a > 12 && b <= 12) {
      day = a;
      month = b;
    } else if (b > 12 && a <= 12) {
      month = a;
      day = b;
    } else if (hint.startsWith("DD") || sep === ".") {
      day = a;
      month = b;
    } else {
      month = a;
      day = b;
    }
    return formatIsoDate(year, month, day);
  }

  const mdyText = trimmed.match(MDY_TEXT_REGEX);
  if (mdyText) {
    const month = MONTH_MAP[mdyText[1].toLowerCase()];
    if (month) {
      return formatIsoDate(
        Number(fixOcrDigits(mdyText[3])),
        month,
        Number(fixOcrDigits(mdyText[2])),
      );
    }
  }

  const dmyText = trimmed.match(DMY_TEXT_REGEX);
  if (dmyText) {
    const month = MONTH_MAP[dmyText[2].toLowerCase()];
    if (month) {
      return formatIsoDate(
        Number(fixOcrDigits(dmyText[3])),
        month,
        Number(fixOcrDigits(dmyText[1])),
      );
    }
  }

  return null;
}

export function extractRecord(docText) {
  const text = typeof docText === "string" ? docText : "";
  const lines = text.split("\n");

  let docId = null;
  let vendor = null;
  let currencyHeader = null;
  let rawDate = null;
  let rawSubtotal = null;
  let rawTax = null;
  let rawTotal = null;
  let totalLine = "";
  const rawItems = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line.charCodeAt(0) === 45 /* '-' */) {
      const m = line.match(LINE_ITEM_REGEX);
      if (m) rawItems.push(m);
      continue;
    }
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).trim();
    const val = line.slice(colonIdx + 1).trim();
    if (!val) continue;

    if (docId === null && DOC_ID_KEY_REGEX.test(key)) {
      docId = val;
    } else if (vendor === null && VENDOR_KEY_REGEX.test(key)) {
      vendor = val;
    } else if (currencyHeader === null && key.length === 8 && /^currency$/i.test(key)) {
      currencyHeader = val;
    } else if (rawDate === null && DATE_KEY_REGEX.test(key)) {
      rawDate = val;
    } else if (rawSubtotal === null && SUBTOTAL_KEY_REGEX.test(key)) {
      rawSubtotal = val;
    } else if (rawTax === null && TAX_KEY_REGEX.test(key)) {
      rawTax = val;
    } else if (rawTotal === null && TOTAL_KEY_REGEX.test(key)) {
      rawTotal = val;
      totalLine = line;
    }
  }

  const currency = detectCurrency(text, currencyHeader);
  const isEuContext = currency === "EUR" || EU_DECIMAL_HINT_REGEX.test(text);
  const date = rawDate ? parseNormalizedDate(rawDate, text) : null;

  let subtotal = rawSubtotal ? parseLocaleAmount(rawSubtotal, isEuContext) : null;
  let tax = rawTax ? parseLocaleAmount(rawTax, isEuContext) : null;
  let total = rawTotal ? parseLocaleAmount(rawTotal, isEuContext) : null;

  if (total !== null) {
    if (subtotal === null && tax === null) {
      const inclRate = detectTaxInclusiveRate(text, totalLine);
      if (inclRate !== null) {
        subtotal = round2(total / (1 + inclRate / 100));
        tax = round2(total - subtotal);
      } else {
        subtotal = round2(total);
        tax = 0;
      }
    } else if (subtotal === null) {
      subtotal = round2(total - tax);
    } else if (tax === null) {
      tax = round2(total - subtotal);
    }
  } else if (subtotal !== null && tax !== null) {
    total = round2(subtotal + tax);
  }

  const lineItems = new Array(rawItems.length);
  let outLen = 0;
  for (let i = 0; i < rawItems.length; i += 1) {
    const m = rawItems[i];
    const qty = Number(m[2].indexOf(",") !== -1 ? m[2].replace(",", ".") : m[2]);
    const unitPrice = parseLocaleAmount(m[3], isEuContext);
    if (Number.isFinite(qty) && unitPrice !== null && Number.isFinite(unitPrice)) {
      lineItems[outLen++] = {
        desc: m[1].trim(),
        qty,
        unitPrice,
      };
    }
  }
  lineItems.length = outLen;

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
