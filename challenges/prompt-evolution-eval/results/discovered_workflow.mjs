/**
 * H009: Clean ablation from H007 (parent=8) after H008 regressed pe-tr-03 via false combined-rate match.
 * Keeps geometry, round-trip, remainder, and creative-work prefix strip; drops combined-rate, RE_LOC_3, and 1-word RE_BY_PERSON.
 *  - Math: fix cross-sentence qtyM comparison bug, mph/km/h/slash-rate normalization,
 *    fractions ("1/3 of", "a third of", "a quarter of", "half of"), single-clause equal-split
 *    division, "N items on/in each of M containers", flat fees/discounts after standalone %,
 *    safe pure arithmetic expression evaluator.
 *  - Multihop QA: birth/founding year phrases, expanded location/origin/hq frames,
 *    passive/active relation frames in invM, wh-type noun bonus in s2, pre-compiled regexes.
 */

const WORD_NUMS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, dozen: 12,
};

function cleanNumber(n) {
  if (!Number.isFinite(n)) return "0";
  const rounded = Math.round(n * 1e6) / 1e6;
  if (Math.abs(rounded - Math.round(rounded)) < 1e-9) return String(Math.round(rounded));
  return String(Number(rounded.toFixed(4)));
}

const RE_COMMA = /,/g;
const RE_A_DOZEN = /\ba\s+dozen\b/gi;
const RE_HALF_DOZEN = /\bhalf\s+a\s+dozen\b/gi;
const RE_N_DOZEN = /\b(\d+)\s+dozen\b/gi;
const RE_WORD_NUM =
  /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\s+(?=[a-z]+)/gi;
const RE_MPH = /\bmph\b/gi;
const RE_KPH = /\b(?:km\/h|kph)\b/gi;
const RE_SLASH_RATE = /(\$\d+(?:\.\d+)?)\s*\/\s*(hour|hr|day|week|month|minute|mile|km)\b/gi;
const RE_NUMS = /-?\d+(?:\.\d+)?/g;
const RE_PCT_NUMS = /(\d+(?:\.\d+)?)\s*%/g;

function normalizeMathText(raw) {
  return String(raw ?? "")
    .replace(RE_COMMA, "")
    .replace(RE_MPH, "miles per hour")
    .replace(RE_KPH, "kilometers per hour")
    .replace(RE_SLASH_RATE, "$1 per $2")
    .replace(RE_A_DOZEN, "12")
    .replace(RE_HALF_DOZEN, "6")
    .replace(RE_N_DOZEN, (_, n) => String(Number(n) * 12))
    .replace(RE_WORD_NUM, (m) => `${WORD_NUMS[m.trim().toLowerCase()] ?? m} `)
    .trim();
}

const SUB_RE =
  /\b(?:sells?|sold|packs?|packed|gives?\s+away|gave\s+away|donates?|donated|spends?|spent|uses?|used|loses?|lost|breaks?|broke|broken|eats?|ate|eaten|drops?|dropped|removes?|removed|takes?|took|taken|cuts?|cut|withdraws?|withdrew|rents?|rented|hands?\s+out|handed\s+out|ships?|shipped|returns?|returned|discards?|discarded|throws?\s+away|threw\s+away|spills?|spilled|leaks?|leaked|drinks?|drank|pours?\s+out|missing|spoiled|rotten|damaged|defective|cracked|burns?|burned|fewer|minus|decreas(?:es?|ed)\s+by|drops?\s+by|falls?\s+by|fell\s+by|subtracts?|subtracted|off|discount|coupon|voucher|rebate|refund|less\s+than)\b/i;

const ADD_RE =
  /\b(?:buys?|bought|gets?|got|receives?|received|adds?|added|earns?|earned|finds?|found|bakes?|baked|makes?|made|collects?|collected|deposits?|deposited|gains?|gained|wins?|won|saves?|saved|grows?|grew|plants?|planted|picks?|picked|catches?|caught|more|another|additional|extra|plus|also|in\s+addition|increas(?:es?|ed)\s+by|rises?\s+by|rose\s+by|shipping|delivery|handling|fee|bonus|tax|tip|flat)\b/i;

const DIV_CLAUSE_RE = /\b(?:split|divide[d]?|share[d]?|distribute[d]?)\b/i;
const DIV_PREP_RE = /\b(?:equally|evenly|among|between|into)\b/i;
const GAVE_TO_RE = /\b(?:gives?|gave)\s+\$?\d+(?:\.\d+)?(?:\s+[a-z]+)?\s+to\b/i;
const PAID_WITH_RE =
  /\b(?:paid|pays|pay|gave|gives|handed|hands)\s+(?:with\s+)?(?:a\s+)?\$(\d+(?:\.\d+)?)(?:\s+bill|\s+note|\s+dollar[s]?)?\b/i;
const PAID_WITH_NO_DOLLAR_RE =
  /\b(?:paid|pays|pay)\s+with\s+(?:a\s+)?(\d+(?:\.\d+)?)(?:[-\s]+dollar)?(?:\s+bill|\s+note)?\b/i;
const PCT_OFF_RE =
  /\b(\d+(?:\.\d+)?)\s*%\s*(?:off|discount|less|cheaper|reduction|reduced)\b|\b(?:discount|reduced|decreased)\s+(?:of|by)\s+(\d+(?:\.\d+)?)\s*%/i;
const PCT_ADD_RE =
  /\b(\d+(?:\.\d+)?)\s*%\s*(?:tax|tip|markup|fee|interest|increase|more|surcharge|bonus)\b|\b(?:tax|tip|markup|increased)\s+(?:of|by)\s+(\d+(?:\.\d+)?)\s*%/i;
const PURE_EXPR_RE = /^(?:what\s+is\s+|calculate\s+|compute\s+)?([-+*/().\s\d]+)\??$/i;

const CONTAINER_NOUNS =
  "(?:box(?:es)?|bags?|crates?|packs?|packages?|baskets?|cases?|cartons?|jars?|trays?|rows?|shelves?|groups?|teams?|buses?|vans?|cars?|tables?|buckets?|bins?|bottles?|cans?|bundles?|sets?|stacks?|batches?|packets?|rolls?|bouquets?|folders?|binders?|drawers?|rooms?|floors?|classrooms?|trips?|loads?|layers?|albums?|pages?|books?|notebooks?)";
const WORD_GROUP = "(?:[a-z-]+\\s+){0,2}[a-z-]+";

const RATE_PATTERNS = [
  new RegExp(`(\\d+(?:\\.\\d+)?)\\s+${WORD_GROUP}\\s+at\\s+\\$?(\\d+(?:\\.\\d+)?)\\s*(?:each|per(?:\\s+[a-z]+)?|apiece)`, "gi"),
  new RegExp(`(\\d+(?:\\.\\d+)?)\\s+${WORD_GROUP}\\s+(?:that\\s+)?cost(?:s|ing)?\\s+\\$?(\\d+(?:\\.\\d+)?)\\s*each`, "gi"),
  new RegExp(`(\\d+(?:\\.\\d+)?)\\s+${WORD_GROUP}\\s+for\\s+\\$?(\\d+(?:\\.\\d+)?)\\s*each`, "gi"),
  /\$(\d+(?:\.\d+)?)\s+(?:each|per\s+[a-z]+)\s+for\s+(\d+(?:\.\d+)?)\s+[a-z]+/gi,
  /(\d+(?:\.\d+)?)\s+(?:hours?|hrs?|days?|weeks?|months?)\s+(?:at|earning|for)\s+\$?(\d+(?:\.\d+)?)\s*(?:per|an?|each|every)\s+(?:hour|hr|day|week|month)/gi,
  /\$?(\d+(?:\.\d+)?)\s+(?:[a-z]+\s+){0,2}(?:per|an?|each|every)\s+(hour|hr|day|week|month|minute)\s+for\s+(\d+(?:\.\d+)?)\s+\2s?/gi,
  new RegExp(`(\\d+(?:\\.\\d+)?)\\s+${CONTAINER_NOUNS}\\s+(?:with|of|containing|holding|each\\s+(?:with|having|holding|containing))\\s+(\\d+(?:\\.\\d+)?)\\s+[a-z]+(?:\\s+(?:in\\s+each|per\\s+[a-z]+|each))?`, "gi"),
  /(\d+(?:\.\d+)?)\s+[a-z]+\s+(?:on|in|for|per)\s+each\s+of\s+(\d+(?:\.\d+)?)\s+[a-z]+/gi,
];

