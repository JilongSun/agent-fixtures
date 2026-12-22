import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import { once } from "node:events";
import { after, before, test } from "node:test";

let child;
let endpoint;
let output = "";
let requestId = 0;

const clientMeta = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "mock-mcp-test", version: "1.0.0" },
  "io.modelcontextprotocol/clientCapabilities": {
    extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } },
  },
};

async function rpc(method, params = {}, modern = true, capabilities = clientMeta["io.modelcontextprotocol/clientCapabilities"]) {
  const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
  if (modern) {
    headers["Mcp-Method"] = method;
    headers["Mcp-Protocol-Version"] = "2026-07-28";
    if (params.name || params.uri) headers["Mcp-Name"] = params.name || params.uri;
  }
  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: ++requestId, method, params: modern ? { ...params, _meta: { ...clientMeta, "io.modelcontextprotocol/clientCapabilities": capabilities } } : params }),
  });
  const body = await response.text();
  const payload = body.startsWith("event:") ? body.match(/^data: (.*)$/m)?.[1] : body;
  assert.ok(payload, `missing RPC response: ${body}`);
  const parsed = JSON.parse(payload);
  assert.equal(response.status, 200, JSON.stringify(parsed));
  assert.equal(parsed.error, undefined, JSON.stringify(parsed.error));
  return parsed.result;
}

before(async () => {
  const socket = net.createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise((resolve, reject) => socket.close((error) => error ? reject(error) : resolve()));
  endpoint = `http://127.0.0.1:${port}/mcp`;
  child = spawn("./node_modules/.bin/mcp-use", ["start", "--port", String(port)], {
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), MCP_URL: `http://127.0.0.1:${port}` },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`server exited: ${output}`);
    try {
      await rpc("server/discover");
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error(`server did not become ready: ${output}`);
});

after(async () => {
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  await once(child, "exit");
});

test("modern and legacy protocol discovery and primitives", async () => {
  const discovery = await rpc("server/discover");
  assert.ok(discovery.supportedVersions.includes("2026-07-28"));
  const legacy = await rpc("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "legacy-test", version: "1.0.0" },
  }, false);
  assert.equal(legacy.protocolVersion, "2025-11-25");
  assert.match(legacy.instructions, /Hudson Office Supply.*simulated/);
  for (const modern of [true, false]) {
    const tools = await rpc("tools/list", {}, modern);
    assert.equal(tools.tools.length, 21);
    const resource = await rpc("resources/read", { uri: "data://poi-types" }, modern);
    assert.equal(resource.contents[0].mimeType, "application/json");
    assert.equal(JSON.parse(resource.contents[0].text).types.length, 7);
    const prompt = await rpc("prompts/get", { name: "explore-locations", arguments: { area: "NYC" } }, modern);
    assert.match(prompt.messages[0].content.text, /NYC/);
    const product = await rpc("tools/call", { name: "get-product-details", arguments: { productId: "p-001" } }, modern);
    assert.equal(product.structuredContent.id, "p-001");
    const app = tools.tools.find((entry) => entry.name === "manage-orders");
    const appResource = await rpc("resources/read", { uri: app._meta.ui.resourceUri }, modern);
    assert.match(appResource.contents[0].mimeType, /^text\/html/);
  }
});

