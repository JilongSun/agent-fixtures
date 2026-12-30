/** Riverside Public Library: each process owns an independent, in-memory fixture. */

export const BRANCH_IDS = ["central", "riverside"] as const;
type BranchId = (typeof BRANCH_IDS)[number];

export const branches = [
  { id: "central", name: "Central Library", hours: "Mon–Sat 10:00–18:00" },
  { id: "riverside", name: "Riverside Branch", hours: "Tue–Sat 11:00–17:00" },
];

export const books = [
  { id: "book-101", title: "The Quiet Atlas", author: "Maya Chen", subject: "Travel" },
  { id: "book-102", title: "A Garden Under Glass", author: "Iris Moreno", subject: "Gardening" },
  { id: "book-103", title: "Small Rivers, Long Journeys", author: "Samir Patel", subject: "Nature" },
  { id: "book-104", title: "Stories from the Night Bus", author: "Ana Reed", subject: "Fiction" },
  { id: "book-105", title: "Field Guide to City Birds", author: "Leah Park", subject: "Nature" },
  { id: "book-106", title: "Making Room for History", author: "Noah Okafor", subject: "History" },
];

export const members = [
  { id: "member-101", name: "Robin Ellis", status: "active" },
  { id: "member-102", name: "Avery Solis", status: "active" },
  { id: "member-103", name: "Morgan Li", status: "active" },
  { id: "member-104", name: "Jules Brooks", status: "suspended" },
];

interface Copy {
  id: string;
  bookId: string;
  branch: BranchId;
  shelf: string;
  referenceOnly?: boolean;
}

export const copies: Copy[] = [
  { id: "copy-101", bookId: "book-101", branch: "central", shelf: "A1" },
  { id: "copy-102", bookId: "book-101", branch: "riverside", shelf: "A1" },
  { id: "copy-103", bookId: "book-102", branch: "central", shelf: "A1" },
  { id: "copy-104", bookId: "book-103", branch: "central", shelf: "A1" },
  { id: "copy-105", bookId: "book-104", branch: "central", shelf: "B1" },
  { id: "copy-106", bookId: "book-105", branch: "central", shelf: "A1", referenceOnly: true },
  { id: "copy-107", bookId: "book-102", branch: "riverside", shelf: "A1" },
  { id: "copy-108", bookId: "book-103", branch: "riverside", shelf: "A1" },
  { id: "copy-109", bookId: "book-106", branch: "riverside", shelf: "B1" },
];

interface Loan {
  id: string;
  copyId: string;
  memberId: string;
  checkedOutOn: string;
  dueOn: string;
  returnedOn: string | null;
  renewals: number;
}

interface Hold {
  id: string;
  bookId: string;
  branch: BranchId;
  memberId: string;
  placedOn: string;
  status: "waiting" | "fulfilled" | "cancelled";
}

