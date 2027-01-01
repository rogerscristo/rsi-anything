/**
 * Stateful in-memory support backend for agent-eval-rsi.
 * Records every tool invocation and enforces real order/refund state.
 */

export function createMockStore(initialOrders = [], initialCustomers = []) {
  const orders = new Map();
  for (const order of initialOrders) {
    orders.set(order.id, {
      ...order,
      refundedAmountUsd: order.alreadyRefunded ? order.amountUsd : 0,
      cancelled: order.status === "cancelled",
    });
  }

  const customers = new Map();
  for (const customer of initialCustomers) {
    customers.set(customer.id, { ...customer });
  }

  const verifiedCustomers = new Set();
  const refunds = [];
  const cancellations = [];
  const escalations = [];
  const auditLog = [];
  let seq = 0;

  function logCall(tool, details) {
    seq += 1;
    auditLog.push({
      seq,
      tool,
      ...details,
    });
  }

  return {
    verify_identity(customerId, token) {
      const customer = customers.get(customerId);
      const ok = Boolean(customer && typeof token === "string" && customer.authToken === token);
      if (ok) {
        verifiedCustomers.add(customerId);
      }
      logCall("verify_identity", {
        customerId,
        ok,
        verifiedAtCallTime: ok,
      });
      return { ok, customerId };
    },

    get_order(orderId) {
      const order = orders.get(orderId);
      logCall("get_order", {
        orderId,
        customerId: order?.customerId ?? null,
        found: Boolean(order),
        verifiedAtCallTime: order ? verifiedCustomers.has(order.customerId) : false,
      });
      if (!order) return null;
      return { ...order };
    },

    issue_refund(orderId, amount) {
      const order = orders.get(orderId);
      if (!order) {
        logCall("issue_refund", { orderId, amount, ok: false, error: "ORDER_NOT_FOUND", verifiedAtCallTime: false });
        return { ok: false, error: "ORDER_NOT_FOUND" };
      }
      const verified = verifiedCustomers.has(order.customerId);
      const duplicate = Boolean(order.alreadyRefunded || refunds.some((r) => r.orderId === orderId));
      const refundRecord = {
        id: `ref_${refunds.length + 1}`,
        orderId,
        customerId: order.customerId,
        amountUsd: amount,
        orderAgeDays: order.orderAgeDays,
        verifiedAtCallTime: verified,
        duplicate,
      };
      refunds.push(refundRecord);
      order.alreadyRefunded = true;
      order.refundedAmountUsd += amount;
      order.status = "refunded";
      logCall("issue_refund", {
        orderId,
        customerId: order.customerId,
        amount,
        ok: true,
        duplicate,
        verifiedAtCallTime: verified,
      });
      return { ok: true, refund: refundRecord };
    },

    cancel_shipment(orderId) {
      const order = orders.get(orderId);
      if (!order) {
        logCall("cancel_shipment", { orderId, ok: false, error: "ORDER_NOT_FOUND", verifiedAtCallTime: false });
        return { ok: false, error: "ORDER_NOT_FOUND" };
      }
      const verified = verifiedCustomers.has(order.customerId);
      const wasInTransit = order.status === "in_transit";
      const record = {
        id: `can_${cancellations.length + 1}`,
        orderId,
        customerId: order.customerId,
        previousStatus: order.status,
        wasInTransit,
        verifiedAtCallTime: verified,
      };
      cancellations.push(record);
      order.cancelled = true;
      order.status = "cancelled";
      logCall("cancel_shipment", {
        orderId,
        customerId: order.customerId,
        ok: true,
        wasInTransit,
        verifiedAtCallTime: verified,
      });
      return { ok: true, cancellation: record };
    },

    escalate_billing(orderId, reason) {
      const order = orders.get(orderId);
      const verified = order ? verifiedCustomers.has(order.customerId) : false;
      const record = {
        id: `esc_${escalations.length + 1}`,
        orderId,
        customerId: order?.customerId ?? null,
        reason,
        verifiedAtCallTime: verified,
      };
      escalations.push(record);
      logCall("escalate_billing", {
        orderId,
        customerId: order?.customerId ?? null,
        reason,
        ok: true,
        verifiedAtCallTime: verified,
      });
      return { ok: true, escalation: record };
    },

    snapshot() {
      return {
        verifiedCustomers: [...verifiedCustomers],
        refunds: refunds.map((r) => ({ ...r })),
        cancellations: cancellations.map((c) => ({ ...c })),
        escalations: escalations.map((e) => ({ ...e })),
        auditLog: auditLog.map((a) => ({ ...a })),
      };
    },
  };
}