test("modern client input flows resume with validated responses", async () => {
  const capabilities = { elicitation: { form: {} }, sampling: {}, roots: {} };
  const cases = [
    { name: "request-approval", args: { action: "deploy" }, key: "approval", method: "elicitation/create", response: { action: "accept", content: { approved: true, reason: "OK" } }, verify: (data) => assert.equal(data.approved, true) },
    { name: "collect-feedback", args: { topic: "search" }, key: "feedback", method: "elicitation/create", response: { action: "accept", content: { rating: 5, comment: "good" } }, verify: (data) => assert.equal(data.rating, 5) },
    { name: "list-roots", args: {}, key: "roots", method: "roots/list", response: { roots: [{ uri: "file:///test", name: "test" }] }, verify: (data) => assert.equal(data.roots[0].uri, "file:///test") },
    { name: "summarize-text", args: { text: "A sufficiently long test input" }, key: "summary", method: "sampling/createMessage", response: { role: "assistant", content: { type: "text", text: "Summary" }, model: "test" }, verify: (data) => assert.equal(data.summary, "Summary") },
  ];
  for (const entry of cases) {
    const request = { name: entry.name, arguments: entry.args };
    const pending = await rpc("tools/call", request, true, capabilities);
    assert.equal(pending.resultType, "input_required", entry.name);
    assert.equal(pending.inputRequests[entry.key].method, entry.method);
    const done = await rpc("tools/call", { ...request, inputResponses: { [entry.key]: entry.response } }, true, capabilities);
    entry.verify(done.structuredContent);
  }

  const approval = { name: "request-approval", arguments: { action: "deploy" } };
  const declined = await rpc("tools/call", { ...approval, inputResponses: { approval: { action: "decline" } } }, true, capabilities);
  assert.equal(declined.structuredContent.approved, false);
  const invalid = await rpc("tools/call", { ...approval, inputResponses: { approval: { action: "accept", content: { approved: "yes" } } } }, true, capabilities);
  assert.equal(invalid.resultType, "input_required");
  assert.equal(invalid.inputRequests.approval.method, "elicitation/create");

  const feedback = await rpc("tools/call", { name: "collect-feedback", arguments: { topic: "search" }, inputResponses: { feedback: { action: "cancel" } } }, true, capabilities);
  assert.equal(feedback.isError, true);
});

test("view resources and interactive order mutation and undo", async () => {
  const tools = (await rpc("tools/list")).tools;
  for (const name of ["search-users", "list-orders", "get-location-info", "manage-orders"]) {
    const tool = tools.find((entry) => entry.name === name);
    const uri = tool._meta.ui.resourceUri;
    const resource = await rpc("resources/read", { uri });
    assert.match(resource.contents[0].mimeType, /^text\/html/);
    assert.match(resource.contents[0].text, /<html/i);
  }
  const initial = await rpc("tools/call", { name: "manage-orders", arguments: { filterStatus: "processing" } });
  const order = initial.structuredContent.orders[0];
  const status = "shipped";
  const product = { warehouse: order.warehouse, productId: order.items[0].productId };
  const beforeStock = await call("get-product-details", product);
  const record = await call("open-order-case", { orderId: order.id, action: "cancel", reason: "Ordered twice" });
  const resume = await askForApproval(record.id);
  const update = await rpc("tools/call", { name: "apply-order-action", arguments: { action: "update-status", orderId: order.id, status, visibleIds: [order.id] } });
  assert.equal(update.structuredContent.orders[0].status, status);
  assert.ok(update.structuredContent.orders[0].shippedAt);
  assert.equal((await resume({ action: "accept", content: { approved: true } })).isError, true);
  const superseded = await call("list-operations-cases", { orderId: order.id });
  assert.equal(superseded.cases[0].status, "superseded");
  assert.equal((await call("get-product-details", product)).stock, beforeStock.stock - order.items[0].quantity);
  const undo = await rpc("tools/call", { name: "apply-order-action", arguments: { action: "undo", visibleIds: [order.id] } });
  assert.equal(undo.structuredContent.orders[0].status, order.status);
  assert.equal(undo.structuredContent.orders[0].shippedAt, order.shippedAt);
  assert.deepEqual(await call("get-product-details", product), beforeStock);
});

async function call(name, args) {
  const result = await rpc("tools/call", { name, arguments: args });
  assert.ok(result.structuredContent, JSON.stringify(result.content));
  return result.structuredContent;
}

async function expectError(name, args) {
  const result = await rpc("tools/call", { name, arguments: args });
  assert.equal(result.isError, true, JSON.stringify(result));
}

