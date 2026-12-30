/** Shared types for worker records, registry state and reported status. */

import type { AccessUrl } from "./network.js";

export type WorkerStatus =
  | "running"
  | "starting"
  | "unresponsive"
  | "stopping"
  | "stopped"
  | "exited";

export type DesiredState = "running" | "stopped";

/** Reserved: which MCP protocol era a worker serves. Not wired up yet. */
export interface WorkerProtocol {
  mcpVersion: "v1" | "v2";
  legacy?: "stateless" | "reject";
}

export type ModelProvider = "openai";
export type WorkerScene = "ecommerce" | "library";

/** Model endpoint for an agent worker. The API key stays in the local registry. */
export interface WorkerModelConfig {
  provider: ModelProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface WorkerRecord {
  /** Stable id, derived from the port (`w-8760`), so restarts reuse it. */
  id: string;
  name: string;
  /** Runtime id, see `listRuntimes()`. */
  runtime: string;
  /** Business fixture loaded by an MCP runtime; null for agent workers. */
  scene: WorkerScene | null;
  port: number;
  /** Bind address: `127.0.0.1` (this machine) or `0.0.0.0` (LAN). */
  host: string;
  /** Last known OS pid; `null` when the record never spawned anything. */
  pid: number | null;
  createdAt: string;
  /** Last successful spawn; used for uptime. */
  startedAt: string | null;
  updatedAt: string;
  desiredState: DesiredState;
  /** Workers started together share a group (and its log naming convention). */
  groupId: string;
  logFile: string;
  /** Enabled capability ids; `[]` means none were enabled for this worker. */
  capabilities: string[];
  /**
   * Bearer token for the `auth` capability, generated when the worker is
   * created. `null` when no enabled capability needs a secret.
   */
  authToken: string | null;
  /** Reserved: protocol selection for this worker. */
  protocol: WorkerProtocol | null;
  /** OpenAI-compatible model endpoint; `null` uses the deterministic fixture model. */
  model: WorkerModelConfig | null;
}

export interface RegistryState {
  version: number;
  workers: WorkerRecord[];
}

export interface WorkerEndpoint extends AccessUrl {
  /** Omitted for the existing MCP URLs. */
  kind?: "langgraph" | "a2a-card" | "a2a-rpc";
}

export interface WorkerView extends WorkerRecord {
  runtimeLabel: string;
  runtimeKind: "mcp" | "agent";
  status: WorkerStatus;
  alive: boolean;
  listening: boolean;
  /** True when something else holds the port, so the worker cannot bind it. */
  portTakenByOther: boolean;
  /** Client-facing URLs; LAN entries come first for a wildcard bind. */
  urls: WorkerEndpoint[];
  /** Whether this runtime's build includes the MCP inspector. */
  inspectorBuilt: boolean;
  /** Milliseconds since the last spawn; `null` when not alive. */
  uptimeMs: number | null;
}