function evalPureArithmetic(expr) {
  const tokens = expr.match(/\d+(?:\.\d+)?|[()+\-*/]/g);
  if (!tokens || tokens.length < 3) return null;
  let pos = 0;
  function parseExpr() {
    let val = parseTerm();
    while (tokens[pos] === "+" || tokens[pos] === "-") {
      const op = tokens[pos++];
      const rhs = parseTerm();
      val = op === "+" ? val + rhs : val - rhs;
    }
    return val;
  }
  function parseTerm() {
    let val = parseFactor();
    while (tokens[pos] === "*" || tokens[pos] === "/") {
      const op = tokens[pos++];
      const rhs = parseFactor();
      if (op === "/" && rhs === 0) return NaN;
      val = op === "*" ? val * rhs : val / rhs;
    }
    return val;
  }
  function parseFactor() {
    if (tokens[pos] === "(") {
      pos++;
      const v = parseExpr();
      if (tokens[pos] === ")") pos++;
      return v;
    }
    if (tokens[pos] === "-") {
      pos++;
      return -parseFactor();
    }
    return Number(tokens[pos++]);
  }
  const out = parseExpr();
  return pos === tokens.length && Number.isFinite(out) ? out : null;
}

const RE_SENT_SPLIT = /(?<=[.?!])\s+/;
const RE_ASK_START =
  /\b(?:how\s+(?:many|much|long|far|old|fast)|what\s+(?:is|was|are|were|will\s+be|total)|which\b)/i;
const RE_CLAUSE_SPLIT =
  /(?:[.!;]+|\s+(?:and\s+then|then|while|whereas|afterward[s]?|later|next)\s+|,\s*(?:and|but|then|so|while|if)\s+|\s+\band\b\s+(?=(?:[a-z]+\s+){0,3}(?:she|he|they|it|\d|\$|buys?|bought|sells?|sold|packs?|packed|gives?|gave|gets?|got|spends?|spent|uses?|used|loses?|lost|breaks?|eats?|ate|finds?|found|earns?|earned|adds?|added|deposits?|withdraws?|removes?|donates?|travels?|drives?|walks?|runs?|reads?|works?|saves?|pays?|paid))|\s+\bif\b\s+)/i;

function splitQuestionSentence(q) {
  const parts = q.split(RE_SENT_SPLIT).map((s) => s.trim()).filter(Boolean);
  if (parts.length > 1 && parts[parts.length - 1].endsWith("?")) {
    const last = parts[parts.length - 1];
    const askIdx = last.search(RE_ASK_START);
    if (askIdx > 0) {
      return {
        body: [...parts.slice(0, -1), last.slice(0, askIdx).trim()].join(" ").trim(),
        ask: last.slice(askIdx).trim(),
      };
    }
    return { body: parts.slice(0, -1).join(" "), ask: last };
  }
  const askIdx = q.search(RE_ASK_START);
  if (askIdx > 0) return { body: q.slice(0, askIdx).trim(), ask: q.slice(askIdx).trim() };
  return { body: q, ask: q };
}

function splitClauses(text) {
  return text.split(RE_CLAUSE_SPLIT).map((c) => c.trim()).filter(Boolean);
}

function extractNums(text) {
  return (text.match(RE_NUMS) ?? []).map(Number);
}

function detectFraction(cl) {
  const fM = cl.match(/\b(\d+)\s*\/\s*(\d+)\s+(?:of\b)?/i);
  if (fM && Number(fM[2]) > 0) return Number(fM[1]) / Number(fM[2]);
  if (/\b(?:one[- ]third|a\s+third)\b/i.test(cl)) return 1 / 3;
  if (/\b(?:two[- ]thirds)\b/i.test(cl)) return 2 / 3;
  if (/\b(?:one[- ]quarter|a\s+quarter|one[- ]fourth|a\s+fourth)\b/i.test(cl)) return 0.25;
  if (/\b(?:three[- ]quarters|three[- ]fourths)\b/i.test(cl)) return 0.75;
  if (/\b(?:one[- ]half|half\s+of)\b/i.test(cl)) return 0.5;
  return null;
}

function applyPercentSteps(base, body, ask) {
  const lowerAsk = ask.toLowerCase();
  let val = base;
  const notes = [];
  const offM = body.match(PCT_OFF_RE);
  if (offM) {
    const pct = Number(offM[1] ?? offM[2]);
    const discount = (val * pct) / 100;
    const askDiscountOnly =
      /\bhow\s+much\s+(?:is\s+the\s+|money\s+)?(?:discount|save|saved|off|reduction)\b/i.test(lowerAsk) &&
      !/\b(?:after|sale\s+price|final|pay|cost|total|new\s+price|left|change)\b/i.test(lowerAsk);
    if (askDiscountOnly) return { applied: true, value: discount, notes: [`${pct}% of ${cleanNumber(val)}`] };
    val -= discount;
    notes.push(`-${pct}%`);
  }
  const addM = body.match(PCT_ADD_RE);
  if (addM) {
    const pct = Number(addM[1] ?? addM[2]);
    const extra = (val * pct) / 100;
    const askExtraOnly =
      /\bhow\s+much\s+(?:is\s+the\s+)?(?:tax|tip|markup|interest|increase|fee)\b/i.test(lowerAsk) &&
      !/\b(?:total|including|with|after|final|bill|altogether|pay)\b/i.test(lowerAsk);
    if (askExtraOnly) return { applied: true, value: extra, notes: [`${pct}% of ${cleanNumber(val)}`] };
    val += extra;
    notes.push(`+${pct}%`);
  }
  return { applied: notes.length > 0, value: val, notes };
}