async function askForApproval(caseId) {
  const capabilities = { elicitation: { form: {} } };
  const request = { name: "request-approval", arguments: { caseId } };
  const pending = await rpc("tools/call", request, true, capabilities);
  assert.equal(pending.resultType, "input_required");
  assert.ok(pending.inputRequests.approval.params.message.includes(caseId));
  assert.ok(pending.requestState);
  return (approval, target = caseId) => rpc("tools/call", {
    ...request, arguments: { caseId: target }, requestState: pending.requestState, inputResponses: { approval },
  }, true, capabilities);
}

test("discovery introduces the simulation and serves the three skills and their resources", async () => {
  const extension = "io.modelcontextprotocol/skills";
  const caps = { extensions: { [extension]: {} } };
  const discovery = await rpc("server/discover", {}, true, caps);
  assert.ok(discovery.capabilities.extensions[extension]);
  assert.match(discovery.instructions, /Hudson Office Supply.*simulated/);
  const { skills } = await rpc("skills/list", {}, true, caps);
  assert.deepEqual(skills.map((skill) => skill.frontmatter.name).sort(), [
    "inventory-reconciliation", "operations-reporting", "order-exception-handling",
  ]);
  for (const { uri, frontmatter } of skills) {
    const { skill } = await rpc("skills/get", { uri }, true, caps);
    assert.ok(skill.resources.some((file) => file.uri === uri));
    if (frontmatter.name === "operations-reporting") {
      assert.ok(skill.resources.some((file) => file.uri.endsWith("/templates/weekly-brief.md")));
    }
    for (const file of skill.resources) {
      const { contents } = await rpc("resources/read", { uri: file.uri }, true, caps);
      assert.ok(contents[0].text.length > 0);
    }
  }
  const knowledge = await call("search-knowledge", { query: "", category: "operations" });
  assert.equal(knowledge.total, 4);
  for (const article of knowledge.results) {
    const { contents } = await rpc("resources/read", { uri: `docs://${article.id}` });
    assert.ok(contents[0].text.includes(article.content));
  }
});

test("inventory cases use the observed site and counts, with independent recount and correction paths", async () => {
  const warehouse = "manhattan-dc";
  const scan = { warehouse, batchSize: 1 };
  const { discrepancies } = await call("audit-warehouse-inventory", scan);
  const chair = discrepancies.find((item) => item.productId === "p-002");
  const minor = discrepancies.find((item) => item.resolution === "recount");
  const fields = ({ productId, systemStock, countedStock }) => ({ warehouse, productId, systemStock, countedStock });
  await expectError("open-inventory-case", { ...fields(chair), countedStock: 0 });
  const recount = await call("open-inventory-case", fields(minor));
  assert.equal(recount.status, "open");
  assert.equal(recount.id, (await call("open-inventory-case", fields(minor))).id);
  await expectError("request-approval", { caseId: recount.id });
  const adjustment = await call("open-inventory-case", fields(chair));
  const other = await call("open-inventory-case", { ...fields(chair), warehouse: "brooklyn-dc" });
  const submit = await askForApproval(adjustment.id);
  const yes = { action: "accept", content: { approved: true } };
  assert.equal((await submit(yes, other.id)).isError, true);
  const decision = await submit(yes);
  assert.equal(decision.structuredContent.case.status, "completed");
  assert.equal((await submit(yes)).isError, true);
  assert.equal((await call("get-product-details", { warehouse, productId: chair.productId })).stock, chair.countedStock);
  const after = await call("audit-warehouse-inventory", scan);
  assert.ok(!after.discrepancies.some((item) => item.productId === chair.productId));
  assert.ok(after.discrepancies.some((item) => item.productId === minor.productId));
  const single = await call("audit-warehouse-inventory", { ...scan, productId: chair.productId });
  assert.equal(single.skusAudited, 1);
  assert.equal(single.matched, 1);
  assert.deepEqual(single.discrepancies, []);
  await expectError("audit-warehouse-inventory", { ...scan, productId: chair.productId, category: "Electronics" });
  const decline = await askForApproval(other.id);
  assert.equal((await decline({ action: "decline" })).structuredContent.case.status, "declined");
  assert.equal((await call("get-product-details", { warehouse: other.warehouse, productId: chair.productId })).stock, chair.systemStock);
});

