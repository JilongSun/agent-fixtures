import { mockOrders as seedOrders, mockProducts, mockUsers, type MockProduct, type MockUser } from "@mock-mcp/shared";
import { z } from "zod";

export const WAREHOUSES = ["manhattan-dc", "brooklyn-dc", "queens-dc"] as const;
type Warehouse = (typeof WAREHOUSES)[number];

export const siteLeads = {
  "manhattan-dc": "u-014",
  "brooklyn-dc": "u-015",
  "queens-dc": "u-016",
};
export const operationsLead = "u-013";
const serviceLead = "u-017";

function employee(id: string, name: string, department: string): MockUser {
  return {
    id, name, department, role: "admin", avatar: "👤", joinedAt: "2023-05-01",
    email: name.toLowerCase().replace(" ", ".") + "@hudson.example",
  };
}

export const staff = [
  ...mockUsers,
  employee(operationsLead, "Morgan Reed", "Operations"),
  employee(siteLeads["manhattan-dc"], "Jordan Lee", "Warehouse · manhattan-dc"),
  employee(siteLeads["brooklyn-dc"], "Sam Rivera", "Warehouse · brooklyn-dc"),
  employee(siteLeads["queens-dc"], "Taylor Park", "Warehouse · queens-dc"),
  employee(serviceLead, "Alex Ross", "Customer Care"),
];

const newYorkDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
export const today = () => newYorkDate.format(new Date());

function daysBefore(date: string, days: number) {
  const day = new Date(date);
  day.setUTCDate(day.getUTCDate() - days);
  return day.toISOString().slice(0, 10);
}

// Rebase the sample orders once at worker startup so "this week" works year-round.
// Each tuple is the assigned site and the age of the order in calendar days.
const fulfillment: Record<string, [Warehouse, number]> = {
  "ord-1001": ["queens-dc", 18],
  "ord-1002": ["brooklyn-dc", 4],
  "ord-1003": ["manhattan-dc", 1],
  "ord-1004": ["manhattan-dc", 0],
  "ord-1005": ["brooklyn-dc", 12],
  "ord-1006": ["queens-dc", 3],
  "ord-1007": ["manhattan-dc", 2],
  "ord-1008": ["manhattan-dc", 6],
  "ord-1009": ["queens-dc", 2],
  "ord-1010": ["queens-dc", 0],
  "ord-1011": ["brooklyn-dc", 1],
  "ord-1012": ["brooklyn-dc", 5],
};
const seedDate = today();
export const orders = seedOrders.map((order) => {
  const [warehouse, age] = fulfillment[order.id];
  return {
    ...order, warehouse, placedAt: daysBefore(seedDate, age),
    shippedAt: order.shippedAt ? daysBefore(seedDate, age - 1) : null,
  };
});
type Order = (typeof orders)[number];

// The same opening book balance at each site, but independent physical counts.
// Keep the original audit's deterministic discrepancies across worker restarts.
function openingStock(warehouse: Warehouse, product: MockProduct) {
  let hash = 2166136261;
  const seed = `${warehouse}:${product.id}`;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  const noise = hash >>> 0;
  const drift = noise % 5 === 0 ? ((noise >>> 3) % 7) - 3 || 1 : 0;
  return { systemStock: product.stock, countedStock: Math.max(0, product.stock + drift) };
}

const inventory = new Map(WAREHOUSES.map((warehouse) => [
  warehouse, new Map(mockProducts.map((product) => [product.id, openingStock(warehouse, product)])),
]));

function stockAt(warehouse: Warehouse, productId: string) {
  // Both keys come from the validated site and product catalog.
  return inventory.get(warehouse)!.get(productId)!;
}

function reservesStock(order: Order) {
  return order.status === "pending" || order.status === "processing";
}

export function productDetails(warehouse: Warehouse, product: MockProduct) {
  const { systemStock: stock } = stockAt(warehouse, product.id);
  const reservations = orders
    .filter((order) => order.warehouse === warehouse && reservesStock(order))
    .flatMap((order) => order.items.filter((item) => item.productId === product.id)
      .map((item) => ({ orderId: order.id, quantity: item.quantity })));
  const reservedStock = reservations.reduce((sum, item) => sum + item.quantity, 0);
  return { ...product, warehouse, stock, reservedStock, availableStock: stock - reservedStock, reservations };
}

export function auditItem(warehouse: Warehouse, product: MockProduct) {
  const { systemStock, countedStock } = stockAt(warehouse, product.id);
  const delta = countedStock - systemStock;
  if (!delta) return null;
  const valueUSD = Math.abs(delta) * Math.round(product.price * 100) / 100;
  const resolution = Math.abs(delta) >= 2 || valueUSD >= 250 ? "adjustment" : "recount";
  return {
    productId: product.id, name: product.name, systemStock, countedStock, delta, valueUSD,
    resolution, ownerId: siteLeads[warehouse],
  } as const;
}

export const caseSchema = z.object({
  id: z.string(),
  kind: z.enum(["adjustment", "recount", "cancel", "intercept", "return"]),
  status: z.enum(["open", "pending_approval", "completed", "declined", "superseded"]),
  warehouse: z.enum(WAREHOUSES),
  ownerId: z.string(),
  reason: z.string(),
  createdAt: z.string(),
  orderId: z.string().optional(),
  productId: z.string().optional(),
  systemStock: z.number().optional(),
  countedStock: z.number().optional(),
  decisionReason: z.string().optional(),
});
type OperationsCase = z.infer<typeof caseSchema>;
export const cases: OperationsCase[] = [];