function solveMath(question) {
  const q = normalizeMathText(question);
  const pureM = q.match(PURE_EXPR_RE);
  if (pureM && /\d/.test(pureM[1]) && /[+\-*/]/.test(pureM[1])) {
    const val = evalPureArithmetic(pureM[1]);
    if (val !== null) return `Expr: ${pureM[1].trim()} = ${cleanNumber(val)}\nFINAL: ${cleanNumber(val)}`;
  }

  const { body, ask } = splitQuestionSentence(q);
  const lowerBody = body.toLowerCase();
  const lowerAsk = ask.toLowerCase();
  const fullLower = q.toLowerCase();

  // 1. "P% of N"
  const pctOfM = q.match(/(\d+(?:\.\d+)?)\s*%\s+of\s+\$?(\d+(?:\.\d+)?)/i);
  if (pctOfM && extractNums(q).length === 2) {
    const ans = (Number(pctOfM[1]) * Number(pctOfM[2])) / 100;
    return `Percent of: ${pctOfM[1]}% * ${pctOfM[2]} = ${cleanNumber(ans)}\nFINAL: ${cleanNumber(ans)}`;
  }

  // 2. Speed / distance / time inverse
  const distSpeedM = body.match(
    /(\d+(?:\.\d+)?)\s+(?:miles?|km|kilometers?|meters?|m)\b[^.]*?\b(\d+(?:\.\d+)?)\s+(?:miles?|km|kilometers?|meters?|m)\s+per\s+(hour|minute|second|day)/i,
  );
  if (distSpeedM && /\b(?:how\s+long|how\s+many\s+(?:hours?|minutes?|seconds?|days?))\b/i.test(lowerAsk)) {
    const dist = Number(distSpeedM[1]);
    const rate = Number(distSpeedM[2]);
    if (rate > 0) return `Time = ${dist} / ${rate}\nFINAL: ${cleanNumber(dist / rate)}`;
  }
  const speedTimeM = body.match(
    /(\d+(?:\.\d+)?)\s+(?:miles?|km|kilometers?|meters?)\s+in\s+(\d+(?:\.\d+)?)\s+(hours?|minutes?|seconds?)/i,
  );
  if (speedTimeM && /\b(?:speed|per\s+hour|per\s+minute|average\s+speed)\b/i.test(lowerAsk)) {
    const dist = Number(speedTimeM[1]);
    const time = Number(speedTimeM[2]);
    if (time > 0) return `Speed = ${dist} / ${time}\nFINAL: ${cleanNumber(dist / time)}`;
  }

  // 3. Average / mean
  if (/\b(?:average|mean)\b/i.test(lowerAsk) && !/\bspeed\b/i.test(lowerAsk)) {
    const nums = extractNums(body);
    if (nums.length >= 2) {
      const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
      return `Average = ${cleanNumber(avg)}\nFINAL: ${cleanNumber(avg)}`;
    }
  }

  // 3b. Geometry: rectangle / square / triangle area or perimeter
  if (/\b(?:area|perimeter)\b/i.test(fullLower)) {
    const nums = extractNums(body);
    const isPerim = /\bperimeter\b/i.test(lowerAsk);
    if (/\bsquare\b/i.test(fullLower) && nums.length >= 1) {
      const s = nums[0];
      const ans = isPerim ? 4 * s : s * s;
      return `Square ${isPerim ? "perimeter" : "area"} = ${cleanNumber(ans)}\nFINAL: ${cleanNumber(ans)}`;
    }
    if (/\btriangle\b/i.test(fullLower) && !isPerim && nums.length >= 2) {
      const ans = 0.5 * nums[0] * nums[1];
      return `Triangle area = ${cleanNumber(ans)}\nFINAL: ${cleanNumber(ans)}`;
    }
    if (/\b(?:rectangle|rectangular|room|garden|field|yard|court|pool|floor|wall)\b/i.test(fullLower) && nums.length >= 2) {
      const ans = isPerim ? 2 * (nums[0] + nums[1]) : nums[0] * nums[1];
      return `Rect ${isPerim ? "perimeter" : "area"} = ${cleanNumber(ans)}\nFINAL: ${cleanNumber(ans)}`;
    }
  }

  // 3c. Round-trip distance ("D miles there and back" / "round trip")
  const rtM = body.match(/(\d+(?:\.\d+)?)\s+(?:miles?|km|kilometers?|meters?)\b[^.]*?\b(?:there\s+and\s+back|each\s+way|one\s+way|round\s+trip)\b/i);
  if (rtM && extractNums(body).length === 1 && /\b(?:total|altogether|distance|far)\b/i.test(lowerAsk)) {
    return `Round trip 2 * ${rtM[1]}\nFINAL: ${cleanNumber(2 * Number(rtM[1]))}`;
  }

  // 3d. Remainder after equal sharing ("left over" / "remain" + equal split)
  if (/\b(?:left\s+over|remainder|remain)\b/i.test(lowerAsk) && DIV_CLAUSE_RE.test(body) && DIV_PREP_RE.test(body)) {
    const nums = extractNums(body);
    if (nums.length === 2 && nums[1] > 0 && Number.isInteger(nums[0]) && Number.isInteger(nums[1])) {
      return `Remainder ${nums[0]} % ${nums[1]}\nFINAL: ${nums[0] % nums[1]}`;
    }
  }

  // 4. Unit-rate / speed / hourly-wage / container products
  const matchedSpans = [];
  const products = [];
  for (let pi = 0; pi < RATE_PATTERNS.length; pi++) {
    const re = RATE_PATTERNS[pi];
    re.lastIndex = 0;
    for (const m of body.matchAll(re)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      if (pi <= 2 && /\band\b|\bor\b|,|\./i.test(m[0])) continue;
      if (matchedSpans.some(([s, e]) => start < e && end > s)) continue;
      const a = Number(m[1]);
      const b = pi === 5 ? Number(m[3]) : Number(m[2]);
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      matchedSpans.push([start, end]);
      products.push({ start, end, a, b, val: a * b });
    }
  }

  // Reversed "for T hours, R per hour" or cross-sentence "Each X costs/holds P ... N Xs"
  if (products.length === 0) {
    const revRateM = body.match(
      /\bfor\s+(\d+(?:\.\d+)?)\s+(hour|hr|day|week|month|minute)s?\b[^.]{0,30}?(\d+(?:\.\d+)?)\s+[a-z\s]{0,20}?(?:per|each|an?|every)\s+\2\b/i,
    );
    if (revRateM) {
      const a = Number(revRateM[1]);
      const b = Number(revRateM[3]);
      products.push({ start: revRateM.index ?? 0, end: (revRateM.index ?? 0) + revRateM[0].length, a, b, val: a * b });
    }
  }
  if (products.length === 0) {
    const eachDefM = body.match(
      /\b(?:each|per)\s+([a-z]{2,20})\s+(?:costs?|holds?|contains?|has|weighs?|carries?|packs?|is|earns?|pays?)\s+\$?(\d+(?:\.\d+)?)/i,
    );
    if (eachDefM) {
      const unitStem = eachDefM[1].toLowerCase().replace(/e?s$/, "");
      const defStart = eachDefM.index ?? 0;
      const defEnd = defStart + eachDefM[0].length;
      const qtyRe = new RegExp(`(\\d+(?:\\.\\d+)?)\\s+${unitStem}(?:e?s)?\\b`, "i");
      const qtyAfter = body.slice(defEnd).match(qtyRe);
      const qtyBefore = !qtyAfter ? body.slice(0, defStart).match(qtyRe) : null;
      const qtyM = qtyAfter || qtyBefore;
      if (qtyM) {
        const a = Number(qtyM[1]);
        const b = Number(eachDefM[2]);
        const qStart = qtyAfter ? defEnd + (qtyM.index ?? 0) : (qtyM.index ?? 0);
        products.push({ start: defStart, end: defEnd, a, b, val: a * b });
        matchedSpans.push([qStart, qStart + qtyM[0].length]);
      }
    }
  }
  if (products.length === 0) {
    const perUnitM = body.match(/\$(\d+(?:\.\d+)?)\s+per\s+([a-z]{2,20})\b/i);
    if (perUnitM) {
      const unitStem = perUnitM[2].toLowerCase().replace(/e?s$/, "");
      const pStart = perUnitM.index ?? 0;
      const pEnd = pStart + perUnitM[0].length;
      const qtyRe = new RegExp(`(\\d+(?:\\.\\d+)?)\\s+${unitStem}(?:e?s)?\\b`, "i");
      const qtyAfter = body.slice(pEnd).match(qtyRe);
      const qtyBefore = !qtyAfter ? body.slice(0, pStart).match(qtyRe) : null;
      const qtyM = qtyAfter || qtyBefore;
      if (qtyM) {
        const a = Number(qtyM[1]);
        const b = Number(perUnitM[1]);
        const qStart = qtyAfter ? pEnd + (qtyM.index ?? 0) : (qtyM.index ?? 0);
        products.push({ start: pStart, end: pEnd, a, b, val: a * b });
        matchedSpans.push([qStart, qStart + qtyM[0].length]);
      }
    }
  }

  if (products.length > 0) {
    const allSpans = [
      ...products.map((p) => [p.start, p.end]),
      ...matchedSpans.filter(([s, e]) => !products.some((p) => p.start === s && p.end === e)),
    ].sort((x, y) => x[0] - y[0]);
    let total = products.reduce((s, p) => s + p.val, 0);
    const trace = products.map((p) => `${p.a}*${p.b}=${cleanNumber(p.val)}`);

    let masked = "";
    let cursor = 0;
    for (const [s, e] of allSpans) {
      if (s < cursor) continue;
      masked += body.slice(cursor, s) + " [TERM] ";
      cursor = e;
    }
    masked += body.slice(cursor);

    const paidM = masked.match(PAID_WITH_RE) || masked.match(PAID_WITH_NO_DOLLAR_RE);
    const askChange = /\b(?:change|left\s+over|back)\b/i.test(lowerAsk);
    const askRemainingBudget =
      /\b(?:left|remain|remaining|change)\b/i.test(lowerAsk) &&
      /\b(?:has|had|starts?\s+with|begins?\s+with|budget|wallet|pocket|saved)\b/i.test(masked) &&
      !paidM;

    let startBudget = null;
    let extraFees = 0;
    let extraSub = 0;
    let divK = null;

    for (const cl of splitClauses(masked)) {
      if (PCT_OFF_RE.test(cl) || PCT_ADD_RE.test(cl)) continue;
      if (paidM && cl.includes(paidM[0])) continue;
      const clNums = extractNums(cl);
      if (clNums.length === 0) continue;

      if (
        askRemainingBudget &&
        startBudget === null &&
        /\b(?:has|had|starts?\s+with|begins?\s+with|budget|wallet|pocket|saved)\b/i.test(cl) &&
        !/\bspend|spent|buy|bought\b/i.test(cl)
      ) {
        startBudget = clNums[0];
        continue;
      }
      if (DIV_CLAUSE_RE.test(cl) && DIV_PREP_RE.test(cl)) {
        const k = clNums[clNums.length - 1];
        if (k > 0) divK = k;
        continue;
      }
      if (/\b(?:coupon|voucher|rebate|refund|discount)\b/i.test(cl)) {
        for (const n of clNums) extraSub += n;
        continue;
      }
      if (SUB_RE.test(cl) || GAVE_TO_RE.test(cl)) {
        for (const n of clNums) {
          if (askRemainingBudget) extraFees += n;
          else extraSub += n;
        }
        continue;
      }
      if (ADD_RE.test(cl)) {
        for (const n of clNums) extraFees += n;
      }
    }

    total = total + extraFees - extraSub;
    if (extraFees) trace.push(`+${cleanNumber(extraFees)}`);
    if (extraSub) trace.push(`-${cleanNumber(extraSub)}`);

    const pctRes = applyPercentSteps(total, masked, ask);
    if (pctRes.applied) {
      total = pctRes.value;
      trace.push(...pctRes.notes);
    }

    if (paidM && askChange) {
      const paid = Number(paidM[1]);
      return `Products (${trace.join(", ")}) = ${cleanNumber(total)}; change = ${paid} - ${cleanNumber(total)}\nFINAL: ${cleanNumber(paid - total)}`;
    }
    if (startBudget !== null) {
      return `Budget (${cleanNumber(startBudget)} - [${trace.join(", ")}])\nFINAL: ${cleanNumber(startBudget - total)}`;
    }
    if (divK) {
      total /= divK;
      trace.push(`/${cleanNumber(divK)}`);
    } else {
      const askDivM = ask.match(
        /\b(?:equally|evenly)\s+(?:among|between|into)\s+(?:the\s+)?(\d+(?:\.\d+)?)\b|\b(?:among|between|into)\s+(?:the\s+)?(\d+(?:\.\d+)?)\s+[a-z]+/i,
      );
      if (askDivM && Number(askDivM[1] ?? askDivM[2]) > 0) {
        total /= Number(askDivM[1] ?? askDivM[2]);
      }
    }
    return `Multi-step (${trace.join(", ")}) = ${cleanNumber(total)}\nFINAL: ${cleanNumber(total)}`;
  }

  // 5. Standalone percentage adjustment (supports discount + tax + flat fee/coupon)
  const bodyNums = extractNums(body);
  if (bodyNums.length >= 2 && (PCT_OFF_RE.test(body) || PCT_ADD_RE.test(body))) {
    const pctNums = [...body.matchAll(RE_PCT_NUMS)].map((m) => Number(m[1]));
    const base = bodyNums.find((n) => !pctNums.includes(n)) ?? bodyNums[0];
    const pctRes = applyPercentSteps(base, body, ask);
    if (pctRes.applied) {
      let ans = pctRes.value;
      // Check for extra flat fee/coupon beyond base & percentages
      let consumedBase = false;
      for (const cl of splitClauses(body)) {
        if (PCT_OFF_RE.test(cl) || PCT_ADD_RE.test(cl)) continue;
        for (const n of extractNums(cl)) {
          if (!consumedBase && n === base) {
            consumedBase = true;
            continue;
          }
          if (/\b(?:paid|pays|pay)\s+with\b/i.test(cl)) continue;
          if (/\b(?:coupon|voucher|rebate|refund|discount)\b/i.test(cl)) ans -= n;
          else if (/\b(?:shipping|delivery|handling|fee|plus|extra|tax|tip)\b/i.test(cl)) ans += n;
        }
      }
      const paidM = body.match(PAID_WITH_RE) || body.match(PAID_WITH_NO_DOLLAR_RE);
      if (paidM && /\b(?:change|back|left)\b/i.test(lowerAsk)) {
        ans = Number(paidM[1]) - ans;
      }
      return `Percent adjust (${base} ${pctRes.notes.join(" ")}) = ${cleanNumber(ans)}\nFINAL: ${cleanNumber(ans)}`;
    }
  }

  // 6. Relative entity chains ("twice/half/N times" or "N more/fewer than")
  const relMultM = body.match(
    /\b(twice|double|triple|half|three\s+times|four\s+times|(\d+(?:\.\d+)?)\s+times)\s+(?:as\s+(?:many|much)|that|the\s+number)/i,
  );
  if (relMultM && bodyNums.length >= 1) {
    const a = bodyNums[0];
    const kw = relMultM[1].toLowerCase();
    const mult =
      kw === "twice" || kw === "double"
        ? 2
        : kw === "triple" || kw.startsWith("three")
          ? 3
          : kw.startsWith("four")
            ? 4
            : kw === "half"
              ? 0.5
              : Number(relMultM[2] ?? 1);
    const b = a * mult;
    let ans = /\b(?:together|total|altogether|combined|in\s+all|both)\b/i.test(fullLower) ? a + b : b;
    if (bodyNums.length >= 2) {
      const rest = body.slice((relMultM.index ?? 0) + relMultM[0].length);
      for (const rn of extractNums(rest)) {
        if (SUB_RE.test(rest)) ans -= rn;
        else if (ADD_RE.test(rest)) ans += rn;
      }
    }
    return `Relative (${a}, ${cleanNumber(b)}) = ${cleanNumber(ans)}\nFINAL: ${cleanNumber(ans)}`;
  }

  const relDeltaM = body.match(/\b(\d+(?:\.\d+)?)\s+(?:[a-z]+\s+)?(more|fewer|less)\s+than\b/i);
  if (relDeltaM && bodyNums.length >= 2 && /\b(?:together|total|altogether|combined|in\s+all|both)\b/i.test(lowerAsk)) {
    const delta = Number(relDeltaM[1]);
    const a = bodyNums.find((n) => n !== delta) ?? bodyNums[0];
    const b = relDeltaM[2].toLowerCase() === "more" ? a + delta : a - delta;
    return `Relative delta (${a} + ${b})\nFINAL: ${cleanNumber(a + b)}`;
  }

  // 7. Explicit difference
  if (
    /\b(?:how\s+many\s+more|how\s+much\s+(?:more|less|fewer|longer|shorter|taller|heavier|lighter|older|younger|further|farther)|difference\s+between)\b/i.test(
      lowerAsk,
    ) &&
    bodyNums.length === 2 &&
    !SUB_RE.test(lowerBody)
  ) {
    return `Difference\nFINAL: ${cleanNumber(Math.abs(bodyNums[0] - bodyNums[1]))}`;
  }

  // 8. Stateful clause-by-clause ledger (with fractions & single-clause equal splits)
  let total = null;
  const trace = [];
  for (const cl of splitClauses(body)) {
    const frac = detectFraction(cl);
    const clNums = extractNums(cl);

    if (total !== null && frac !== null && !/\d/.test(cl.replace(/\d+\s*\/\s*\d+/g, ""))) {
      if (SUB_RE.test(cl) || GAVE_TO_RE.test(cl) || /\bgives?\b|\bgave\b/i.test(cl)) {
        total *= 1 - frac;
        trace.push(`*(1-${cleanNumber(frac)})`);
      } else {
        total *= frac;
        trace.push(`*${cleanNumber(frac)}`);
      }
      continue;
    }

    const isHalve = /\bhalf\b/i.test(cl) && clNums.length === 0;
    const isDouble = /\b(?:double[sd]?|twice)\b/i.test(cl) && clNums.length === 0;
    const isTriple = /\btriple[sd]?\b/i.test(cl) && clNums.length === 0;

    if (total !== null && isHalve) {
      total /= 2;
      trace.push("/2");
      continue;
    }
    if (total !== null && isDouble) {
      total *= 2;
      trace.push("*2");
      continue;
    }
    if (total !== null && isTriple) {
      total *= 3;
      trace.push("*3");
      continue;
    }
    if (clNums.length === 0) continue;

    if (total === null) {
      if (clNums.length === 2 && DIV_CLAUSE_RE.test(cl) && DIV_PREP_RE.test(cl) && clNums[1] > 0) {
        total = clNums[0] / clNums[1];
        trace.push(`${clNums[0]}/${clNums[1]}`);
        continue;
      }
      total = clNums[0];
      trace.push(`${cleanNumber(total)}`);
      for (let i = 1; i < clNums.length; i++) {
        if (/\b(?:each|per|times)\b/i.test(cl)) {
          total *= clNums[i];
          trace.push(`*${cleanNumber(clNums[i])}`);
        } else if (SUB_RE.test(cl) || GAVE_TO_RE.test(cl)) {
          total -= clNums[i];
          trace.push(`-${cleanNumber(clNums[i])}`);
        } else {
          total += clNums[i];
          trace.push(`+${cleanNumber(clNums[i])}`);
        }
      }
      continue;
    }

    if (DIV_CLAUSE_RE.test(cl) && DIV_PREP_RE.test(cl)) {
      const k = clNums[clNums.length - 1];
      if (k > 0) {
        total /= k;
        trace.push(`/${cleanNumber(k)}`);
      }
      continue;
    }

    if (/\bper\s+[a-z]+\b/i.test(cl) && clNums.length === 1 && /\b(?:pack|box|bag|group|team|row|shelf|bus|van|car|table|crate|tray)\b/i.test(cl)) {
      if (clNums[0] > 0) {
        total /= clNums[0];
        trace.push(`/${cleanNumber(clNums[0])}`);
      }
      continue;
    }

    const isSub = SUB_RE.test(cl) || GAVE_TO_RE.test(cl);
    const isAdd = ADD_RE.test(cl);
    for (const n of clNums) {
      if (
        isSub &&
        (!isAdd ||
          /\b(?:packs?|packed|sells?|sold|breaks?|broke|broken|spends?|spent|loses?|lost|eats?|ate|uses?|used|removes?|removed|donates?|gives?\s+away|gave\s+away|coupon|discount)\b/i.test(
            cl,
          ))
      ) {
        total -= n;
        trace.push(`-${cleanNumber(n)}`);
      } else {
        total += n;
        trace.push(`+${cleanNumber(n)}`);
      }
    }
  }

  if (total !== null) {
    const askSplitM = ask.match(
      /\b(?:equally|evenly)\s+(?:among|between|into)\s+(?:the\s+)?(\d+(?:\.\d+)?)\b|\b(?:among|between|into)\s+(?:the\s+)?(\d+(?:\.\d+)?)\s+[a-z]+/i,
    );
    if (askSplitM && Number(askSplitM[1] ?? askSplitM[2]) > 0) {
      total /= Number(askSplitM[1] ?? askSplitM[2]);
    }
    const askPerM = ask.match(/\b(\d+(?:\.\d+)?)\s+[a-z]+\s+(?:per|in\s+each|fit\s+in\s+(?:a|each)|hold)\b/i);
    if (askPerM && Number(askPerM[1]) > 0) {
      const k = Number(askPerM[1]);
      total = /\b(?:needed|at\s+least|required)\b/i.test(lowerAsk)
        ? Math.ceil(total / k)
        : /\b(?:full|complete|can\s+(?:he|she|they)\s+buy|at\s+most)\b/i.test(lowerAsk)
          ? Math.floor(total / k)
          : total / k;
    }
    return `Ledger (${trace.join(" ")}) = ${cleanNumber(total)}\nFINAL: ${cleanNumber(total)}`;
  }

  const nums = extractNums(q);
  if (nums.length >= 2) return `Fallback sum.\nFINAL: ${cleanNumber(nums[nums.length - 1] + nums[nums.length - 2])}`;
  return `Single number fallback.\nFINAL: ${cleanNumber(nums[0] ?? 0)}`;
}

