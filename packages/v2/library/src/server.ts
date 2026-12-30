/// <reference types="vite/client" />

import { MCPServer, text, type InferToolInput } from "mcp-use";
import { z } from "zod";
import { configureBearerAuth, legacy } from "../../src/http.js";
import circulation from "../../skills/library/library-circulation/SKILL.md?raw";
import reconciliation from "../../skills/library/shelf-reconciliation/SKILL.md?raw";
import reporting from "../../skills/library/library-operations-reporting/SKILL.md?raw";
import {
  BRANCH_IDS, LibraryError, audits, books, branches, cancelHold, checkOut,
  copies, copyAvailability, holds, libraryReport, loans, memberAccount, members,
  placeHold, previewAudit, recordAudit, renewLoan, reports, requireById,
  returnLoan, saveReport, today,
} from "./library.js";

const server = new MCPServer({
  name: "riverside-public-library",
  title: "Riverside Public Library",
  version: "1.0.0",
  legacy,
  // The build stages the shared source here because the loader requires an in-project directory.
  skills: { directory: ".mcp-use/skills" },
  instructions: "Simulated public library for circulation, shelf reconciliation and operations reporting. " +
    "Use the library-circulation, shelf-reconciliation or library-operations-reporting skill. " +
    "If Skills are unavailable, use the matching prompt or read its SKILL.md via resources/list. " +
    "Do not write records if the user only asks for information. " +
    "All data is mock and each worker resets on restart.",
});

configureBearerAuth(server);
export default server;

function tool<S extends z.ZodRawShape>(
  name: string,
  description: string,
  fields: S,
  run: (input: InferToolInput<{ schema: ReturnType<typeof z.object<S>> }>) => object,
  readOnlyHint = true,
) {
  server.tool({
    name,
    description,
    schema: z.object(fields),
    annotations: { readOnlyHint, destructiveHint: false, openWorldHint: false },
  }, async (input) => {
    try {
      const data = run(input);
      return { ...text(JSON.stringify(data)), structuredContent: data };
    } catch (error) {
      if (!(error instanceof LibraryError)) throw error;
      return { ...text(error.message), isError: true };
    }
  });
}

const branch = z.enum(BRANCH_IDS).describe("Library branch ID");
const bookId = z.string().trim().min(1).describe("Title ID from search-catalog");
const copyId = z.string().trim().min(1).describe("Copy barcode from list-copies");
const memberId = z.string().trim().min(1).describe("Member ID from find-members");
const loanId = z.string().trim().min(1).describe("Loan ID from the member account or list-loans");
const holdId = z.string().trim().min(1).describe("Hold ID from list-holds");
const shelf = z.string().trim().min(1).describe("Shelf label at the branch, e.g. A1");
const observedCopyIds = z.array(copyId).max(100).describe("Copy IDs physically scanned on this shelf; [] means a confirmed empty shelf");
const expectedCopyIds = z.array(copyId).max(100).describe("Expected copy IDs returned by preview-shelf-audit");
const from = z.iso.date().describe("First included UTC date (YYYY-MM-DD)");
const through = z.iso.date().describe("Last included UTC date (YYYY-MM-DD)");
const title = z.string().trim().min(1).max(120).describe("Title for the saved operations report");
const query = z.string().trim().max(120).optional().describe("Case-insensitive text to match; omit to show all");

tool("list-branches", "List library branches and opening hours.", {}, () => ({ branches }));

tool("search-catalog", "Find titles by ID, title, author or subject.", {
  query,
}, ({ query }) => {
  const match = query?.toLowerCase() ?? "";
  return { books: books.filter((entry) => Object.values(entry).some((value) => value.toLowerCase().includes(match))) };
});

tool("list-copies", "List barcodes, shelf locations and current lending availability.", {
  bookId: bookId.optional(), branch: branch.optional(), shelf: shelf.optional(),
}, (filter) => {
  if (filter.bookId !== undefined) requireById(books, filter.bookId, "book");
  return { copies: copies.filter((copy) =>
    (filter.bookId === undefined || copy.bookId === filter.bookId) &&
    (filter.branch === undefined || copy.branch === filter.branch) &&
    (filter.shelf === undefined || copy.shelf === filter.shelf)).map(copyAvailability) };
});

tool("find-members", "Find mock members by card ID or name.", { query }, ({ query }) => {
  const match = query?.toLowerCase() ?? "";
  return { members: members.filter((member) => [member.id, member.name].some((value) => value.toLowerCase().includes(match))) };
});

tool("get-member-account", "Read a member's active loans, overdue flags, waiting holds and loan limit.", { memberId },
  ({ memberId }) => memberAccount(memberId));

tool("list-loans", "List loans for one member, including returned and overdue loans.", {
  memberId,
  status: z.enum(["active", "overdue", "returned"]).optional().describe("Filter by loan status; omit for all loans"),
}, ({ memberId, status }) => {
  requireById(members, memberId, "member");
  const date = today();
  return { loans: loans.filter((loan) => loan.memberId === memberId).map((loan) => ({
    ...loan,
    status: loan.returnedOn !== null ? "returned" : loan.dueOn < date ? "overdue" : "active",
  })).filter((loan) => status === undefined || loan.status === status) };
});

