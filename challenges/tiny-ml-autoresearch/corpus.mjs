/**
 * Deterministic multi-domain character-level corpus generator.
 * Produces structured technical prose, JSON records, and service logs.
 * Train and val share grammatical/statistical structure while using
 * held-out entity combinations and separate PRNG seeds.
 */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

function randInt(rng, lo, hi) {
  return lo + Math.floor(rng() * (hi - lo + 1));
}

const SERVICES_TRAIN = ["auth-gw", "billing-api", "ingest-worker", "query-router", "cache-node", "ledger-core"];
const SERVICES_VAL = ["search-idx", "notify-svc", "metrics-agg", "stream-sink", "batch-runner"];

const REGIONS_TRAIN = ["us-east-1", "us-west-2", "eu-central-1", "ap-south-1"];
const REGIONS_VAL = ["eu-west-3", "ap-northeast-1", "us-central-1"];

const LEVELS = ["INFO", "WARN", "ERROR", "DEBUG"];
const ACTIONS = [
  "replicated segment",
  "flushed write buffer",
  "verified checksum",
  "rotated session token",
  "compacted index shard",
  "acquired quorum lease",
  "evicted stale entry",
  "retried upstream request",
];

const PROSE_TEMPLATES = [
  (svc, reg, n, ms) =>
    `The ${svc} service in ${reg} processed ${n} requests with median latency ${ms}ms.\n`,
  (svc, reg, n, ms) =>
    `During checkpoint ${n}, ${svc} flushed pending state across ${reg} in ${ms}ms without dropping connections.\n`,
  (svc, reg, n, ms) =>
    `Note: when load exceeds ${n} ops/sec, ${svc} in ${reg} throttles background merges below ${ms}ms.\n`,
  (svc, reg, n, ms) =>
    `{\"service\":\"${svc}\",\"region\":\"${reg}\",\"count\":${n},\"latency_ms\":${ms},\"ok\":true}\n`,
  (svc, reg, n, ms) =>
    `{\"service\":\"${svc}\",\"region\":\"${reg}\",\"retries\":${n % 9},\"timeout_ms\":${ms},\"ok\":false}\n`,
];

function generateSplit(seed, targetChars, services, regions) {
  const rng = mulberry32(seed);
  const parts = [];
  let len = 0;
  let seq = 1000;

  while (len < targetChars) {
    seq += randInt(rng, 1, 7);
    const svc = pick(rng, services);
    const reg = pick(rng, regions);
    const lvl = pick(rng, LEVELS);
    const action = pick(rng, ACTIONS);
    const n = randInt(rng, 12, 980);
    const ms = randInt(rng, 4, 420);
    const mode = rng();
    let line;
    if (mode < 0.45) {
      const hr = String(randInt(rng, 0, 23)).padStart(2, "0");
      const mn = String(randInt(rng, 0, 59)).padStart(2, "0");
      const sc = String(randInt(rng, 0, 59)).padStart(2, "0");
      line = `[${hr}:${mn}:${sc}] ${lvl} ${svc} (${reg}) seq=${seq}: ${action} bytes=${n * 64} dt=${ms}ms\n`;
    } else if (mode < 0.8) {
      const tpl = pick(rng, PROSE_TEMPLATES);
      line = tpl(svc, reg, n, ms);
    } else {
      line = `function check_${seq}(x) { return x >= ${n % 100} && x <= ${n + 50}; } // ${svc}\n`;
    }
    parts.push(line);
    len += line.length;
  }

  return parts.join("").slice(0, targetChars);
}

export function getCorpus() {
  const trainBase = generateSplit(0x51a7beef, 24000, SERVICES_TRAIN, REGIONS_TRAIN);
  const valText = generateSplit(0x9e3779b9, 4000, SERVICES_VAL, REGIONS_VAL);

  // Ensure every character present in valText also appears in trainText so
  // smoothing baselines operate on a shared closed alphabet without <UNK>.
  const trainChars = new Set(trainBase);
  const missingChars = [...new Set(valText)].filter((ch) => !trainChars.has(ch)).sort();
  const trainText = missingChars.length > 0 ? `${trainBase}${missingChars.join("")}` : trainBase;
  const vocab = [...new Set(trainText)].sort();

  return {
    name: "synth-infra-logs-prose-v1",
    trainText,
    valText,
    vocab,
  };
}