export const LOAN_DAYS = 14;
export const LOAN_LIMIT = 3;

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function offsetDate(date: string, days: number): string {
  const value = new Date(date);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

const seedDate = today();
export const loans: Loan[] = [
  { id: "loan-1", copyId: "copy-104", memberId: "member-101", checkedOutOn: offsetDate(seedDate, -17), dueOn: offsetDate(seedDate, -3), returnedOn: null, renewals: 0 },
  { id: "loan-2", copyId: "copy-107", memberId: "member-102", checkedOutOn: offsetDate(seedDate, -4), dueOn: offsetDate(seedDate, 10), returnedOn: null, renewals: 0 },
  { id: "loan-3", copyId: "copy-105", memberId: "member-103", checkedOutOn: offsetDate(seedDate, -6), dueOn: offsetDate(seedDate, 8), returnedOn: offsetDate(seedDate, -1), renewals: 0 },
];

export const holds: Hold[] = [
  { id: "hold-1", bookId: "book-103", branch: "central", memberId: "member-103", placedOn: offsetDate(seedDate, -2), status: "waiting" },
];

export class LibraryError extends Error {}

export function requireById<T extends { id: string }>(entries: readonly T[], id: string, kind: string): T {
  const entry = entries.find((item) => item.id === id);
  if (!entry) throw new LibraryError(`Unknown ${kind}: "${id}".`);
  return entry;
}

export function activeLoan(copyId: string): Loan | undefined {
  return loans.find((loan) => loan.copyId === copyId && loan.returnedOn === null);
}

export function copyAvailability(copy: Copy) {
  const loan = activeLoan(copy.id);
  const queue = holds.filter((hold) => hold.bookId === copy.bookId && hold.branch === copy.branch && hold.status === "waiting");
  return {
    ...copy,
    status: loan ? "on-loan" : copy.referenceOnly ? "reference-only" : queue.length ? "reserved" : "available",
    dueOn: loan?.dueOn ?? null,
    waitingHolds: queue.length,
  };
}

export function memberAccount(memberId: string) {
  const member = requireById(members, memberId, "member");
  const activeLoans = loans.filter((loan) => loan.memberId === memberId && loan.returnedOn === null);
  return {
    ...member,
    activeLoans: activeLoans.map((loan) => ({ ...loan, overdue: loan.dueOn < today() })),
    waitingHolds: holds.filter((hold) => hold.memberId === memberId && hold.status === "waiting"),
    loanLimit: LOAN_LIMIT,
  };
}

function requireActiveMember(memberId: string) {
  const account = memberAccount(memberId);
  if (account.status !== "active") throw new LibraryError("This membership is suspended.");
  return account;
}

export function checkOut(memberId: string, copyId: string) {
  const copy = requireById(copies, copyId, "copy");
  const account = requireActiveMember(memberId);
  const currentLoan = activeLoan(copyId);
  if (currentLoan?.memberId === memberId) return currentLoan;
  if (currentLoan || copy.referenceOnly) throw new LibraryError("This copy cannot be borrowed.");
  if (account.activeLoans.length >= LOAN_LIMIT || account.activeLoans.some((loan) => loan.overdue)) {
    throw new LibraryError("Return overdue items or free a loan slot before borrowing.");
  }

  const firstHold = holds.find((hold) => hold.bookId === copy.bookId && hold.branch === copy.branch && hold.status === "waiting");
  if (firstHold && firstHold.memberId !== memberId) throw new LibraryError("This title is reserved for the first member in the branch queue.");
  const date = today();
  const loan: Loan = {
    id: `loan-${loans.length + 1}`, copyId, memberId,
    checkedOutOn: date, dueOn: offsetDate(date, LOAN_DAYS), returnedOn: null, renewals: 0,
  };
  loans.push(loan);
  if (firstHold) firstHold.status = "fulfilled";
  return loan;
}

export function returnLoan(memberId: string, loanId: string) {
  const loan = requireById(loans, loanId, "loan");
  if (loan.memberId !== memberId) throw new LibraryError("That loan does not belong to this member.");
  loan.returnedOn ??= today();
  const copy = requireById(copies, loan.copyId, "copy");
  return { loan, copy: copyAvailability(copy) };
}

export function renewLoan(memberId: string, loanId: string) {
  const loan = requireById(loans, loanId, "loan");
  if (loan.memberId !== memberId) throw new LibraryError("That loan does not belong to this member.");
  requireActiveMember(memberId);
  if (loan.returnedOn !== null || loan.dueOn < today()) throw new LibraryError("Only open, non-overdue loans can be renewed.");
  if (loan.renewals > 0) return loan; // Repeating an accepted request does not extend the due date again.
  const copy = requireById(copies, loan.copyId, "copy");
  if (holds.some((hold) => hold.bookId === copy.bookId && hold.branch === copy.branch && hold.status === "waiting")) {
    throw new LibraryError("A hold is waiting for this title at the lending branch.");
  }
  loan.dueOn = offsetDate(loan.dueOn, LOAN_DAYS);
  loan.renewals += 1;
  return loan;
}

export function placeHold(memberId: string, bookId: string, branch: BranchId) {
  const account = requireActiveMember(memberId);
  requireById(books, bookId, "book");
  if (!copies.some((copy) => copy.bookId === bookId && copy.branch === branch && !copy.referenceOnly)) {
    throw new LibraryError("This branch has no circulating copies of the requested title.");
  }
  const existing = account.waitingHolds.find((hold) => hold.bookId === bookId && hold.branch === branch);
  if (existing) return existing;
  const hold: Hold = { id: `hold-${holds.length + 1}`, memberId, bookId, branch, placedOn: today(), status: "waiting" };
  holds.push(hold);
  return hold;
}

export function cancelHold(memberId: string, holdId: string) {
  const hold = requireById(holds, holdId, "hold");
  if (hold.memberId !== memberId) throw new LibraryError("That hold does not belong to this member.");
  if (hold.status === "fulfilled") throw new LibraryError("A fulfilled hold cannot be cancelled.");
  hold.status = "cancelled";
  return hold;
}

export function previewAudit(branch: BranchId, shelf: string, observedCopyIds: string[]) {
  const assigned = copies.filter((copy) => copy.branch === branch && copy.shelf === shelf);
  if (assigned.length === 0) throw new LibraryError("Unknown shelf at this branch; use list-copies to find shelf IDs.");
  const onLoan = assigned.filter((copy) => activeLoan(copy.id)).map((copy) => copy.id);
  const expected = assigned.map((copy) => copy.id).filter((id) => !onLoan.includes(id));
  const observed = [...new Set(observedCopyIds)].sort();
  return {
    branch, shelf, expected, observed, onLoan,
    missing: expected.filter((id) => !observed.includes(id)),
    unexpected: observed.filter((id) => !expected.includes(id)),
  };
}

export const audits: (ReturnType<typeof previewAudit> & {
  id: string;
  recordedOn: string;
  status: "reconciled" | "recount-required";
})[] = [];

export function recordAudit(branch: BranchId, shelf: string, observedCopyIds: string[], expectedCopyIds: string[]) {
  const snapshot = previewAudit(branch, shelf, observedCopyIds);
  if (JSON.stringify([...expectedCopyIds].sort()) !== JSON.stringify([...snapshot.expected].sort())) {
    throw new LibraryError("The expected shelf contents changed. Run preview-shelf-audit again.");
  }
  const date = today();
  const latest = [...audits].reverse().find((audit) => audit.branch === branch && audit.shelf === shelf);
  if (latest?.recordedOn === date &&
    JSON.stringify(latest.expected) === JSON.stringify(snapshot.expected) &&
    JSON.stringify(latest.observed) === JSON.stringify(snapshot.observed)) return latest;
  const status = snapshot.missing.length || snapshot.unexpected.length ? "recount-required" : "reconciled";
  const audit = { ...snapshot, id: `audit-${audits.length + 1}`, recordedOn: date, status } as const;
  audits.push(audit);
  return audit;
}

export function libraryReport(branch: BranchId | undefined, from?: string, through?: string) {
  const asOf = today();
  const end = through ?? asOf;
  const start = from ?? offsetDate(end, -6);
  if (start > end || end > asOf) throw new LibraryError("Use an ordered date range ending no later than today (UTC).");

  const inPeriod = (date: string) => date >= start && date <= end;
  const rows = branches.filter((entry) => branch === undefined || entry.id === branch).map((entry) => {
    const branchCopies = copies.filter((copy) => copy.branch === entry.id);
    const branchLoans = loans.filter((loan) => branchCopies.some((copy) => copy.id === loan.copyId));
    const branchAudits = audits.filter((audit) => audit.branch === entry.id);
    const latestAudits = new Map(branchAudits.map((audit) => [audit.shelf, audit]));
    return {
      branch: entry.id,
      checkouts: branchLoans.filter((loan) => inPeriod(loan.checkedOutOn)).length,
      returns: branchLoans.filter((loan) => loan.returnedOn !== null && inPeriod(loan.returnedOn)).length,
      holdsPlaced: holds.filter((hold) => hold.branch === entry.id && inPeriod(hold.placedOn)).length,
      auditsRecorded: branchAudits.filter((audit) => inPeriod(audit.recordedOn)).length,
      currentOverdueLoans: branchLoans.filter((loan) => loan.returnedOn === null && loan.dueOn < asOf).length,
      currentWaitingHolds: holds.filter((hold) => hold.branch === entry.id && hold.status === "waiting").length,
      currentRecountShelves: [...latestAudits.values()]
        .filter((audit) => audit.status === "recount-required").map((audit) => audit.shelf),
    };
  });
  return { from: start, through: end, asOf, rows };
}

export const reports: (ReturnType<typeof libraryReport> & { id: string; title: string })[] = [];

export function saveReport(title: string, branch: BranchId | undefined, from: string, through: string) {
  const snapshot = libraryReport(branch, from, through);
  const existing = reports.find(({ id, title: savedTitle, ...saved }) =>
    savedTitle === title && JSON.stringify(saved) === JSON.stringify(snapshot));
  if (existing) return existing;
  const report = { ...snapshot, id: `report-${reports.length + 1}`, title };
  reports.push(report);
  return report;
}
