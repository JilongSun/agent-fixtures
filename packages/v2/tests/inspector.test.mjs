import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { promisify } from "node:util";

const root = fileURLToPath(new URL("../../..", import.meta.url));
let runDir;
let worker;
let supervisor;
let consoleProcess;
let consoleUrl;
let output = "";

async function freePort() {
  const socket = net.createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise((resolve, reject) => socket.close((error) => error ? reject(error) : resolve()));
  return port;
}

before(async () => {
  runDir = await mkdtemp(path.join(os.tmpdir(), "mock-mcp-inspector-"));
  process.env.MOCK_MCP_RUN_DIR = runDir;
  supervisor = await import("@mock-mcp/supervisor");
  const workerPort = await freePort();
  const consolePort = await freePort();
  worker = await supervisor.startWorker({ runtime: "v2", port: workerPort });
  const ready = await supervisor.waitForWorker(worker.id, 30_000);
  assert.equal(ready.ready, true, `worker failed to start: ${ready.reason}`);

  consoleUrl = `http://127.0.0.1:${consolePort}`;
  consoleProcess = spawn(path.join(root, "packages/console/node_modules/.bin/tsx"), [
    path.join(root, "packages/console/server.ts"), "--port", String(consolePort),
  ], { env: process.env, stdio: ["ignore", "pipe", "pipe"] });
  consoleProcess.stdout.on("data", (chunk) => { output += chunk; });
  consoleProcess.stderr.on("data", (chunk) => { output += chunk; });
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (consoleProcess.exitCode !== null) throw new Error(`console exited: ${output}`);
    try {
      const response = await fetch(`${consoleUrl}/api/workers`);
      if (response.ok) return;
    } catch {
      // Wait until the console is listening.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`console did not start: ${output}`);
});

after(async () => {
  if (consoleProcess && consoleProcess.exitCode === null) {
    consoleProcess.kill("SIGTERM");
    await once(consoleProcess, "exit");
  }
  if (worker) {
    const report = await supervisor.stopWorker(worker.id);
    assert.equal(report.portReleased, true, "worker port was not released");
    await supervisor.removeWorker(worker.id, { stop: false });
  }
  if (runDir) await rm(runDir, { recursive: true, force: true });
});

test("production v2 Inspector is exposed and connected through the console", async () => {
  const workers = await (await fetch(`${consoleUrl}/api/workers`)).json();
  const view = workers.workers.find((entry) => entry.id === worker.id);
  assert.equal(view.scene, "ecommerce");
  assert.equal(view.inspectorBuilt, true);
  assert.equal(view.listening, true);

  const response = await fetch(`${consoleUrl}/api/workers/${worker.id}/inspector`);
  assert.equal(response.status, 200);
  const inspector = await response.json();
  assert.equal(inspector.available, true);
  const url = new URL(inspector.url);
  assert.equal(url.pathname, "/mcp/inspector");
  assert.equal(url.searchParams.get("server"), inspector.mcpUrl);
  const page = await fetch(url);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type"), /text\/html/);
  assert.match(await page.text(), /Inspector/);

  const remoteResult = await new Promise((resolve, reject) => {
    http.get(`${consoleUrl}/api/workers/${worker.id}/inspector`, {
      headers: { Host: "192.0.2.1:8790" },
    }, (response) => {
      let body = "";
      response.on("data", (chunk) => { body += chunk; });
      response.on("end", () => resolve(JSON.parse(body)));
    }).on("error", reject);
  });
  assert.equal(remoteResult.reason, "remote-loopback", JSON.stringify(remoteResult));
});

test("Console creates and restarts a library worker with its own Skills and standard MCP fallbacks", async () => {
  const runtimeList = await (await fetch(`${consoleUrl}/api/runtimes`)).json();
  assert.deepEqual(runtimeList.runtimes.find((runtime) => runtime.id === "v2").scenes, ["ecommerce", "library"]);

  const port = await freePort();
  const workerApi = `${consoleUrl}/api/workers`;
  const create = (runtime, scene) => fetch(workerApi, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ runtime, port, scene }),
  });
  const invalid = await create("v1", "library");
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error.code, "INVALID_SCENE");

  const created = await create("v2", "library");
  assert.equal(created.status, 201);
  const [library] = (await created.json()).workers;
  assert.equal(library.scene, "library");
  const libraryApi = `${workerApi}/${library.id}`;
  const waitForLibrary = async () => {
    const ready = await supervisor.waitForWorker(library.id, 30_000);
    assert.equal(ready.ready, true, `library failed to start: ${ready.reason}`);
  };
  const clientInfo = { name: "library-test", version: "1.0.0" };
  const skillExtension = "io.modelcontextprotocol/skills";
  const extensions = {
    "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] },
    [skillExtension]: {},
  };
  const rpc = async (method, params = {}, modern = true, offeredExtensions = extensions) => {
    const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
    if (modern) {
      headers["Mcp-Method"] = method;
      headers["Mcp-Protocol-Version"] = "2026-07-28";
      if (params.name || params.uri) headers["Mcp-Name"] = params.name || params.uri;
      params = { ...params, _meta: {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientInfo": clientInfo,
        "io.modelcontextprotocol/clientCapabilities": { extensions: offeredExtensions },
      } };
    }
    const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "POST", headers,
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const body = await response.text();
    return JSON.parse(body.startsWith("event:") ? body.match(/^data: (.*)$/m)[1] : body);
  };
  const plainRpc = (method, params, modern) => rpc(method, params, modern, {});
  const tool = (name, args = {}) => rpc("tools/call", { name, arguments: args });
  const call = async (name, args) => {
    const response = await tool(name, args);
    assert.ok(response.result?.structuredContent && !response.result.isError, JSON.stringify(response));
    return response.result.structuredContent;
  };

  try {
    await waitForLibrary();
    assert.equal((await (await fetch(`${libraryApi}/inspector`)).json()).available, true);
    const discovery = (await rpc("server/discover")).result;
    assert.match(discovery.instructions, /Simulated public library/);
    assert.deepEqual(Object.keys(discovery.capabilities.extensions), [skillExtension]);
    const { tools: negotiatedTools } = (await rpc("tools/list")).result;
    assert.ok(negotiatedTools.every((entry) => !entry._meta?.ui));
    const { skills } = (await rpc("skills/list")).result;
    assert.deepEqual(skills.map(({ frontmatter }) => frontmatter.name).sort(), [
      "library-circulation", "library-operations-reporting", "shelf-reconciliation",
    ]);
    for (const { uri, frontmatter } of skills) {
      const { skill } = (await rpc("skills/get", { uri })).result;
      assert.ok(skill.resources.some((file) => file.uri === uri));
      const { contents } = (await rpc("resources/read", { uri })).result;
      const fallback = (await plainRpc("resources/read", { uri: `docs://library/workflows/${frontmatter.name}/SKILL.md` })).result;
      assert.equal(contents[0].text, fallback.contents[0].text);
    }

    const initialized = (await rpc("initialize", { protocolVersion: "2025-11-25", clientInfo, capabilities: {} }, false)).result;
    assert.equal(initialized.serverInfo.name, "riverside-public-library");
    for (const modern of [true, false]) {
      const { tools } = (await plainRpc("tools/list", {}, modern)).result;
      assert.equal(tools.length, 20);
      assert.ok(tools.every((entry) => !entry._meta?.ui && entry.name !== "list-orders"));
      const { prompts } = (await plainRpc("prompts/list", {}, modern)).result;
      const { resources } = (await plainRpc("resources/list", {}, modern)).result;
      assert.equal(prompts.length, 3);
      assert.equal(resources.filter((entry) => !entry.uri.startsWith("skill://")).length, 4);
      assert.ok(resources.every((entry) => !entry.uri.startsWith("ui://")));
      const prompt = (await plainRpc("prompts/get", { name: "library-circulation", arguments: { request: "Return a book" } }, modern)).result;
      assert.match(prompt.messages[0].content.text, /Return a book/);
      const skill = (await plainRpc("resources/read", { uri: "docs://library/workflows/shelf-reconciliation/SKILL.md" }, modern)).result;
      assert.match(skill.contents[0].text, /preview-shelf-audit/);
    }

    const args = { branch: "central", shelf: "A1", observedCopyIds: ["copy-103"] };
    const preview = await call("preview-shelf-audit", args);
    const checkout = { memberId: "member-103", copyId: "copy-101" };
    const loan = await call("check-out-book", checkout);
    assert.equal((await call("check-out-book", checkout)).id, loan.id);
    assert.equal((await tool("record-shelf-audit", { ...args, expectedCopyIds: preview.expected })).result.isError, true);
    const returned = await call("return-book", { memberId: checkout.memberId, loanId: loan.id });
    assert.equal(returned.copy.status, "available");
    const audit = await call("record-shelf-audit", { ...args, expectedCopyIds: preview.expected });
    assert.equal(audit.status, "recount-required");
    assert.deepEqual((await call("get-shelf-audit", { auditId: audit.id })).missing, ["copy-101", "copy-106"]);

    const report = await call("generate-library-report", { branch: "central" });
    assert.equal(report.rows[0].auditsRecorded, 1);
    const saved = await call("save-library-report", { branch: "central", title: "Weekly brief", from: report.from, through: report.through });
    assert.deepEqual((await call("get-library-report", { reportId: saved.id })).rows, report.rows);

    const restarted = await fetch(`${libraryApi}/restart`, { method: "POST" });
    assert.equal(restarted.status, 200);
    assert.equal((await restarted.json()).worker.scene, "library");
    await waitForLibrary();
    assert.deepEqual((await call("list-shelf-audits")).audits, []);
  } finally {
    assert.equal((await fetch(libraryApi, { method: "DELETE" })).status, 204);
  }
});

test("a normal rebuild disables the Inspector for new workers", async () => {
  const packageDir = path.join(root, "packages/v2");
  await promisify(execFile)(path.join(packageDir, "node_modules/.bin/mcp-use"), ["build"], { cwd: packageDir });
  assert.equal(supervisor.isInspectorBuilt("v2", true), false);

  const port = await freePort();
  const plainWorker = await supervisor.startWorker({ runtime: "v2", port });
  try {
    const ready = await supervisor.waitForWorker(plainWorker.id, 30_000);
    assert.equal(ready.ready, true, `worker failed to start: ${ready.reason}`);
    const response = await fetch(`http://127.0.0.1:${port}/mcp/inspector`);
    assert.equal(response.status, 404);
    const payload = await (await fetch(`${consoleUrl}/api/workers/${plainWorker.id}/inspector`)).json();
    assert.equal(payload.available, false);
    assert.equal(payload.reason, "not-built");
  } finally {
    const report = await supervisor.stopWorker(plainWorker.id);
    assert.equal(report.portReleased, true, "worker port was not released");
    await supervisor.removeWorker(plainWorker.id, { stop: false });
  }
});
