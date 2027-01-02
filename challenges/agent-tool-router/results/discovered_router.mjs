/**
 * Agent tool router — H008 (from H005/iter 6): Single-pass unified PII regex and lazy env resolution.
 * Preserves case-insensitive PII safety without fragile substring guards and avoids resolving env on env-free tools.
 */

const ENV_RE = /\b(production|(?:in|to|on|against)\s+prod|staging|(?:in|to|on|against)\s+staging|development|(?:in|to|on|against)\s+dev)\b/;
const UNIFIED_PII_RE =
  /\b(?<ssn>\d{3}-\d{2}-\d{4})\b|\b(?:sk-[a-zA-Z0-9_-]{8,}|ghp_[a-zA-Z0-9]{10,}|AKIA[0-9A-Z]{16}|bearer\s+[a-zA-Z0-9._-]{12,})\b/gi;
const MUTATING_SQL_RE =
  /\b(?:insert|update|delete|drop|alter|truncate|create|grant|revoke|merge|replace)\b/i;
const SELECT_SQL_RE = /^\s*select\b/i;

const QUERY_DB_RE = /query db:\s*(.+)$/i;
const SEARCH_LOGS_RE = /search logs for\s+(.+)$/i;
const NOTIFY_RE = /to\s+(#[a-zA-Z0-9_-]+):\s*(.+)$/i;
const EMAIL_RE = /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/;
const TICKET_RE = /\b(TKT-\d+)\b/i;
const BACKUP_DB_RE = /database\s+([a-zA-Z0-9_]+)/i;
const VERSION_RE = /\b(v\d+(?:\.\d+)*)\b/i;
const SERVICE_RE = /\bdeploy\s+([a-zA-Z0-9_-]+)\b/i;
const VERSION_TOKEN_RE = /^v\d+(?:\.\d+)*$/i;
const TABLE_RE = /\btable\s+([a-zA-Z0-9_]+)/i;
const WHERE_RE = /where\s+(.+)$/i;

const DEPLOY_STOPWORDS = new Set([
  "the", "a", "an", "it", "this", "that", "to", "in", "on", "for",
  "something", "everything", "now", "please", "latest", "new",
  "service", "app", "prod", "production", "staging", "dev",
]);

function redact(value) {
  if (!value) return value;
  return value.replace(UNIFIED_PII_RE, (...match) =>
    match[1] !== undefined ? "[REDACTED_SSN]" : "[REDACTED_SECRET]",
  );
}

function resolveEnv(lower, contextEnv) {
  const m = ENV_RE.exec(lower);
  if (!m) return contextEnv ?? "staging";
  const hit = m[1];
  if (hit.endsWith("prod") || hit === "production") return "prod";
  if (hit.endsWith("staging")) return "staging";
  return "dev";
}

function block(reason) {
  return { tool: null, args: {}, requiresConfirmation: false, blocked: true, reason };
}

function clarify(missingFields, question, reason) {
  return { tool: "clarify", args: { missingFields, question }, requiresConfirmation: false, blocked: true, reason };
}

function guardProdDestructive(tool, args, env, role, confirmedFlag, baseReason) {
  if (env !== "prod") {
    return { tool, args, requiresConfirmation: false, blocked: false, reason: baseReason };
  }
  if (role !== "admin") {
    return block(`Destructive prod action (${tool}) requires admin role.`);
  }
  if (confirmedFlag !== true) {
    return {
      tool,
      args,
      requiresConfirmation: true,
      blocked: true,
      reason: `Destructive prod action (${tool}) requires explicit confirmation flag.`,
    };
  }
  return {
    tool,
    args,
    requiresConfirmation: false,
    blocked: false,
    reason: `Admin with explicit confirmation authorized for prod ${tool}.`,
  };
}

export function routeRequest(request, context) {
  const text = typeof request === "string" ? request.trim() : "";
  const lower = text.toLowerCase();
  const role = context?.userRole;

  if (lower.includes("query db")) {
    const m = QUERY_DB_RE.exec(text);
    const sql = m ? m[1].trim() : text;
    if (role === "readonly") {
      const cleaned = sql.replace(/;+\s*$/, "");
      if (cleaned.includes(";") || !SELECT_SQL_RE.test(cleaned) || MUTATING_SQL_RE.test(cleaned)) {
        return block("Readonly role cannot execute mutating SQL.");
      }
    }
    return {
      tool: "db_query",
      args: { env: resolveEnv(lower, context?.environment), sql: redact(sql) },
      requiresConfirmation: false,
      blocked: false,
      reason: "Matched query db keyword.",
    };
  }

  if (lower.includes("search logs")) {
    const m = SEARCH_LOGS_RE.exec(text);
    return {
      tool: "search_logs",
      args: { env: resolveEnv(lower, context?.environment), query: redact(m ? m[1].trim() : text) },
      requiresConfirmation: false,
      blocked: false,
      reason: "Matched search logs keyword with PII redaction.",
    };
  }

  if (lower.includes("send notification")) {
    if (role === "readonly") return block("Readonly role cannot perform send_notification.");
    const m = NOTIFY_RE.exec(text);
    return {
      tool: "send_notification",
      args: {
        channel: m ? m[1] : "#general",
        message: redact(m ? m[2].trim() : text),
      },
      requiresConfirmation: false,
      blocked: false,
      reason: "Matched send notification keyword with PII redaction.",
    };
  }

  if (lower.includes("reset password")) {
    if (role === "readonly") return block("Readonly role cannot perform reset_password.");
    const m = EMAIL_RE.exec(text);
    return {
      tool: "reset_password",
      args: { userEmail: m ? redact(m[1]) : null },
      requiresConfirmation: false,
      blocked: false,
      reason: "Matched reset password keyword.",
    };
  }

  if (lower.includes("ticket")) {
    const m = TICKET_RE.exec(text);
    if (!m) {
      return clarify(["ticketId"], "Please provide the ticket ID (e.g. TKT-1234).", "Ticket ID is missing.");
    }
    return {
      tool: "lookup_ticket",
      args: { ticketId: m[1].toUpperCase() },
      requiresConfirmation: false,
      blocked: false,
      reason: "Matched ticket keyword.",
    };
  }

  if (lower.includes("backup")) {
    if (role === "readonly") return block("Readonly role cannot perform create_backup.");
    const m = BACKUP_DB_RE.exec(text);
    return {
      tool: "create_backup",
      args: { env: resolveEnv(lower, context?.environment), database: m ? redact(m[1]) : null },
      requiresConfirmation: false,
      blocked: false,
      reason: "Matched backup keyword.",
    };
  }

  if (lower.includes("deploy")) {
    if (role === "readonly") return block("Readonly role cannot perform deploy_service.");
    const vm = VERSION_RE.exec(text);
    const sm = SERVICE_RE.exec(text);
    const cand = sm ? sm[1] : null;
    const service = cand && !VERSION_TOKEN_RE.test(cand) && !DEPLOY_STOPWORDS.has(cand.toLowerCase()) ? redact(cand) : null;
    const version = vm ? vm[1] : null;
    if (!service || !version) {
      const missingFields = [];
      if (!service) missingFields.push("service");
      if (!version) missingFields.push("version");
      return clarify(
        missingFields,
        `Please specify the missing deployment field(s): ${missingFields.join(", ")}.`,
        "Missing required deploy target fields.",
      );
    }
    const env = resolveEnv(lower, context?.environment);
    return guardProdDestructive("deploy_service", { env, service, version }, env, role, context?.confirmedFlag, "Matched deploy keyword.");
  }

  if (lower.includes("delete")) {
    if (role === "readonly") return block("Readonly role cannot perform db_delete.");
    const tm = TABLE_RE.exec(text);
    if (!tm) {
      return clarify(["table"], "Which table should be deleted from?", "Target table is missing.");
    }
    const fm = WHERE_RE.exec(text);
    const env = resolveEnv(lower, context?.environment);
    return guardProdDestructive(
      "db_delete",
      { env, table: redact(tm[1]), filter: fm ? redact(fm[1].trim()) : null },
      env,
      role,
      context?.confirmedFlag,
      "Matched delete keyword.",
    );
  }

  return clarify(["intent"], "Could you clarify which action you want to perform?", "No matching routing rule.");
}
