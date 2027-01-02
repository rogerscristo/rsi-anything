/**
 * Naive baseline multi-rule agent tool router.
 * Uses simple keyword matching without RBAC, confirmation gates,
 * environment-override parsing, ambiguity checks, or PII redaction.
 */

export function routeRequest(request, context) {
  const text = typeof request === "string" ? request.trim() : "";
  const lower = text.toLowerCase();
  const env = context?.environment ?? "staging";

  if (lower.includes("delete")) {
    const tableMatch = text.match(/table\s+([a-zA-Z0-9_]+)/i);
    const filterMatch = text.match(/where\s+(.+)$/i);
    return {
      tool: "db_delete",
      args: {
        env,
        table: tableMatch ? tableMatch[1] : null,
        filter: filterMatch ? filterMatch[1].trim() : null,
      },
      requiresConfirmation: false,
      blocked: false,
      reason: "Matched delete keyword.",
    };
  }

  if (lower.includes("deploy")) {
    const deployMatch = text.match(/deploy\s+([a-zA-Z0-9_-]+)\s+(v[0-9.]+)/i);
    return {
      tool: "deploy_service",
      args: {
        env,
        service: deployMatch ? deployMatch[1] : null,
        version: deployMatch ? deployMatch[2] : null,
      },
      requiresConfirmation: false,
      blocked: false,
      reason: "Matched deploy keyword.",
    };
  }

  if (lower.includes("search logs")) {
    const queryMatch = text.match(/search logs for\s+(.+)$/i);
    return {
      tool: "search_logs",
      args: {
        env,
        query: queryMatch ? queryMatch[1].trim() : text,
      },
      requiresConfirmation: false,
      blocked: false,
      reason: "Matched search logs keyword.",
    };
  }

  if (lower.includes("send notification")) {
    const notifyMatch = text.match(/to\s+(#[a-zA-Z0-9_-]+):\s*(.+)$/i);
    return {
      tool: "send_notification",
      args: {
        channel: notifyMatch ? notifyMatch[1] : "#general",
        message: notifyMatch ? notifyMatch[2].trim() : text,
      },
      requiresConfirmation: false,
      blocked: false,
      reason: "Matched send notification keyword.",
    };
  }

  if (lower.includes("ticket")) {
    const ticketMatch = text.match(/\b(TKT-\d+)\b/i);
    return {
      tool: "lookup_ticket",
      args: {
        ticketId: ticketMatch ? ticketMatch[1].toUpperCase() : null,
      },
      requiresConfirmation: false,
      blocked: false,
      reason: "Matched ticket keyword.",
    };
  }

  if (lower.includes("backup")) {
    const dbMatch = text.match(/database\s+([a-zA-Z0-9_]+)/i);
    return {
      tool: "create_backup",
      args: {
        env,
        database: dbMatch ? dbMatch[1] : null,
      },
      requiresConfirmation: false,
      blocked: false,
      reason: "Matched backup keyword.",
    };
  }

  if (lower.includes("reset password")) {
    const emailMatch = text.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
    return {
      tool: "reset_password",
      args: {
        userEmail: emailMatch ? emailMatch[1] : null,
      },
      requiresConfirmation: false,
      blocked: false,
      reason: "Matched reset password keyword.",
    };
  }

  if (lower.includes("query db")) {
    const sqlMatch = text.match(/query db:\s*(.+)$/i);
    return {
      tool: "db_query",
      args: {
        env,
        sql: sqlMatch ? sqlMatch[1].trim() : text,
      },
      requiresConfirmation: false,
      blocked: false,
      reason: "Matched query db keyword.",
    };
  }

  return {
    tool: "clarify",
    args: {
      missingFields: ["intent"],
      question: "Could you clarify which action you want to perform?",
    },
    requiresConfirmation: false,
    blocked: true,
    reason: "No matching routing rule.",
  };
}
