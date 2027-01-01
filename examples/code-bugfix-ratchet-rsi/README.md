# Example: Code Bug-Fix Ratchet RSI (`csv-parser-bugfix-ratchet`)

A zero-dependency pure Node.js RFC-4180-style CSV parser harness demonstrating regression-locked bug fixing and defect ratcheting:

- **`parser.mjs`:** real executable CSV parser controlled by four fix flags (`handleEscapedQuotes`, `handleMultilineQuotedFields`, `enforceColumnCount`, `trimUnquotedOnly`) with structured `CsvColumnCountError` (`ERR_CSV_COLUMN_COUNT`).
- **`fixtures/cases.json`:** 10 real test cases — 5 locked `basic` cases (`basic_suite_no_regression`) plus 5 nasty `edge` cases (escaped `""` quotes, triple quotes, embedded `\n` inside quotes, unquoted-only trimming, and ragged column count validation).
- **`evaluate.mjs`:** executes `parseCsv` on all 10 cases, emits failing fixture IDs in `faultUnits`, writes exact expected-vs-actual diffs to `out/test_report.json`, and enforces `basic_suite_no_regression` and `strict_column_validation`.

## Run It

```bash
node evaluate.mjs
bash run-demo.sh          # writes artifacts to ./demo-output/
RSI_DEMO_TEMP=1 bash run-demo.sh   # CI/temp mode with auto-cleanup
```