// ---------- Multihop 2-hop Bridge-Entity QA ----------

const STOPWORDS = new Set([
  "the", "and", "for", "that", "this", "with", "from", "into", "onto", "upon",
  "what", "which", "who", "whom", "whose", "where", "when", "why", "how",
  "was", "were", "are", "been", "being", "has", "have", "had", "does", "did",
  "will", "would", "could", "should", "can", "may", "might", "not", "only",
  "also", "very", "just", "most", "more", "some", "such", "than", "then",
  "there", "their", "they", "them", "his", "her", "its", "our", "your",
  "about", "after", "before", "over", "under", "between", "through", "during",
  "without", "within", "along", "against", "across", "behind", "around",
  "made", "home", "named", "called", "known", "used", "part", "type", "kind",
]);

const SKIP_SINGLE_CAP = new Set([
  "In", "On", "At", "What", "Which", "Who", "Where", "When", "How", "Why", "Whose",
  "The", "A", "An", "Is", "Was", "Are", "Were", "Did", "Does", "Do",
  "He", "She", "It", "They", "His", "Her", "Its", "Their", "There", "This", "That",
  "If", "After", "Before", "During", "From", "Into", "Through", "Under",
  "Dr", "Prof", "Mr", "Mrs", "Ms", "Sir",
]);

