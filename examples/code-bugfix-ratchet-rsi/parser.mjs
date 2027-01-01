/**
 * Real pure-Node RFC-4180-style CSV parser controlled by bug-fix flags.
 * Each flag enables a real parsing behavior fix tested by fixtures/cases.json.
 */

export class CsvColumnCountError extends Error {
  constructor(row, expected, actual) {
    super(`CSV column count mismatch on row ${row}: expected ${expected}, got ${actual}`);
    this.name = "CsvColumnCountError";
    this.code = "ERR_CSV_COLUMN_COUNT";
    this.row = row;
    this.expected = expected;
    this.actual = actual;
  }
}

function parseLineNaive(line, opts) {
  const fields = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (opts.handleEscapedQuotes && line[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      fields.push(field);
      field = "";
    } else {
      field += ch;
    }
  }
  fields.push(field);
  return fields;
}

function parseStream(input, opts) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  let fieldWasQuoted = false;
  let fieldClosed = false;
  let leadingWhitespace = "";
  let fieldStarted = false;

  const pushField = () => {
    const finalValue =
      opts.trimUnquotedOnly && !fieldWasQuoted ? field.trim() : field;
    row.push(finalValue);
    field = "";
    fieldWasQuoted = false;
    fieldClosed = false;
    leadingWhitespace = "";
    fieldStarted = false;
  };

  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (opts.handleEscapedQuotes && input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
          fieldClosed = true;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (opts.trimUnquotedOnly && !fieldStarted) {
        field = "";
        leadingWhitespace = "";
        fieldWasQuoted = true;
        fieldStarted = true;
        inQuotes = true;
      } else if (!fieldStarted) {
        fieldWasQuoted = true;
        fieldStarted = true;
        inQuotes = true;
      } else {
        inQuotes = true;
      }
    } else if (ch === ",") {
      pushField();
    } else if (ch === "\r") {
      if (input[i + 1] === "\n") i += 1;
      pushRow();
    } else if (ch === "\n") {
      pushRow();
    } else if (opts.trimUnquotedOnly && fieldClosed && (ch === " " || ch === "\t")) {
      // Ignore trailing whitespace after a closing quote.
    } else if (opts.trimUnquotedOnly && !fieldStarted && (ch === " " || ch === "\t")) {
      leadingWhitespace += ch;
    } else {
      if (leadingWhitespace.length > 0 && !fieldStarted) {
        field += leadingWhitespace;
        leadingWhitespace = "";
      }
      fieldStarted = true;
      field += ch;
    }
  }

  if (fieldStarted || field.length > 0 || row.length > 0 || (input.length > 0 && input.endsWith(","))) {
    pushRow();
  }

  return rows;
}

export function parseCsv(input, options = {}) {
  const opts = {
    handleEscapedQuotes: Boolean(options.handleEscapedQuotes ?? false),
    handleMultilineQuotedFields: Boolean(options.handleMultilineQuotedFields ?? false),
    enforceColumnCount: Boolean(options.enforceColumnCount ?? false),
    trimUnquotedOnly: Boolean(options.trimUnquotedOnly ?? false),
  };

  let rows;
  if (opts.handleMultilineQuotedFields) {
    rows = parseStream(input, opts);
  } else {
    // Legacy line-splitting parser breaks embedded newlines inside quoted fields.
    const lines = input.split(/\r?\n/);
    rows = [];
    for (const line of lines) {
      if (line.length === 0) continue;
      if (opts.trimUnquotedOnly) {
        const parsed = parseStream(line, opts);
        rows.push(...parsed);
      } else {
        rows.push(parseLineNaive(line, opts));
      }
    }
  }

  if (opts.enforceColumnCount && rows.length > 0) {
    const expected = rows[0].length;
    for (let r = 1; r < rows.length; r += 1) {
      if (rows[r].length !== expected) {
        throw new CsvColumnCountError(r + 1, expected, rows[r].length);
      }
    }
  }

  return rows;
}
