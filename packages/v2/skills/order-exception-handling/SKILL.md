---
name: order-exception-handling
description: Handle a Hudson customer’s cancellation, shipment intercept or return request, including eligibility checks and follow-up (订单取消、物流拦截、退货售后). Use for one customer’s order, not aggregate sales reporting.
---

# Handle an order exception

Find the order with `list-orders` by exact `orderId` or customer. If more than one
order fits, ask which one; don't pick the first row. Preserve the ID across turns.
Check the customer, line items, warehouse and current status. Staff search is not
customer identification.

Read `docs://order-policy` or use `search-knowledge` with `order-policy`. Explain
eligibility without opening a case if the user only asked for information. Before
acting, check `list-operations-cases` by order ID for an existing request. Use
`open-order-case` with the exact ID, the agreed action and the customer's reason.
Ask for missing context rather than inventing it.

- **Pending or processing**: `cancel` requests cancellation. For a case awaiting
  approval, call `request-approval` with only its `caseId`. Acceptance executes it.
  Re-read the order and, if stock matters, use `get-product-details` for its warehouse
  to verify the reservation was released. This is not a physical stock receipt.
- **Shipped**: offer `intercept` instead. **Delivered**: offer `return` review.
  Get agreement before substituting either for cancellation. These requests open
  Customer Care cases, not guaranteed intercepts, refunds or completed returns.
- **Cancelled**: report that fact without repeating the operation.

If the status changed, re-check eligibility. If approval is unavailable, leave the
case pending. Respect a refusal; never use a widget status edit or a standalone
approval to bypass it. Report the order ID, actual status, case ID and next owner.
