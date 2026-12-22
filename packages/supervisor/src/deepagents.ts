/** Native Agent Server launch and endpoints for the Deep Agents fixture. */

import fs from "node:fs";
import path from "node:path";
import { accessUrls, LOOPBACK_HOST } from "./network.js";
import { RUN_DIR } from "./paths.js";
import type { ResolvedRuntime } from "./runtimes.js";
import type { WorkerEndpoint, WorkerModelConfig } from "./types.js";

function agentConfig(runtime: ResolvedRuntime, a2a: boolean): string {
  return path.join(runtime.packagePath, a2a ? "langgraph.a2a.json" : "langgraph.json");
}

/**
 * Environment for the LangGraph Agent Server. Explicit values also override
 * any inherited DEEPAGENTS_* variables, so a shell profile cannot silently
 * switch a worker away from its recorded mode or endpoint.
 */
export function agentEnvironment(model: WorkerModelConfig | null): Record<string, string> {
  const env: Record<string, string> = {
    LANGGRAPH_CLI_NO_ANALYTICS: "1",
    LANGSMITH_TRACING: "false",
    DEEPAGENTS_PROVIDER: model?.provider ?? "fixture",
    DEEPAGENTS_BASE_URL: "",
    DEEPAGENTS_MODEL: "",
    DEEPAGENTS_API_KEY: "",
  };
  if (model !== null) {
    env.DEEPAGENTS_PROVIDER = model.provider;
    env.DEEPAGENTS_BASE_URL = model.baseUrl;
    env.DEEPAGENTS_MODEL = model.model;
    env.DEEPAGENTS_API_KEY = model.apiKey;
  }
  return env;
}

export function agentInstanceConfig(port: number, createdAt: string): string {
  return path.join(RUN_DIR, "deepagents", `${port}-${Date.parse(createdAt)}`, "langgraph.json");
}

export function prepareAgentInstance(
  runtime: ResolvedRuntime,
  port: number,
  createdAt: string,
  a2a: boolean,
): string {
  const config = agentInstanceConfig(port, createdAt);
  const cwd = path.dirname(config);
  // langgraph dev loads relative graph paths and stores its SQLite state in its cwd.
  fs.mkdirSync(cwd, { recursive: true });
  fs.copyFileSync(path.join(runtime.packagePath, "agent.py"), path.join(cwd, "agent.py"));
  fs.copyFileSync(agentConfig(runtime, a2a), config);
  return config;
}

export async function probeAgentReady(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://${LOOPBACK_HOST}:${port}/ok`, {
      signal: AbortSignal.timeout(500),
      redirect: "error",
    });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

export function agentEndpoints(
  runtime: ResolvedRuntime,
  host: string,
  port: number,
  a2a: boolean,
): WorkerEndpoint[] {
  const endpoints: WorkerEndpoint[] = accessUrls(host, port).map((entry) => ({
    ...entry,
    kind: "langgraph",
  }));
  if (!a2a) return endpoints;

  endpoints.push(...accessUrls(host, port, "/.well-known/agent-card.json").map((entry) => ({
    ...entry,
    kind: "a2a-card" as const,
  })));
  // Use the same native configuration as the server, not a second hard-coded assistant ID.
  try {
    const config = JSON.parse(fs.readFileSync(agentConfig(runtime, true), "utf8"));
    const assistantId = config.env?.DEFAULT_A2A_ASSISTANT_ID;
    if (typeof assistantId === "string" && assistantId) {
      endpoints.push(...accessUrls(host, port, `/a2a/${encodeURIComponent(assistantId)}`).map((entry) => ({
        ...entry,
        kind: "a2a-rpc" as const,
      })));
    }
  } catch {
    // The root Agent Card is still enough to discover the RPC endpoint.
  }
  return endpoints;
}