test("customer care distinguishes cancellation, intercept and return, without bypassing approval", async () => {
  const reason = "Duplicate purchase";
  for (const [orderId, action, status] of [["ord-1001", "return", "delivered"], ["ord-1002", "intercept", "shipped"]]) {
    await expectError("open-order-case", { orderId, action: "cancel", reason });
    const review = await call("open-order-case", { orderId, action, reason });
    assert.equal(review.status, "open");
    assert.equal((await call("list-orders", { orderId })).orders[0].status, status);
  }
  const orderId = "ord-1004";
  const args = { orderId, action: "cancel", reason };
  const [first, retry] = await Promise.all([call("open-order-case", args), call("open-order-case", args)]);
  assert.equal(first.id, retry.id);
  const pending = await call("request-approval", { caseId: first.id });
  assert.equal(pending.case.status, "pending_approval");
  await expectError("apply-order-action", { action: "update-status", orderId, status: "cancelled" });
  const submit = await askForApproval(first.id);
  const no = await submit({ action: "accept", content: { approved: false, reason: "Keep the order" } });
  assert.equal(no.structuredContent.case.status, "declined");
  assert.equal((await call("list-orders", { orderId })).orders[0].status, "pending");
  const requests = await call("list-operations-cases", { orderId });
  assert.equal(requests.cases[0].decisionReason, "Keep the order");
});

test("approved cancellation releases reservations and changes the operations brief saved for the lead", async () => {
  const orderId = "ord-1010";
  const report = { reportType: "operations", dateRange: "7d" };
  const before = await call("generate-report", report);
  assert.ok(before.orderIds.includes(orderId));
  assert.ok(before.unshippedOrderIds.includes(orderId));
  assert.ok(!before.cancelledOrderIds.includes(orderId));
  const [order] = (await call("list-orders", { orderId })).orders;
  const product = { warehouse: order.warehouse, productId: order.items[0].productId };
  const inventory = await call("get-product-details", product);
  const record = await call("open-order-case", { orderId, action: "cancel", reason: "Wrong model" });
  const submit = await askForApproval(record.id);
  const decision = await submit({ action: "accept", content: { approved: true } });
  assert.equal(decision.structuredContent.case.status, "completed");
  assert.equal((await call("list-orders", { orderId })).orders[0].status, "cancelled");
  const after = await call("get-product-details", product);
  assert.equal(after.stock, inventory.stock);
  assert.equal(after.availableStock, inventory.availableStock + order.items[0].quantity);
  await expectError("open-order-case", { orderId, action: "cancel", reason: "Retry" });
  const brief = await call("generate-report", report);
  assert.equal(brief.metrics.cancelled, before.metrics.cancelled + 1);
  assert.equal(brief.metrics.unshipped, before.metrics.unshipped - 1);
  assert.ok(!brief.unshippedOrderIds.includes(orderId));
  assert.ok(brief.cancelledOrderIds.includes(orderId));
  assert.equal(brief.metrics.bookedSalesUSD, Number((before.metrics.bookedSalesUSD - order.total).toFixed(2)));
  const [lead] = (await call("search-users", { query: "Operations" })).results;
  const input = { title: "Weekly review", type: "report", content: brief.summary, recipientId: lead.id };
  const saved = await call("create-document", input);
  const document = await call("get-document", { documentId: saved.id });
  assert.equal(document.content, input.content);
  assert.equal(document.recipientId, lead.id);
  const next = await call("create-document", { ...input, title: "Follow-up" });
  assert.notEqual(next.id, saved.id);
});
