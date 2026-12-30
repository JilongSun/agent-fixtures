---
name: library-operations-reporting
description: Prepare and optionally save a branch or system-wide library operations report for an inclusive date range.
---

# Library operations reporting

1. Determine the branch and dates. Use `list-branches` when the branch is ambiguous. Unless dates were specified, use the seven UTC dates ending today; for a named calendar week, pass explicit start and end dates (ending no later than today).
2. Run `generate-library-report`. Report checkouts, returns, holds placed and shelf audits recorded during the range. Label current overdue loans, waiting holds and shelves needing a recount as a separate as-of snapshot.
3. Highlight branch follow-ups without inventing totals, attributing causes or exposing individual members. The fixture does not send mail.
4. Only if asked to save, call `save-library-report` with a title, the same branch filter and the exact dates returned by the preview. The saved result reflects data at save time; report changes if it differs from the preview. Verify via `get-library-report` and return its ID. Use `list-library-reports` to find saved snapshots.
