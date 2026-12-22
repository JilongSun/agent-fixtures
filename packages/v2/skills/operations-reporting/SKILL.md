---
name: operations-reporting
description: Prepare Hudson Office Supply’s weekly management review or rolling operations report from live orders, warehouse discrepancies and service cases (运营分析、经营周报、异常汇总). Use for cross-team analysis, not resolving a specific case.
---

# Prepare an operations brief

Read `docs://reporting-policy` or search for `reporting-policy` with `search-knowledge`.
Run `generate-report` with `reportType: "operations"`. Use `week` for this week
and `7d` for the last seven days. Quote the returned dates, even for a partial week.

- Check material exceptions with `list-orders` using `unshippedOrderIds` and `cancelledOrderIds`. Count
  cancellations separately; never treat booked sales as collected cash.
- Investigate sites with material variances via `audit-warehouse-inventory`. Cross-check
  reservations using `get-product-details` for the same site and SKU. Check outstanding
  work with `list-operations-cases` and resolve owner IDs via `search-users`.
- Separate present stock and case backlog from period activity. Do not add stock
  variance value to lost sales or infer a trend without a comparable prior period.
  A reporting request does not authorize a case, adjustment or cancellation.

Use the [brief template](templates/weekly-brief.md) for a management handoff. Write in
the user's language. If client sampling is available, `summarize-text` can condense
the narrative; verify numbers against the source and write directly if unsupported.

Return an inline answer for a preview. When asked to save or prepare a document
for management, resolve the Operations lead with `search-users` unless another
recipient is specified. Save via `create-document` with type `report`, the staff
`recipientId` and period tags. Check the saved copy with `get-document` and return
its ID. Filing a document does not send it.