const META_WH_NOUNS = new Set([
  "year", "date", "month", "day", "time", "decade", "century",
  "city", "country", "state", "province", "region", "town", "village", "continent", "place", "location",
  "material", "substance", "kind", "type", "sort", "name", "title", "number", "amount", "value",
  "is", "was", "are", "were", "did", "does", "do", "has", "have", "had", "can", "will", "would",
  "favorite", "primary", "main", "official", "native", "national", "first", "last", "second", "best",
  "original", "current", "former", "largest", "smallest", "tallest", "longest", "oldest", "newest",
  "color", "colour", "language", "currency", "instrument", "sport", "dish", "food", "drink", "beverage",
  "genre", "style", "profession", "occupation", "nationality", "nickname", "motto", "symbol", "mascot",
  "emblem", "breed", "species", "planet", "element", "mineral", "degree", "major", "role", "position",
  "winner", "creator", "founder", "author", "writer", "director", "architect", "composer", "inventor",
  "painter", "discoverer", "president", "ceo", "leader", "spouse", "parent", "partner", "member",
  "headquarters", "capital", "population", "height", "length", "depth", "weight", "age", "area",
]);

const RE_HONORIFIC =
  /^(?:dr|prof|mr|mrs|ms|sir|lord|lady|king|queen|prince|princess|saint|st|gen|col|capt|sen|rep)\.?\s+/i;
const RE_TRAILING_PAREN = /\s*\([^)]*\)\s*$/;
const RE_QUOTED = /["“'‘]([A-Z][^"”'’]{1,40})["”'’]/g;
const RE_PROPER =
  /\b(?:(?:Dr|Prof|Mr|Mrs|Ms|Sir|St)\.?\s+)?([A-Z][a-zA-Z0-9'-]+(?:\s+(?:of|the|de|la|van|von)?\s*[A-Z][a-zA-Z0-9'-]+)*)\b/g;
const RE_YEARS = /\b(?:1[0-9]{3}|20[0-9]{2})\b/g;
const RE_TOK_SPLIT = /[^a-z0-9]+/;
const RE_STEM_SUFFIX =
  /(?:ation|ition|ment|ness|ship|able|ible|ance|ence|ator|eter|iter|ers?|ors?|ing|ied|ies|ed|es|s)$/;
const RE_SENT_SPLIT_QA = /(?<=[.!?])\s+(?=[A-Z0-9"'])/;

const RE_QA_YEAR = /\b(?:(?:what|which|in\s+what|in\s+which)\s+year|when\s+(?:was|were|did)|birth\s+year|founding\s+year|release\s+year)\b/i;
const RE_QA_NUM = /\b(?:how\s+many|how\s+tall|how\s+long|how\s+deep|how\s+high|how\s+old|how\s+far|what\s+(?:is|was)\s+the\s+(?:population|height|length|depth|distance|age|area|weight|elevation|speed|capacity|number))\b/i;
const RE_QA_MAT = /\b(?:material|substance|made\s+of|made\s+from|composed\s+of|constructed\s+of|built\s+(?:of|from|with)|crafted\s+(?:of|from))\b/i;
const RE_QA_COUNTRY = /\b(?:which|what)\s+country\b/i;
const RE_QA_CITY = /\b(?:which|what)\s+(?:city|town|municipality)\b/i;
const RE_QA_LOC = /\b(?:headquarter|located|situated|based|home\s+to|originat|native\s+to|indigenous\s+to|where\s+(?:is|was|are|were)|in\s+what\s+(?:city|country|state|province|region|town|continent|island|place))\b/i;
const RE_QA_CAP = /\bcapital\b/i;
const RE_QA_ATTR = /\b(?:instrument|favorite|official|national|currency|language|color|colour|genre|sport|dish|nickname|motto|famous|known|flavor|theme|specialty)\b/i;
const RE_QA_PERSON = /\b(?:who\b|creator|founder|author|writer|director|architect|composer|painter|sculptor|inventor|discoverer|winner|champion|recipient|president|ceo|leader|coach|captain|spouse|wife|husband|mother|father|parent|son|daughter|brother|sister|partner|mentor)\b/i;

const RE_MAT_1 = /\b(?:made|composed|constructed|built|crafted|forged|carved|woven|cast)\s+(?:primarily\s+|mainly\s+|mostly\s+)?(?:of|from|out\s+of|with|using)\s+([^.,;]+)/i;
const RE_MAT_2 = /\bconsists?\s+(?:primarily\s+|mainly\s+|mostly\s+)?of\s+([^.,;]+)/i;
const RE_MAT_3 = /\buses?\s+(?:a|an|the)?\s*([a-z][a-z\s-]{2,30}?)(?:\s+(?:roof|wall|frame|facade|floor|exterior|surface|structure|base|cover|coating|shell))?\b[.,;]/i;

const RE_LOC_PAIR =
  /\b(?:headquartered|located|situated|based|found|born|died|built|opened|held|hosted|set|filmed|established|operates?|stands?|lies?|originated|resides?|lives?|headquarters?\s+(?:is|are))\s+(?:in|at)\s+(?:(?:1[0-9]{3}|20[0-9]{2})\s+in\s+)?(?:the\s+)?([A-Z][a-zA-Z\s'-]+?),\s*([A-Z][a-zA-Z\s'-]+?)(?=[.;,]|$|\s+(?:and|which|where|with|for)\b)/;
const RE_LOC_1 =
  /\b(?:headquartered|located|situated|based|found|born|died|built|opened|held|hosted|set|filmed|established|operates?|stands?|lies?|originated|resides?|lives?|native|indigenous|headquarters?\s+(?:is|are))\s+(?:in|at|to)\s+(?:(?:1[0-9]{3}|20[0-9]{2})\s+in\s+)?(?:the\s+)?(?:(?:city|town|country|region|state|province|heart)\s+of\s+)?(?:(?:northern|southern|eastern|western|central)\s+)?([A-Z][^.,;]+)/;
const RE_LOC_2 =
  /\b(?:is|was)\s+(?:a|an|the)\s+[a-z\s-]{2,25}?\s+in\s+(?:the\s+)?(?:(?:northern|southern|eastern|western|central)\s+)?([A-Z][^.,;]+)/;

const RE_DATE =
  /\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+(?:1[0-9]{3}|20[0-9]{2})\b|\b\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+(?:1[0-9]{3}|20[0-9]{2})\b/i;
const RE_YEAR_VERB =
  /\b(?:born|founded|created|built|opened|released|published|died|established|formed|written|directed|awarded|won|launched|discovered|invented|completed|started|ended|elected|graduated)\s+(?:in|on)\s+[^.,;]*?\b((?:1[0-9]{3}|20[0-9]{2}))\b/i;
const RE_YEAR_IN = /\b(?:in|during|since)\s+(?:[A-Z][a-z]+\s+)?((?:1[0-9]{3}|20[0-9]{2}))\b/;
const RE_YEAR_ANY = /\b((?:1[0-9]{3}|20[0-9]{2}))\b/;

const GEN_ATTR_PATTERNS = [
  /\b(?:known|nicknamed|called|named|titled|billed|referred\s+to)\s+as\s+(?:the\s+|a\s+|an\s+)?([^.,;]{1,40})/i,
  /\b(?:famous|known|renowned|celebrated)\s+for\s+(?:its|his|her|their|the)?\s*([^.,;]{1,40})/i,
  /\b(?:specializes?|focuses?)\s+(?:in|on)\s+(?:the\s+|a\s+|an\s+)?([^.,;]{1,40})/i,
  /\b(?:official|national|primary|main|native|local)\s+(?:language|currency|religion|dish|food|sport|instrument|flower|animal|bird|tree|color|colour)\s+(?:is|was)\s+(?:the\s+|a\s+|an\s+)?([^.,;]{1,40})/i,
  /\b(?:speaks?|spoken|uses?|plays?|serves?|features?|writes?\s+in|written\s+in|runs?\s+on|powered\s+by|painted\s+with)\s+(?:the\s+|a\s+|an\s+)?([a-zA-Z0-9'-]+(?:\s+[a-zA-Z0-9'-]+){0,2})(?=[.,;]|$|\s+(?:and|in|at|on|for|with|as|to|which|who|that)\b)/i,
];
const RE_GEN_ATTR_GATE =
  /\b(?:language|currency|instrument|sport|dish|food|drink|color|colour|fuel|energy|power|medium|software|system|tool|weapon|vehicle|device)\b/i;

const RE_BY_PERSON =
  /\b(?:by|to)\s+(?:(?:Dr|Prof|Mr|Mrs|Ms|Sir|architect|author|director|composer|painter|poet|novelist|scientist|artist|inventor|discoverer)\.?\s+){0,2}([A-Z][a-zA-Z'-]+(?:\s+[A-Z][a-zA-Z'-]+)+)/;
