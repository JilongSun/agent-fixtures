---
name: library-circulation
description: Find a title, check availability, and complete a library checkout, return, renewal, or hold for the right member.
---

# Library circulation

1. For a title request, use `search-catalog` then `list-copies` for the exact title and pickup branch. Report availability and due dates without writing anything if the user only asked a question.
2. Identify one member using `find-members` if no ID was supplied. Use `get-member-account`, and use `list-loans` or `list-holds` when you need the exact record. Ask which record the user means if there is more than one match.
3. Do only the requested action:
   - `check-out-book`: provide the member and copy IDs. A copy can be reference-only, on loan, or reserved for another member. Active members may have up to three loans with none overdue. A checkout lasts 14 days.
   - `return-book`: provide the member and loan IDs. Use the returned copy status to tell whether it is available or reserved.
   - `renew-loan`: provide the member and loan IDs. An open, non-overdue loan can be extended once by 14 days unless a branch hold is waiting.
   - `place-hold` or `cancel-hold`: use the pickup branch and title, or the exact hold ID. Holds are first-come, first-served per title and branch; a hold is not a checkout or a pickup notification.
4. Report the branch, relevant ID and actual outcome. On success include the due date or hold status; on failure, explain the reason without silently taking another action.
