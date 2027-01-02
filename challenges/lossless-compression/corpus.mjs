/**
 * Deterministic mixed-genre corpus generator for lossless compression (READ-ONLY).
 * Produces 4 train payloads and 4 held-out validation payloads across:
 *   1. JSON logs
 *   2. TypeScript source
 *   3. CSV telemetry
 *   4. Natural prose
 *
 * Different Mulberry32 seeds, identifiers, and schemas are used for val vs train
 * so hardcoded dictionary shortcuts fail to generalize.
 */

const encoder = new TextEncoder();

export function createRng(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}

function generateJsonLogs(seed, count, isVal) {
  const rng = createRng(seed);
  const services = isVal
    ? ["billing-worker", "edge-proxy", "vector-indexer", "notif-relay", "audit-sink"]
    : ["api-gateway", "auth-service", "order-engine", "search-core", "cache-node"];
  const levels = ["INFO", "INFO", "INFO", "WARN", "ERROR", "DEBUG"];
  const paths = isVal
    ? ["/v2/invoices", "/v2/webhooks", "/v2/embeddings", "/v2/dispatches", "/v2/audit"]
    : ["/v1/users", "/v1/orders", "/v1/sessions", "/v1/search", "/v1/health"];
  const messages = isVal
    ? ["request completed", "retrying upstream call", "cache miss fallback", "rate budget near limit", "batch flushed to storage"]
    : ["handled request successfully", "upstream timeout observed", "served from memory cache", "token refreshed", "queue drained cleanly"];

  let ts = isVal ? 1765000000000 : 1735000000000;
  const lines = [];
  for (let i = 0; i < count; i += 1) {
    ts += 10 + Math.floor(rng() * 490);
    const entry = {
      timestamp: new Date(ts).toISOString(),
      level: pick(rng, levels),
      service: pick(rng, services),
      region: pick(rng, isVal ? ["eu-central-1", "ap-northeast-1", "us-west-2"] : ["us-east-1", "eu-west-1", "ap-southeast-1"]),
      traceId: `${(Math.floor(rng() * 0xffffffff) >>> 0).toString(16).padStart(8, "0")}-${String(i % 64).padStart(4, "0")}`,
      route: pick(rng, paths),
      status: pick(rng, [200, 200, 200, 201, 204, 400, 429, 502]),
      latencyMs: Number((2 + rng() * 120).toFixed(2)),
      msg: pick(rng, messages),
    };
    lines.push(JSON.stringify(entry));
  }
  return encoder.encode(`${lines.join("\n")}\n`);
}

function generateTypeScriptSource(seed, modules, isVal) {
  const rng = createRng(seed);
  const nouns = isVal
    ? ["Invoice", "LedgerEntry", "Shipment", "TelemetryFrame", "Subscription"]
    : ["Account", "OrderItem", "SessionToken", "MetricPoint", "PolicyRule"];
  const fields = isVal
    ? ["tenantId", "currency", "regionCode", "sequenceNo", "checksum", "payloadSize"]
    : ["workspaceId", "ownerId", "environment", "version", "digest", "byteLength"];

  const blocks = [
    `// Auto-generated ${isVal ? "validation" : "training"} TypeScript module bundle`,
    `export type Result<T, E = string> = { ok: true; value: T } | { ok: false; error: E };`,
    "",
  ];

  for (let i = 0; i < modules; i += 1) {
    const noun = pick(rng, nouns);
    const name = `${noun}Handler${i}`;
    const f1 = pick(rng, fields);
    const f2 = pick(rng, fields);
    const maxRetries = 2 + Math.floor(rng() * 4);
    const timeoutMs = pick(rng, [250, 500, 1000, 2500]);

    blocks.push(
      `export interface ${name}Config {`,
      `  readonly ${f1}: string;`,
      `  readonly ${f2}: number;`,
      `  readonly maxRetries: number;`,
      `  readonly timeoutMs: number;`,
      `}`,
      ``,
      `export function execute${name}(config: ${name}Config, items: ReadonlyArray<Record<string, unknown>>): Result<number> {`,
      `  if (!config.${f1} || config.maxRetries < 0) {`,
      `    return { ok: false, error: "invalid configuration for ${name}" };`,
      `  }`,
      `  let processed = 0;`,
      `  for (let idx = 0; idx < items.length; idx += 1) {`,
      `    const current = items[idx];`,
      `    if (current === null || typeof current !== "object") {`,
      `      continue;`,
      `    }`,
      `    if (processed >= ${maxRetries * 100}) {`,
      `      return { ok: false, error: "batch limit exceeded after ${timeoutMs}ms" };`,
      `    }`,
      `    processed += 1;`,
      `  }`,
      `  return { ok: true, value: processed };`,
      `}`,
      ``,
    );
  }
  return encoder.encode(blocks.join("\n"));
}