const RE_ROLE_PERSON =
  /\b(?:president|ceo|leader|chair|director|head|mayor|governor|king|queen|prince|princess|spouse|wife|husband|mother|father|son|daughter|brother|sister|founder|creator|author|architect|composer|winner|coach|captain)\s+(?:of\s+[^.,;]+?\s+)?(?:is|was)\s+(?:(?:Dr|Prof|Mr|Mrs|Ms|Sir)\.?\s+)?([A-Z][a-zA-Z'-]+(?:\s+[A-Z][a-zA-Z'-]+)*)/i;
const RE_ACT_PERSON =
  /^([A-Z][a-zA-Z'-]+(?:\s+[A-Z][a-zA-Z'-]+)+)\s+(?:founded|created|wrote|directed|composed|painted|invented|discovered|won|designed|built)\b/;
const RE_COPULA = /\b(?:is|was|are|were)\s+(?:the\s+|a\s+|an\s+)?([^.,;]{1,40})/;

const RE_P2_MAT_HINT = /\b(?:made|composed|constructed|built|crafted|consists?)\s+(?:[a-z]+\s+)?(?:of|from|with|using)\b/i;
const RE_P2_LOC_HINT = /\b(?:headquartered|located|situated|based|born|died|city\s+in|country|originated|native)\b/i;
const RE_P2_ATTR_HINT = /\b(?:lists?|as\s+(?:his|her|their|its)|favorite|official|national|speaks?|plays?|uses?|known\s+as|called|famous\s+for)\b/i;