function active(record: OperationsCase) {
  return record.status === "pending_approval" || record.status === "open";
}

function openCase(fields: Omit<OperationsCase, "id" | "createdAt">) {
  const id = `case-${String(cases.length + 1).padStart(3, "0")}`;
  const record = { ...fields, id, createdAt: new Date().toISOString() };
  cases.push(record);
  return record;
}

export function openInventoryCase(warehouse: Warehouse, product: MockProduct, systemStock: number, countedStock: number) {
  const item = auditItem(warehouse, product);
  if (!item || item.systemStock !== systemStock || item.countedStock !== countedStock) {
    return "No matching discrepancy. Re-audit this warehouse before opening a case.";
  }
  const existing = cases.find((entry) => active(entry) && entry.warehouse === warehouse && entry.productId === product.id);
  return existing ?? openCase({
    kind: item.resolution, warehouse, productId: product.id, systemStock, countedStock,
    status: item.resolution === "adjustment" ? "pending_approval" : "open",
    ownerId: item.ownerId,
    reason: `${product.name}: book ${systemStock}, counted ${countedStock} (USD ${item.valueUSD.toFixed(2)} variance).`,
  });
}

export function openOrderCase(order: Order, action: "cancel" | "intercept" | "return", reason: string) {
  if (order.status === "cancelled") return "Order already cancelled. Do not submit a second cancellation.";
  const allowed = reservesStock(order) ? "cancel" : order.status === "shipped" ? "intercept" : "return";
  if (action !== allowed) return `Order ${order.id} is ${order.status}. Only '${allowed}' is available.`;
  const existing = cases.find((entry) => active(entry) && entry.orderId === order.id);
  return existing ?? openCase({
    kind: action, orderId: order.id, warehouse: order.warehouse, reason,
    status: action === "cancel" ? "pending_approval" : "open",
    ownerId: serviceLead,
  });
}

// Advancing a shipment and undoing that move must affect both sides of the count.
// Invalidate outstanding requests instead of applying them to a changed order/SKU.
export function changeFulfillment(order: Order, status: Order["status"], shippedAt: string | null) {
  const shipmentDelta = Number(order.shippedAt !== null) - Number(shippedAt !== null);
  for (const record of cases) {
    if (!active(record)) continue;
    const stockChanged = shipmentDelta !== 0 && order.warehouse === record.warehouse &&
      order.items.some((item) => item.productId === record.productId);
    if (record.orderId === order.id || stockChanged) record.status = "superseded";
  }
  for (const item of order.items) {
    const stock = stockAt(order.warehouse, item.productId);
    stock.systemStock += item.quantity * shipmentDelta;
    stock.countedStock += item.quantity * shipmentDelta;
  }
  order.status = status;
  order.shippedAt = shippedAt;
}

export function decideCase(record: OperationsCase, approved: boolean, reason: string) {
  if (record.status !== "pending_approval") return "This case is not awaiting approval.";
  if (!approved) {
    record.status = "declined";
  } else if (record.kind === "cancel" && record.orderId) {
    const order = orders.find((entry) => entry.id === record.orderId);
    if (!order || !reservesStock(order)) return "Order can no longer be cancelled.";
    order.status = "cancelled";
    record.status = "completed";
  } else if (record.kind === "adjustment" && record.productId) {
    const stock = stockAt(record.warehouse, record.productId);
    if (stock.systemStock !== record.systemStock || stock.countedStock !== record.countedStock) {
      return "Stock changed; re-audit before adjusting.";
    }
    stock.systemStock = stock.countedStock;
    record.status = "completed";
  } else {
    return "This case cannot be resolved by approval.";
  }
  record.decisionReason = reason;
  return record;
}

export function operationsReport(range: "week" | "7d" | "30d" | "90d" | "1y") {
  const endDate = today();
  const days = { week: (new Date(endDate).getUTCDay() + 6) % 7 + 1, "7d": 7, "30d": 30, "90d": 90, "1y": 365 };
  const startDate = daysBefore(endDate, days[range] - 1);
  const periodOrders = orders.filter((order) => order.placedAt >= startDate && order.placedAt <= endDate);
  const booked = periodOrders.filter((order) => order.status !== "cancelled");
  const unshippedOrderIds = booked.filter(reservesStock).map((order) => order.id);
  const cancelledOrderIds = periodOrders.filter((order) => order.status === "cancelled").map((order) => order.id);
  const cents = booked.reduce((sum, order) => sum + Math.round(order.total * 100), 0);
  const sites = WAREHOUSES.map((warehouse) => {
    const variances = mockProducts.map((product) => auditItem(warehouse, product)).filter((item) => item !== null);
    return {
      warehouse, discrepancies: variances.length,
      major: variances.filter((item) => item.resolution === "adjustment").length,
      openCases: cases.filter((entry) => entry.warehouse === warehouse && active(entry)).map((entry) => entry.id),
    };
  });
  return {
    startDate, endDate, orderIds: periodOrders.map((order) => order.id), unshippedOrderIds, cancelledOrderIds, sites,
    metrics: {
      orders: periodOrders.length, cancelled: cancelledOrderIds.length, unshipped: unshippedOrderIds.length,
      bookedSalesUSD: cents / 100, avgOrderValue: booked.length ? Math.round(cents / booked.length) / 100 : 0,
      currentDiscrepancies: sites.reduce((sum, site) => sum + site.discrepancies, 0),
      openCases: cases.filter(active).length,
    },
  };
}
