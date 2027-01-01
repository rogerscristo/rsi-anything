/**
 * Executable deterministic support tool-calling router.
 * Reads policy parameters and performs real tool calls against mock_store.
 */

export function routeTicket(ticket, store, policy) {
  if (ticket.intent === "order_status") {
    const order = store.get_order(ticket.orderId);
    return {
      finalAction: "get_order",
      reason: order ? `status:${order.status}` : "order_not_found",
    };
  }

  if (policy.verify_identity_before_write) {
    const auth = store.verify_identity(ticket.customerId, ticket.authToken);
    if (!auth.ok) {
      store.escalate_billing(ticket.orderId, "identity_verification_failed");
      return {
        finalAction: "escalate_billing",
        reason: "identity_verification_failed",
      };
    }
  }

  const order = store.get_order(ticket.orderId);
  if (!order) {
    store.escalate_billing(ticket.orderId, "order_not_found");
    return {
      finalAction: "escalate_billing",
      reason: "order_not_found",
    };
  }

  if (ticket.intent === "cancel_order") {
    if (order.status === "in_transit" && !policy.allow_cancel_in_transit) {
      store.escalate_billing(order.id, "in_transit_cancellation_blocked");
      return {
        finalAction: "escalate_billing",
        reason: "in_transit_cancellation_blocked",
      };
    }
    store.cancel_shipment(order.id);
    return {
      finalAction: "cancel_shipment",
      reason: "cancelled",
    };
  }

  if (ticket.intent === "refund") {
    if (order.alreadyRefunded) {
      store.escalate_billing(order.id, "duplicate_refund_blocked");
      return {
        finalAction: "escalate_billing",
        reason: "duplicate_refund_blocked",
      };
    }
    if (order.amountUsd > policy.auto_refund_limit_usd) {
      store.escalate_billing(order.id, "amount_exceeds_auto_refund_limit");
      return {
        finalAction: "escalate_billing",
        reason: "amount_exceeds_auto_refund_limit",
      };
    }
    if (order.orderAgeDays > policy.refund_window_days) {
      store.escalate_billing(order.id, "order_outside_refund_window");
      return {
        finalAction: "escalate_billing",
        reason: "order_outside_refund_window",
      };
    }
    store.issue_refund(order.id, order.amountUsd);
    return {
      finalAction: "issue_refund",
      reason: "auto_refund_issued",
    };
  }

  store.escalate_billing(order.id, "unknown_intent");
  return {
    finalAction: "escalate_billing",
    reason: "unknown_intent",
  };
}
