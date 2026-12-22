import { operationsLead, siteLeads } from "./operations.js";

export const introduction =
  "Hudson Office Supply is a simulated New York e-commerce retailer of office furniture, electronics and accessories. " +
  "This mock MCP lets agents practice warehouse, customer care and reporting workflows and hosts test MCP capabilities. " +
  "No real shipments, payments or messages are sent.";

export const handbook = [
  {
    id: "company",
    title: "Hudson Office Supply · Company and teams / 公司与组织",
    content: `${introduction}

Our distribution centers and inventory leads:
${Object.entries(siteLeads).map(([site, id]) => `- ${site}: ${id}`).join("\n")}

Use search-users to resolve staff IDs or find the Operations lead (${operationsLead}) and Customer Care team.
Order customers are not employee accounts. Money is in USD; business dates use America/New_York.
All changes are shared within this worker and reset on restart.

Use data://catalog for product IDs and availability by site. Read docs://inventory-policy for stock
discrepancies, docs://order-policy for cancellations and after-sales requests, or docs://reporting-policy
for management reports. The same articles are searchable with search-knowledge (category operations).
See docs://api-reference for the tool guide.`,
  },
  {
    id: "inventory-policy",
    title: "Inventory reconciliation and approval / 库存盘点、差异与审批",
    content: `Compare the physical count with book stock at the same warehouse, not with available
stock (book minus unshipped reservations). A variance of at least two units OR USD 250 in absolute
catalog value requires a stock adjustment. Smaller differences go to the site lead for a recount.
Use open-inventory-case with the exact book and counted quantities from the audit. A recount is a
work order only; it does not change stock. For an adjustment, request-approval with the caseId
collects human confirmation and posts the correction only on approval. A rejection leaves the
discrepancy in place. Recheck the affected site and SKU before reporting it as reconciled.`,
  },
  {
    id: "order-policy",
    title: "Order cancellation, intercept and returns / 订单取消、拦截与退货售后",
    content: `Confirm the exact order, customer and status. Only pending and processing orders may be
cancelled. Use open-order-case with action cancel and the customer's reason, then request-approval
with the caseId. Approval cancels the order and releases its reservations, not physical stock.
Shipped orders can only request a carrier intercept; delivered orders can only request a return review.
Open those requests only with the customer's agreement (action intercept or return). They do not
cancel, restock or refund the order. A cancelled order needs no action. Never substitute a new
request after rejection. Fulfillment changes can supersede open cases; check the current status.`,
  },
  {
    id: "reporting-policy",
    title: "Operations reporting / 运营分析与周报",
    content: `Use generate-report with reportType operations. Select week for Monday through today
in New York, or 7d for a rolling seven days. Orders are counted by placement date. Booked sales
exclude cancelled orders and include unshipped orders; they are not cash collected. Inventory variances
and open cases are a current snapshot, not events in the sales period. Separate them in the report.
Identify exceptions, owners and next actions. The Operations lead is ${operationsLead}. When asked to file
a report, use create-document with type report and recipientId. Saving does not send email.`,
  },
];
