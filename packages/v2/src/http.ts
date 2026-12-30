import { timingSafeEqual } from "node:crypto";
import { env } from "node:process";
import type { MCPServer } from "mcp-use";

// Read through node:process so worker-specific settings survive bundling.
export const legacy = env.MCP_LEGACY === "reject" ? "reject" : "stateless";

export function configureBearerAuth(server: MCPServer): void {
  const token = env.MCP_AUTH_TOKEN?.trim();
  if (!token) return;
  const expected = Buffer.from(`Bearer ${token}`);

  // Protect the MCP endpoint, not the inspector or static assets. This is not OAuth.
  server.use("/mcp", async (context, next) => {
    const presented = Buffer.from(context.req.header("authorization") ?? "");
    if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) {
      return context.body(null, 401, {
        "WWW-Authenticate": 'Bearer realm="mock-mcp", error="invalid_token"',
      });
    }
    await next();
  });
}