const RE_CLEAN_LEAD = /^(?:the|a|an)\s+/i;
const RE_CLEAN_QUOTES = /^["'“”‘’]+|["'“”‘’]+$/g;
const RE_CLEAN_TAIL =
  /\s+(?:and|but|or|which|who|whom|whose|that|where|when|while|before|after|because|although|though|since|until|empties|flows|runs|using|including|featuring|during|as\s+(?:his|her|their|its|a|an|the))\b.*$/i;
const RE_CLEAN_PUNCT = /[,.;:!?]+.*$/;
const RE_CLEAN_TRAIL_YEAR = /\s+in\s+(?:1[0-9]{3}|20[0-9]{2})$/i;
const RE_CLEAN_TRAIL_PREP = /\s+(?:in|on|at|to|from|for|with|by|of)$/i;

function escapeRe(s) {
  return String(s ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsWhole(hayLower, needleLower) {
  if (!needleLower || !hayLower.includes(needleLower)) return false;
  const idx = hayLower.indexOf(needleLower);
  const end = idx + needleLower.length;
  const leftOk = idx === 0 || !/[a-z0-9]/.test(hayLower[idx - 1]);
  const rightOk = end === hayLower.length || !/[a-z0-9]/.test(hayLower[end]);
  if (leftOk && rightOk) return true;
  return new RegExp(`(?:^|[^a-z0-9])${escapeRe(needleLower)}(?:$|[^a-z0-9])`).test(hayLower);
}

function stemToken(word) {
  let w = word.toLowerCase();
  if (w.length <= 3) return w;
  if (w.startsWith("headquart")) return "headquart";
  if (w.startsWith("universit")) return "universit";
  if (w.startsWith("countr")) return "countr";
  if (w.startsWith("cit")) return "city";
  if (w === "won" || w === "winner" || w === "wins" || w === "winning") return "win";
  if (w === "born" || w === "birth") return "born";
  if (w === "wrote" || w === "written" || w === "writer" || w === "author") return "write";
  if (w === "built" || w === "builder" || w === "building") return "build";
  if (w === "spoke" || w === "spoken" || w === "speaker") return "speak";
  if (w === "directed" || w === "director") return "direct";
  if (w === "composed" || w === "composer") return "compos";
  if (w === "designed" || w === "designer") return "design";
  if (w === "invented" || w === "inventor") return "invent";
  if (w === "discovered" || w === "discoverer") return "discover";
  w = w.replace(RE_STEM_SUFFIX, "");
  return w.length >= 3 ? w : word.toLowerCase();
}

function tokenizeContent(text) {
  const parts = String(text ?? "").toLowerCase().split(RE_TOK_SPLIT);
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const w = parts[i];
    if ((w.length >= 3 || (w.length === 4 && /^\d{4}$/.test(w))) && !STOPWORDS.has(w)) {
      out.push(stemToken(w));
    }
  }
  return out;
}

function stripHonorifics(name) {
  return String(name ?? "").replace(RE_HONORIFIC, "").replace(RE_TRAILING_PAREN, "").trim();
}

function extractProperPhrases(text, dropLeadingQuestion = false) {
  let s = String(text ?? "");
  if (dropLeadingQuestion) {
    s = s.replace(/^(?:in|on|at|from|to|by|of|for|during|under)\s+(?:what|which)\s+/i, "");
    s = s.replace(/^(?:what|which|who|whom|whose|where|when|how)\s+(?:is|was|are|were|did|does|do)\s+/i, "");
  }
  const phrases = new Set();
  RE_QUOTED.lastIndex = 0;
  for (const qm of s.matchAll(RE_QUOTED)) phrases.add(qm[1].trim());
  RE_PROPER.lastIndex = 0;
  for (const m of s.matchAll(RE_PROPER)) {
    const cleaned = stripHonorifics(m[1].trim());
    if (!cleaned || cleaned.length < 2) continue;
    if (!cleaned.includes(" ") && SKIP_SINGLE_CAP.has(cleaned)) continue;
    phrases.add(cleaned);
  }
  return [...phrases];
}

function extractYears(text) {
  return [...new Set(String(text ?? "").match(RE_YEARS) ?? [])];
}

function splitQuestionClausesForQA(question) {
  const q = String(question ?? "").replace(/\?$/, "").trim();
  const innerM = q.match(
    /\b(?:where|who|which)\b.+|\b(?:of\s+the\s+(?:[a-z]+\s+){0,2}(?:founded|created|designed|written|directed|composed|painted|built|invented|discovered|won|awarded|led)|by\s+(?:architect|author|director|composer|Dr\.?|Prof\.?)?\s*[A-Z]|of\s+(?:the\s+)?\d{4}|of\s+[A-Z]).*/i,
  );
  if (innerM && innerM.index > 4) return { outer: q.slice(0, innerM.index).trim(), inner: innerM[0].trim() };
  const mid = Math.floor(q.length * 0.45);
  return { outer: q.slice(0, mid), inner: q.slice(mid) };
}

function findBridges(p1, p2, p1Phrases, p2Set, qEntitiesLower) {
  const bridges = [];
  const p1HayL = `${p1.title ?? ""} ${p1.text ?? ""}`.toLowerCase();
  const p2HayL = `${p2.title ?? ""} ${p2.text ?? ""}`.toLowerCase();

  const t2 = stripHonorifics(p2.title);
  if (t2 && t2.length >= 3 && containsWhole(p1HayL, t2.toLowerCase())) {
    const isQE = qEntitiesLower.includes(t2.toLowerCase());
    bridges.push({ entity: t2, bonus: isQE ? -4 : 8 + (t2.includes(" ") ? 3 : 0) });
  }
  const t1 = stripHonorifics(p1.title);
  if (t1 && t1.length >= 3 && containsWhole(p2HayL, t1.toLowerCase())) {
    const isQE = qEntitiesLower.includes(t1.toLowerCase());
    bridges.push({ entity: t1, bonus: isQE ? -4 : 8 + (t1.includes(" ") ? 3 : 0) });
  }

  for (const ph of p1Phrases) {
    const phL = ph.toLowerCase();
    if (!p2Set.has(phL)) continue;
    if (bridges.some((b) => b.entity.toLowerCase() === phL)) continue;
    const isQE = qEntitiesLower.some((qe) => qe === phL || qe.includes(phL));
    bridges.push({ entity: ph, bonus: isQE ? -6 : 5 + (ph.includes(" ") ? 3 : 0) });
  }

  bridges.sort((a, b) => b.bonus - a.bonus || b.entity.length - a.entity.length);
  return bridges;
}

function cleanSpan(span, preservePrep = false) {
  let s = String(span ?? "").trim().replace(RE_CLEAN_LEAD, "").replace(RE_CLEAN_QUOTES, "");
  if (!preservePrep) s = s.replace(RE_CLEAN_TAIL, "");
  return s
    .replace(RE_CLEAN_PUNCT, "")
    .replace(RE_CLEAN_TRAIL_YEAR, "")
    .replace(RE_CLEAN_TRAIL_PREP, "")
    .trim();
}

function pickBestSentence(text, outerTokens, bridge) {
  const sents = String(text ?? "").split(RE_SENT_SPLIT_QA).map((s) => s.trim()).filter(Boolean);
  if (sents.length <= 1) return text;
  const bL = (bridge ?? "").toLowerCase();
  let bestSent = sents[0];
  let bestScore = -1;
  for (const sent of sents) {
    const toks = new Set(tokenizeContent(sent));
    let score = 0;
    for (const t of outerTokens) if (toks.has(t)) score += 3;
    if (bL && sent.toLowerCase().includes(bL)) score += 1.5;
    if (score > bestScore) {
      bestScore = score;
      bestSent = sent;
    }
  }
  return bestSent;
}

function extractAttributeNouns(question) {
  const ql = question.toLowerCase().replace(/\?$/, "").trim();
  const attrs = [];
  const modM = ql.match(
    /\b(?:favorite|primary|main|official|native|national|signature|preferred)\s+([a-z][a-z-]{2,20})\b/i,
  );
  if (modM && modM[1]) attrs.push(modM[1]);
  const m1 = ql.match(
    /\b(?:what|which)\s+(?:is|was|are|were)\s+(?:the\s+)?(?:(?:favorite|primary|main|official|native|national|first|second|last|best|original|current|former|signature|famous|popular|largest|smallest|tallest|longest|oldest|youngest|highest|lowest|deepest|widest|common|preferred|chosen|chief|major|key|central|core|top|most\s+common|most\s+famous|most\s+popular)\s+)?([a-z][a-z-]{2,20})\b/i,
  );
  if (m1 && m1[1] && !STOPWORDS.has(m1[1])) attrs.push(m1[1]);
  const m2 = ql.match(/\b(?:what|which)\s+([a-z][a-z-]{2,20})\s+(?:is|was|are|were|did|does|do)\b/i);
  if (m2 && m2[1] && !STOPWORDS.has(m2[1])) attrs.push(m2[1]);
  return [...new Set(attrs)];
}

function extractSpan(question, p2, bridge, outerTokens, qEntitiesLower) {
  const ql = question.toLowerCase().replace(/\?$/, "").trim();
  const fullText = String(p2.text ?? "").trim();
  const sent = pickBestSentence(fullText, outerTokens, bridge);
  const bL = (bridge ?? "").toLowerCase();
  const isExcluded = (cand) => {
    const cL = cand.toLowerCase();
    if (!cL) return true;
    if (bL && (cL === bL || (cL.length >= 4 && bL.includes(cL)))) return true;
    return qEntitiesLower.includes(cL);
  };
  const tryTexts = sent === fullText ? [fullText] : [sent, fullText];

  // 1. Year / Date
  if (RE_QA_YEAR.test(ql)) {
    const isDate = /\bwhat\s+date\b/i.test(ql);
    for (const txt of tryTexts) {
      if (isDate) {
        const dM = txt.match(RE_DATE);
        if (dM) return dM[0].trim();
      }
      const yM = txt.match(RE_YEAR_VERB) || txt.match(RE_YEAR_IN) || txt.match(RE_YEAR_ANY);
      if (yM) return yM[1];
    }
  }

  // 2. Numeric quantity
  if (RE_QA_NUM.test(ql)) {
    for (const txt of tryTexts) {
      const allNums = [...txt.matchAll(/\b(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\b/g)].map((m) => m[1]);
      if (allNums.length > 0) {
        return allNums.find((n) => !/^(?:1[0-9]{3}|20[0-9]{2})$/.test(n)) ?? allNums[0];
      }
    }
  }

  // 3. Material
  if (RE_QA_MAT.test(ql)) {
    for (const txt of tryTexts) {
      const m = txt.match(RE_MAT_1) || txt.match(RE_MAT_2) || txt.match(RE_MAT_3);
      if (m) return cleanSpan(m[1]);
    }
  }

  // 4. Location
  const wantsCountry = RE_QA_COUNTRY.test(ql);
  const wantsCity = RE_QA_CITY.test(ql);
  if (wantsCountry || wantsCity || RE_QA_LOC.test(ql)) {
    for (const txt of tryTexts) {
      const pairM = txt.match(RE_LOC_PAIR);
      if (pairM) return wantsCountry ? cleanSpan(pairM[2]) : cleanSpan(pairM[1]);
      const locM = txt.match(RE_LOC_1) || txt.match(RE_LOC_2);
      if (locM) return cleanSpan(locM[1]);
    }
  }

  // 5. Typed "Which/What <type>" (case-sensitive proper-noun)
  const whTypeM = ql.match(/^(?:in\s+|at\s+|on\s+|by\s+|from\s+|to\s+)?(?:which|what)\s+([a-z][a-z-]{2,20})\b/i);
  if (whTypeM && whTypeM[1] && !META_WH_NOUNS.has(whTypeM[1])) {
    const typeWord = whTypeM[1];
    const typeCi = `[${typeWord[0].toUpperCase()}${typeWord[0].toLowerCase()}]${escapeRe(typeWord.slice(1))}`;
    const typeRe = new RegExp(
      `\\b([A-Z][a-zA-Z'-]+(?:\\s+(?:of|the|de|la)?\\s*[A-Z][a-zA-Z'-]+)*\\s+${typeCi}|${typeCi}\\s+[A-Z][a-zA-Z'-]+(?:\\s+[A-Z][a-zA-Z'-]+)*)\\b`,
      "g",
    );
    for (const txt of tryTexts) {
      for (const m of txt.matchAll(typeRe)) {
        let cand = cleanSpan(m[1], true);
        if (cand.toLowerCase().startsWith(`${typeWord.toLowerCase()} `) && cand[0] === cand[0].toLowerCase()) {
          cand = cand.slice(typeWord.length + 1).trim();
        }
        if (!isExcluded(cand)) return cand;
      }
      const verbM = ql.match(new RegExp(`^which\\s+${escapeRe(typeWord)}\\s+([a-z]{3,})`, "i"));
      if (verbM) {
        const subjM = txt.match(new RegExp(`^(?:The\\s+)?([A-Z][^.]{1,50}?)\\s+${escapeRe(stemToken(verbM[1]))}[a-z]*\\b`, "i"));
        if (subjM) {
          const cand = cleanSpan(subjM[1], true);
          if (!isExcluded(cand)) return cand;
        }
      }
    }
  }

  // 6. Attribute / preference / property frames
  const attrs = extractAttributeNouns(question);
  for (const txt of tryTexts) {
    for (const attr of attrs) {
      const aRe = escapeRe(attr);
      const listM = txt.match(
        new RegExp(
          `\\b(?:lists?|names?|cites?|calls?|considers?|chooses?|chose|picked|selected|regards?|describes?|uses?|used|prefers?|keeps?|holds?|designates?|recognizes?)\\s+(?:the\\s+|a\\s+|an\\s+)?([^.,;]{1,40}?)\\s+as\\s+(?:his|her|their|its|the)\\s+(?:[a-z-]+\\s+){0,3}${aRe}\\b`,
          "i",
        ),
      );
      if (listM) {
        const cand = cleanSpan(listM[1]);
        if (!isExcluded(cand)) return cand;
      }
      const copM = txt.match(
        new RegExp(
          `(?:\\b(?:his|her|their|its|the)|'s)\\s+(?:[a-z-]+\\s+){0,3}${aRe}(?:\\s+of\\s+[^.,;]{1,35}?)?\\s+(?:is|was|are|were)\\s+(?:the\\s+|a\\s+|an\\s+)?([^.,;]{1,45})`,
          "i",
        ),
      );
      if (copM) {
        const cand = cleanSpan(copM[1]);
        if (!isExcluded(cand)) return cand;
      }
      const invM = txt.match(
        new RegExp(
          `(?:^|\\.\\s+)(?:The\\s+|A\\s+|An\\s+)?([^.,;]{1,45}?)\\s+(?:is|was|are|were)\\s+(?:the\\s+|a\\s+|an\\s+)?(?:[a-z-]+\\s+){0,2}${aRe}\\s+(?:of|for|in|by|at|on|spoken|used|played|eaten|grown|produced|built|made)\\b`,
          "i",
        ),
      );
      if (invM) {
        const cand = cleanSpan(invM[1]);
        if (!isExcluded(cand)) return cand;
      }
    }
    for (let gi = 0; gi < GEN_ATTR_PATTERNS.length; gi++) {
      if (gi === 4 && !RE_GEN_ATTR_GATE.test(ql)) continue;
      const gm = txt.match(GEN_ATTR_PATTERNS[gi]);
      if (gm) {
        const cand = cleanSpan(gm[1]);
        if (!isExcluded(cand)) return cand;
      }
    }
  }

  // 7. Person
  if (RE_QA_PERSON.test(ql)) {
    for (const txt of tryTexts) {
      const m = txt.match(RE_BY_PERSON) || txt.match(RE_ROLE_PERSON) || txt.match(RE_ACT_PERSON);
      if (m) {
        const cand = stripHonorifics(cleanSpan(m[1], true));
        if (!isExcluded(cand)) return cand;
      }
    }
  }

  // 8. Generic copula
  for (const txt of tryTexts) {
    const isM = txt.match(RE_COPULA);
    if (isM) {
      const cand = cleanSpan(isM[1]);
      if (!isExcluded(cand) && cand.split(/\s+/).length <= 4) return cand;
    }
  }

  // 9. Proper noun fallback
  for (const txt of tryTexts) {
    const phrases = extractProperPhrases(txt).filter((ph) => !isExcluded(ph));
    if (phrases.length > 0) return phrases[phrases.length - 1];
  }
  return p2.title ?? "";
}

function solveMultihop(question, context) {
  const qYears = extractYears(question);
  const qEntitiesLower = extractProperPhrases(question, true).map((e) => e.toLowerCase());
  const { outer, inner } = splitQuestionClausesForQA(question);
  const qTokens = new Set(tokenizeContent(question));
  const outerTokens = new Set(tokenizeContent(outer));
  const innerTokens = new Set(tokenizeContent(inner));

  const wantsYear = RE_QA_YEAR.test(question);
  const wantsMat = RE_QA_MAT.test(question);
  const wantsLoc = RE_QA_LOC.test(question) || RE_QA_COUNTRY.test(question) || RE_QA_CITY.test(question);
  const wantsCap = RE_QA_CAP.test(question);
  const wantsAttr = RE_QA_ATTR.test(question);
  const whNounM = question.toLowerCase().match(/^(?:in\s+|at\s+|on\s+)?(?:which|what)\s+([a-z]{3,20})\b/i);
  const whNounStem = whNounM && !META_WH_NOUNS.has(whNounM[1]) ? stemToken(whNounM[1]) : null;

  // Precompute per-passage metadata once (faster on Pareto frontier)
  const meta = context.map((p) => {
    const title = String(p?.title ?? "");
    const text = String(p?.text ?? "");
    const hayL = `${title} ${text}`.toLowerCase();
    const phrases = extractProperPhrases(text);
    return {
      p,
      title,
      text,
      hayL,
      years: extractYears(hayL),
      titleYears: extractYears(title),
      hayTokSet: new Set(tokenizeContent(hayL)),
      textTokSet: new Set(tokenizeContent(text)),
      phrases,
      phraseSet: new Set(phrases.map((x) => x.toLowerCase())),
    };
  });

  let best = null;
  for (let i = 0; i < meta.length; i++) {
    const m1 = meta[i];
    let s1 = 0;
    let p1EntMatches = 0;
    for (const ent of qEntitiesLower) {
      if (containsWhole(m1.hayL, ent)) {
        s1 += 8 + (ent.includes(" ") ? 3 : 0);
        p1EntMatches += 1;
      }
    }
    if (qYears.length > 0) {
      if (qYears.some((y) => m1.years.includes(y))) s1 += 10;
      else if (m1.years.length > 0) s1 -= m1.titleYears.some((y) => !qYears.includes(y)) ? 24 : 18;
    }
    for (const t of qTokens) if (m1.hayTokSet.has(t)) s1 += innerTokens.has(t) ? 3 : 1.5;
    if (wantsCap && RE_QA_CAP.test(m1.text)) s1 += 5;

    for (let j = 0; j < meta.length; j++) {
      if (i === j) continue;
      const m2 = meta[j];
      const bridges = findBridges(m1.p, m2.p, m1.phrases, m2.phraseSet, qEntitiesLower);
      if (bridges.length === 0) continue;
      const topBridge = bridges[0];

      let s2 = 0;
      for (const t of outerTokens) if (m2.textTokSet.has(t)) s2 += 4;
      for (const t of qTokens) if (m2.textTokSet.has(t) && !outerTokens.has(t)) s2 += 1;
      if (whNounStem && m2.textTokSet.has(whNounStem)) s2 += 3;
      if (wantsYear && extractYears(m2.text).length > 0) s2 += 4;
      if (wantsMat && RE_P2_MAT_HINT.test(m2.text)) s2 += 6;
      if (wantsLoc && RE_P2_LOC_HINT.test(m2.text)) s2 += 6;
      if (wantsAttr && RE_P2_ATTR_HINT.test(m2.text)) s2 += 4;

      const totalScore = s1 + topBridge.bonus + s2 + (p1EntMatches > 0 ? 2 : 0);
      if (!best || totalScore > best.score) best = { score: totalScore, p1: m1.p, p2: m2.p, bridge: topBridge.entity };
    }
  }

  if (!best) return `No bridge pair found; fallback title.\nFINAL: ${context[0]?.title ?? ""}`;
  const ans = extractSpan(question, best.p2, best.bridge, outerTokens, qEntitiesLower);
  return `Hop1=[${best.p1.title}] --(${best.bridge})--> Hop2=[${best.p2.title}]\nFINAL: ${ans}`;
}

export function solve(item, _systemPrompt) {
  const question = String(item?.question ?? "");
  const context = Array.isArray(item?.context) ? item.context : [];
  if (item?.type === "math" || context.length === 0) return solveMath(question);
  return solveMultihop(question, context);
}

export function extractAnswer(rawText) {
  const text = String(rawText ?? "");
  const finalMatch = text.match(/^\s*FINAL:\s*(.+?)\s*$/im);
  if (finalMatch) return finalMatch[1].trim();
  const hashMatch = text.match(/####\s*(.+?)\s*$/m);
  if (hashMatch) return hashMatch[1].trim();
  return null;
}