function generateCsvTelemetry(seed, rows, isVal) {
  const rng = createRng(seed);
  const hosts = isVal
    ? ["node-eu-01", "node-eu-02", "node-eu-03", "node-ap-01", "node-ap-02"]
    : ["srv-us-a1", "srv-us-a2", "srv-us-b1", "srv-us-b2", "srv-eu-c1"];
  const header = isVal
    ? "ts_ms,host,zone,cpu_pct,mem_mb,net_rx_kb,net_tx_kb,disk_iops,temp_c,status"
    : "timestamp,server,rack,cpu_load,heap_mb,rx_kbps,tx_kbps,iops,celsius,state";
  const states = ["OK", "OK", "OK", "OK", "DEGRADED", "THROTTLED"];

  let ts = isVal ? 1768000000000 : 1738000000000;
  let cpu = 25;
  let mem = isVal ? 4096 : 2048;
  const lines = [header];

  for (let i = 0; i < rows; i += 1) {
    ts += 1000;
    cpu = Math.max(2, Math.min(98, cpu + (rng() - 0.5) * 6));
    mem = Math.max(512, Math.min(16384, mem + Math.floor((rng() - 0.48) * 32)));
    const host = pick(rng, hosts);
    const zone = isVal ? `z-${(i % 3) + 1}` : `r-${(i % 4) + 1}`;
    const rx = Math.floor(120 + rng() * 900);
    const tx = Math.floor(80 + rng() * 640);
    const iops = Math.floor(50 + rng() * 400);
    const temp = (38 + cpu * 0.42 + (rng() - 0.5) * 1.5).toFixed(1);
    const state = cpu > 80 ? "THROTTLED" : pick(rng, states);
    lines.push(`${ts},${host},${zone},${cpu.toFixed(1)},${mem},${rx},${tx},${iops},${temp},${state}`);
  }
  return encoder.encode(`${lines.join("\n")}\n`);
}

function generateNaturalProse(seed, paragraphs, isVal) {
  const rng = createRng(seed);
  const sentences = isVal
    ? [
        "Across coastal observatories, seasonal winds carry fine mineral dust over hundreds of kilometers before settling into sheltered estuaries.",
        "Historians comparing harbor ledgers noticed that grain prices shifted whenever winter storms delayed merchant convoys by more than two weeks.",
        "Every reliable field instrument requires both careful calibration before departure and a simple checklist for rapid verification at dusk.",
        "During long surveys, engineers keep duplicate paper notebooks because handwritten margins often preserve the context behind unexpected readings.",
        "Modern archiving practices emphasize open file formats, deterministic checksums, and independent replication across geographically separated vaults.",
        "Small design choices made early in a project frequently compound into significant operational savings once thousands of records accumulate.",
        "Clear technical writing favors concrete nouns, active verbs, and concise examples that let readers verify claims without guessing.",
        "When an experiment fails to replicate, the most useful clue is usually hidden in an unexamined assumption about timing or input order.",
      ]
    : [
        "Efficient algorithms rarely emerge from a single leap; they grow through steady measurement, ablation, and disciplined simplification.",
        "In distributed systems, predictability under load often matters far more than achieving the highest possible peak throughput on an idle cluster.",
        "Researchers testing compression kernels evaluate both coding ratio and decoding speed across heterogeneous inputs rather than synthetic zeros.",
        "Readable source code reduces the cost of maintenance because future contributors can reason about invariants before modifying hot paths.",
        "Whenever repeated structure appears across records, separating context modeling from entropy coding unlocks substantial reductions in size.",
        "Careful separation between training samples and held-out validation data prevents brittle heuristics from masquerading as general insight.",
        "Simple baselines provide an essential anchor: without knowing what a trivial method achieves, later complexity has no honest yardstick.",
        "Over many iterations, removing redundant branches and tightening data layouts frequently improves both memory locality and clarity.",
      ];

  const paras = [];
  for (let p = 0; p < paragraphs; p += 1) {
    const count = 4 + Math.floor(rng() * 3);
    const chosen = [];
    for (let s = 0; s < count; s += 1) {
      chosen.push(pick(rng, sentences));
    }
    paras.push(chosen.join(" "));
  }
  return encoder.encode(`${paras.join("\n\n")}\n`);
}

let cachedCorpus = null;

export function getCorpus() {
  if (cachedCorpus !== null) return cachedCorpus;
  cachedCorpus = {
    train: [
      { name: "train_json_logs", genre: "json", data: generateJsonLogs(3101, 70, false) },
      { name: "train_ts_source", genre: "typescript", data: generateTypeScriptSource(3102, 22, false) },
      { name: "train_csv_telemetry", genre: "csv", data: generateCsvTelemetry(3103, 210, false) },
      { name: "train_prose", genre: "prose", data: generateNaturalProse(3104, 20, false) },
    ],
    val: [
      { name: "val_json_logs", genre: "json", data: generateJsonLogs(4101, 70, true) },
      { name: "val_ts_source", genre: "typescript", data: generateTypeScriptSource(4102, 22, true) },
      { name: "val_csv_telemetry", genre: "csv", data: generateCsvTelemetry(4103, 210, true) },
      { name: "val_prose", genre: "prose", data: generateNaturalProse(4104, 20, true) },
    ],
  };
  return cachedCorpus;
}
