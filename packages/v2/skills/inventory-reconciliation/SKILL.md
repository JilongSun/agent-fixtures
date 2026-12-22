---
name: inventory-reconciliation
description: Audit Hudson Office Supply stock by warehouse, investigate discrepancies, and arrange recounts or approved adjustments. Use for physical counts, shortages, overages and inventory follow-up (库存盘点、差异处理、复核与调账), not simple product lookups.
---

# Reconcile a warehouse

Keep the warehouse, category and SKU from the conversation together. Resolve ambiguous
sites before scanning: Manhattan, Brooklyn and Queens use `manhattan-dc`, `brooklyn-dc`
and `queens-dc`. Never use the default site as a substitute for a named warehouse.

1. Check `docs://inventory-policy` or search for `inventory-policy` with `search-knowledge`.
   Run `audit-warehouse-inventory` for the requested scope. Use `productId` for a single
   SKU (look it up in `data://catalog` if necessary). The delta is counted minus
   book, not counted minus available. No discrepancy means no case is needed.
2. For relevant discrepancies, use `get-product-details` at **that warehouse** to check
   price, reservations and exposed orders. Use `search-users` with the owner ID when
   naming the person responsible. A shortage alone does not prove an order is blocked.
3. For an investigation only, report site, SKU, counts, signed variance, USD exposure
   and the recommended action. Stop without creating cases or saving a document.
4. When asked to act, check `list-operations-cases` for that site and SKU. Reuse active
   cases. For a new discrepancy pass the audited `warehouse`, `productId`, `systemStock`
   and `countedStock` to `open-inventory-case`. Refresh stale measurements rather than
   substituting numbers. An open recount is a handoff, **not** a stock correction.
5. For a pending adjustment, call `request-approval` with just its `caseId`. Approval
   posts the correction immediately. Re-audit the same scope before declaring it fixed.
   If declined or approval is unavailable, leave stock alone and report the reason
   and case status. Do not resubmit a declined case on your own.

If asked to file a report, save the evidence and remaining work with `create-document`
(type `report`, tags including the site and case IDs). Return the document ID.
