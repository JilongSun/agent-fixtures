---
name: shelf-reconciliation
description: Compare a branch shelf's physical scan with expected copies, then record results for staff follow-up.
---

# Shelf reconciliation

1. Use `list-branches` and `list-copies` to identify the exact shelf and branch. Ask for the observed copy IDs (barcodes). An empty scan means the user confirmed that the shelf is empty; never substitute catalog data for observations.
2. Call `preview-shelf-audit` with the branch, shelf and observed IDs. Copies on loan do not count as expected on the shelf. Explain missing copies, unexpected scans and checked-out exclusions separately.
3. If recording was requested, call `record-shelf-audit` with the same branch, shelf and observed IDs, plus the `expected` IDs from the preview as `expectedCopyIds`. If availability changed, re-run the preview and flag the change before recording. The audit does not move copies or mark them lost.
4. Verify via `get-shelf-audit` and report its ID. Use `list-shelf-audits` to find prior records. A discrepancy is a recount for branch staff, not confirmation of loss or an inventory adjustment.