tool("list-holds", "List a member's waiting, fulfilled and cancelled holds.", { memberId }, ({ memberId }) => {
  requireById(members, memberId, "member");
  return { holds: holds.filter((hold) => hold.memberId === memberId) };
});

tool("check-out-book", "Checkout one circulating copy, subject to the member's loan limit and the branch hold queue.", {
  memberId, copyId,
}, ({ memberId, copyId }) => checkOut(memberId, copyId), false);

tool("return-book", "Return one loan to the owning branch and report the copy's new availability.", {
  memberId, loanId,
}, ({ memberId, loanId }) => returnLoan(memberId, loanId), false);

tool("renew-loan", "Extend an eligible loan by 14 days once; does not override a waiting hold.", {
  memberId, loanId,
}, ({ memberId, loanId }) => renewLoan(memberId, loanId), false);

tool("place-hold", "Join the branch queue for a title without checking out a copy or sending a notice.", {
  memberId, bookId, branch,
}, ({ memberId, bookId, branch }) => placeHold(memberId, bookId, branch), false);

tool("cancel-hold", "Cancel one unfulfilled hold for the named member.", {
  memberId, holdId,
}, ({ memberId, holdId }) => cancelHold(memberId, holdId), false);

tool("preview-shelf-audit", "Compare physical barcodes with copies expected on a shelf, excluding loans. Does not save anything.", {
  branch, shelf, observedCopyIds,
}, ({ branch, shelf, observedCopyIds }) => previewAudit(branch, shelf, observedCopyIds));

tool("record-shelf-audit", "Record the preview for follow-up, without editing any catalog or loan records.", {
  branch, shelf, observedCopyIds, expectedCopyIds,
}, ({ branch, shelf, observedCopyIds, expectedCopyIds }) => recordAudit(branch, shelf, observedCopyIds, expectedCopyIds), false);

tool("list-shelf-audits", "List saved audits, optionally filtered by branch and shelf.", {
  branch: branch.optional(), shelf: shelf.optional(),
}, (filter) => ({ audits: audits.filter((audit) =>
  (filter.branch === undefined || audit.branch === filter.branch) &&
  (filter.shelf === undefined || audit.shelf === filter.shelf)) }));

tool("get-shelf-audit", "Read a saved shelf audit and its discrepancies.", {
  auditId: z.string().describe("Saved audit ID from record-shelf-audit or list-shelf-audits"),
}, ({ auditId }) => requireById(audits, auditId, "audit"));

tool("generate-library-report", "Preview activity in a UTC date range and a separate current backlog snapshot. Defaults to seven UTC dates ending today.", {
  branch: branch.optional(), from: from.optional(), through: through.optional(),
}, ({ branch, from, through }) => libraryReport(branch, from, through));

tool("save-library-report", "Save the current report for the specified branch and date range. Does not send it.", {
  title, branch: branch.optional(), from, through,
}, ({ title, branch, from, through }) => saveReport(title, branch, from, through), false);

tool("list-library-reports", "List saved report IDs, titles and date ranges.", {}, () => ({
  reports: reports.map(({ id, title, from, through, asOf, rows }) => ({
    id, title, from, through, asOf, branches: rows.map((row) => row.branch),
  })),
}));

tool("get-library-report", "Read one saved report snapshot by ID.", {
  reportId: z.string().describe("Saved report ID from save-library-report or list-library-reports"),
}, ({ reportId }) => requireById(reports, reportId, "report"));

for (const [name, description, skill] of [
  ["library-circulation", "Find titles and manage checkouts, returns, renewals and holds.", circulation],
  ["shelf-reconciliation", "Compare a physical shelf scan and record the discrepancies.", reconciliation],
  ["library-operations-reporting", "Prepare, verify and optionally save a library operations report.", reporting],
] as const) {
  const uri = `docs://library/workflows/${name}/SKILL.md`;
  server.resource({ uri, name, description, mimeType: "text/markdown" }, async (uri) => ({
    contents: [{ uri: uri.href, mimeType: "text/markdown", text: skill }],
  }));
  server.prompt({
    name, description,
    schema: z.object({ request: z.string().trim().max(1000).optional().describe("What the patron or library staff asked for") }),
  }, async ({ request }) => text(request ? `${skill}\n\n## User request\n\n${request}` : skill));
}

server.resource({
  name: "library-catalog",
  uri: "data://library/catalog",
  description: "Mock branches, titles and current copy availability.",
  mimeType: "application/json",
}, async (uri) => ({
  contents: [{
    uri: uri.href,
    mimeType: "application/json",
    text: JSON.stringify({ branches, books, copies: copies.map(copyAvailability) }),
  }],
}));
