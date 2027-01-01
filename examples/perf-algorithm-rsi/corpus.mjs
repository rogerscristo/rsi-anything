/**
 * Deterministic PRNG + synthetic log/package corpus generator for perf-algorithm-rsi.
 * Generates 15,000 records and 60 multi-token search queries with identical output across runs.
 */

export const CORPUS_SEED = 0x51a9c2e7;
export const RECORD_COUNT = 15_000;
export const QUERY_COUNT = 60;

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SERVICES = [
  "auth-gateway",
  "billing-worker",
  "cache-proxy",
  "ingest-router",
  "query-planner",
  "shard-broker",
  "sync-agent",
  "telemetry-hub",
];

const LEVELS = ["debug", "info", "warn", "error"];

// Clusters intentionally share 3-char prefixes so lossy prefix-only lookup fails exact match.
const PREFIX_CLUSTERS = [
  ["auth", "author", "audit"],
  ["cache", "cached", "caching"],
  ["parse", "parser", "partial"],
  ["req", "request", "require"],
  ["conn", "connect", "connection"],
  ["timeout", "timer", "timestamp"],
  ["sync", "syntax", "syslog"],
  ["shard", "share", "sharp"],
  ["lock", "local", "locate"],
  ["batch", "backup", "badge"],
];

const VERBS = [
  "rejected",
  "retried",
  "flushed",
  "compacted",
  "promoted",
  "throttled",
  "evicted",
  "verified",
  "drained",
  "replayed",
];

const TARGETS = [
  "segment",
  "socket",
  "envelope",
  "snapshot",
  "manifest",
  "cursor",
  "ledger",
  "session",
  "pipeline",
  "replica",
];

const TAGS = [
  "prod",
  "canary",
  "us-east",
  "eu-west",
  "ap-south",
  "v2",
  "hotpath",
  "coldstart",
  "tls",
  "grpc",
  "http2",
  "retryable",
  "critical",
  "readonly",
];

export function generateCorpus(count = RECORD_COUNT, seed = CORPUS_SEED) {
  const rand = mulberry32(seed);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];

  const records = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const clusterA = pick(PREFIX_CLUSTERS);
    const clusterB = pick(PREFIX_CLUSTERS);
    const termA = pick(clusterA);
    const termB = pick(clusterB);
    const verb = pick(VERBS);
    const target = pick(TARGETS);
    const service = pick(SERVICES);
    const level = pick(LEVELS);
    const tag1 = pick(TAGS);
    const tag2 = pick(TAGS);
    const code = 100 + Math.floor(rand() * 450);

    records[i] = {
      id: i,
      service,
      level,
      message: `${termA} ${verb} ${target} during ${termB} step code=${code}`,
      tags: tag1 === tag2 ? [tag1] : [tag1, tag2],
    };
  }

  return records;
}

export function generateQueries(count = QUERY_COUNT, seed = CORPUS_SEED ^ 0x9e3779b9) {
  const rand = mulberry32(seed);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const queries = [];
  const seen = new Set();

  // Guarantee prefix-collision queries appear early and frequently.
  const seeded = [
    ["audit", "segment"],
    ["author", "envelope"],
    ["cached", "replica"],
    ["caching", "snapshot"],
    ["parser", "socket"],
    ["partial", "manifest"],
    ["request", "throttled"],
    ["require", "verified"],
    ["connect", "cursor"],
    ["connection", "drained"],
    ["timer", "evicted"],
    ["timestamp", "replayed"],
    ["syntax", "rejected"],
    ["syslog", "compacted"],
    ["share", "ledger"],
    ["sharp", "session"],
    ["local", "pipeline"],
    ["locate", "retried"],
    ["backup", "flushed"],
    ["badge", "promoted"],
  ];

  for (const tokens of seeded) {
    if (queries.length >= count) break;
    const key = tokens.join(" ");
    seen.add(key);
    queries.push({
      id: `q_${String(queries.length + 1).padStart(2, "0")}`,
      text: key,
      tokens,
    });
  }

  while (queries.length < count) {
    const t1 = pick(pick(PREFIX_CLUSTERS));
    const t2 = pick(VERBS);
    const t3 = pick(TARGETS);
    const tokens = rand() < 0.45 ? [t1, t2, t3] : [t1, t2];
    const key = tokens.join(" ");
    if (seen.has(key)) continue;
    seen.add(key);
    queries.push({
      id: `q_${String(queries.length + 1).padStart(2, "0")}`,
      text: key,
      tokens,
    });
  }

  return queries;
}
