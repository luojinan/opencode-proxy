import { describe, test, expect, beforeAll, afterAll, mock } from "bun:test";
import type { Server } from "bun";

const UPSTREAM_PORT = 18555;

// Mock config before any server/proxy imports
mock.module("../config", () => ({
  config: {
    proxyPort: 0, // auto-assign
    upstreamPort: UPSTREAM_PORT,
    get upstreamBase() {
      return `http://127.0.0.1:${this.upstreamPort}`;
    },
    healthCheckInterval: 500,
    healthCheckTimeout: 15_000,
    opencodeBin: "opencode",
  },
}));

// Suppress logger output in tests
mock.module("../logger", () => ({
  logger: {
    info: () => {},
    error: () => {},
  },
}));

import { startServer, stopServer } from "../server";

let mockUpstream: Server;
let proxyServer: Server;
let proxyBase: string;

beforeAll(() => {
  // Start a mock upstream server that echoes request details for catch-all
  mockUpstream = Bun.serve({
    port: UPSTREAM_PORT,
    routes: {
      "/global/event": {
        GET: () =>
          new Response("data: hello\n\n", {
            headers: { "Content-Type": "text/event-stream" },
          }),
      },
      "/global/health": {
        GET: () => Response.json({ healthy: true, version: "1.0.0" }),
      },
      "/project": {
        GET: () =>
          Response.json([
            { id: "1", name: "Project 1", path: "/path/to/project1" },
            { id: "2", name: "Project 2", path: "/path/to/project2" },
          ]),
      },
      "/project/current": {
        GET: () =>
          Response.json({
            id: "1",
            name: "Current Project",
            path: "/path/to/current",
          }),
      },
    },
    // Catch-all: echo back request metadata for verification
    async fetch(req) {
      const url = new URL(req.url);
      let body: unknown = null;
      const contentType = req.headers.get("Content-Type") || "";
      if (contentType.includes("application/json") && req.body) {
        try {
          body = await req.json();
        } catch {
          body = null;
        }
      }
      return Response.json({
        path: url.pathname,
        search: url.search,
        method: req.method,
        body,
        headers: {
          authorization: req.headers.get("Authorization"),
          "content-type": req.headers.get("Content-Type"),
          "x-custom": req.headers.get("X-Custom"),
        },
      });
    },
  });

  proxyServer = startServer();
  proxyBase = `http://localhost:${proxyServer.port}`;
});

afterAll(() => {
  stopServer();
  mockUpstream?.stop();
});

// ─── Existing tests ────────────────────────────────────────────────

describe("server integration", () => {
  test("GET /api/global/health returns 200 with upstream response", async () => {
    const res = await fetch(`${proxyBase}/api/global/health`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.healthy).toBe(true);
    expect(json.version).toBe("1.0.0");
  });

  test("GET /api/* proxies to upstream", async () => {
    const res = await fetch(`${proxyBase}/api/v1/models`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/v1/models");
  });

  test("GET /api/* preserves query parameters", async () => {
    const res = await fetch(`${proxyBase}/api/search?q=test`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.search).toBe("?q=test");
  });

  test("GET /api/global/event routes to SSE proxy", async () => {
    const res = await fetch(`${proxyBase}/api/global/event`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/event-stream");
    const body = await res.text();
    expect(body).toContain("data: hello");
  });

  test("GET /unknown returns 404", async () => {
    const res = await fetch(`${proxyBase}/unknown`);
    expect(res.status).toBe(404);
  });

  test("POST /api/data proxies method correctly", async () => {
    const res = await fetch(`${proxyBase}/api/data`, {
      method: "POST",
      body: JSON.stringify({ key: "value" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
  });

  test("GET /api/projects returns project list", async () => {
    const res = await fetch(`${proxyBase}/api/projects`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(Array.isArray(json)).toBe(true);
    expect(json.length).toBe(2);
    expect(json[0].name).toBe("Project 1");
  });

  test("GET /api/projects/current returns current project", async () => {
    const res = await fetch(`${proxyBase}/api/projects/current`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.name).toBe("Current Project");
    expect(json.path).toBe("/path/to/current");
  });
});

// ─── HTTP method proxy tests ───────────────────────────────────────

describe("HTTP method pass-through", () => {
  test("PATCH /api/* proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/config`, {
      method: "PATCH",
      body: JSON.stringify({ theme: "dark" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("PATCH");
    expect(json.path).toBe("/config");
  });

  test("DELETE /api/* proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/session/abc-123`, {
      method: "DELETE",
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("DELETE");
    expect(json.path).toBe("/session/abc-123");
  });

  test("PUT /api/* proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/auth/provider-1`, {
      method: "PUT",
      body: JSON.stringify({ token: "abc" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("PUT");
    expect(json.path).toBe("/auth/provider-1");
  });
});

// ─── OpenCode API endpoint pass-through tests ──────────────────────

describe("OpenCode API endpoint pass-through", () => {
  // ── Global API ──

  test("GET /api/global/health proxies to /global/health", async () => {
    const res = await fetch(`${proxyBase}/api/global/health`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.healthy).toBe(true);
  });

  test("GET /api/global/event proxies SSE from /global/event", async () => {
    const res = await fetch(`${proxyBase}/api/global/event`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/event-stream");
  });

  // ── Project API ──

  test("GET /api/project proxies to /project", async () => {
    // This goes through catch-all since /api/projects is a special route
    const res = await fetch(`${proxyBase}/api/project`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(Array.isArray(json)).toBe(true);
  });

  test("GET /api/project/current proxies to /project/current", async () => {
    const res = await fetch(`${proxyBase}/api/project/current`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.id).toBe("1");
  });

  // ── Path and VCS API ──

  test("GET /api/path proxies to /path", async () => {
    const res = await fetch(`${proxyBase}/api/path`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/path");
  });

  test("GET /api/vcs proxies to /vcs", async () => {
    const res = await fetch(`${proxyBase}/api/vcs`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/vcs");
  });

  // ── Instance API ──

  test("POST /api/instance/dispose proxies to /instance/dispose", async () => {
    const res = await fetch(`${proxyBase}/api/instance/dispose`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/instance/dispose");
  });

  // ── Config API ──

  test("GET /api/config proxies to /config", async () => {
    const res = await fetch(`${proxyBase}/api/config`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/config");
  });

  test("PATCH /api/config proxies to /config with body", async () => {
    const body = { theme: "dark" };
    const res = await fetch(`${proxyBase}/api/config`, {
      method: "PATCH",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("PATCH");
    expect(json.path).toBe("/config");
    expect(json.body).toEqual(body);
  });

  test("GET /api/config/providers proxies to /config/providers", async () => {
    const res = await fetch(`${proxyBase}/api/config/providers`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/config/providers");
  });

  // ── Provider API ──

  test("GET /api/provider proxies to /provider", async () => {
    const res = await fetch(`${proxyBase}/api/provider`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/provider");
  });

  test("GET /api/provider/auth proxies to /provider/auth", async () => {
    const res = await fetch(`${proxyBase}/api/provider/auth`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/provider/auth");
  });

  test("POST /api/provider/openai/oauth/authorize proxies correctly", async () => {
    const res = await fetch(
      `${proxyBase}/api/provider/openai/oauth/authorize`,
      { method: "POST" }
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/provider/openai/oauth/authorize");
  });

  test("POST /api/provider/openai/oauth/callback proxies correctly", async () => {
    const res = await fetch(
      `${proxyBase}/api/provider/openai/oauth/callback`,
      { method: "POST" }
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/provider/openai/oauth/callback");
  });

  // ── Session API ──

  test("GET /api/session proxies to /session", async () => {
    const res = await fetch(`${proxyBase}/api/session`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/session");
  });

  test("POST /api/session creates a session", async () => {
    const body = { title: "New Session" };
    const res = await fetch(`${proxyBase}/api/session`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/session");
    expect(json.body).toEqual(body);
  });

  test("GET /api/session/status proxies to /session/status", async () => {
    const res = await fetch(`${proxyBase}/api/session/status`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/session/status");
  });

  test("GET /api/session/:id proxies to /session/:id", async () => {
    const res = await fetch(`${proxyBase}/api/session/sess-abc-123`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/session/sess-abc-123");
  });

  test("DELETE /api/session/:id proxies to /session/:id", async () => {
    const res = await fetch(`${proxyBase}/api/session/sess-abc-123`, {
      method: "DELETE",
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("DELETE");
    expect(json.path).toBe("/session/sess-abc-123");
  });

  test("PATCH /api/session/:id proxies to /session/:id", async () => {
    const body = { title: "Updated Title" };
    const res = await fetch(`${proxyBase}/api/session/sess-abc-123`, {
      method: "PATCH",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("PATCH");
    expect(json.path).toBe("/session/sess-abc-123");
    expect(json.body).toEqual(body);
  });

  test("GET /api/session/:id/children proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/session/sess-1/children`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/session/sess-1/children");
  });

  test("GET /api/session/:id/todo proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/session/sess-1/todo`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/session/sess-1/todo");
  });

  test("POST /api/session/:id/init proxies correctly", async () => {
    const body = { messageID: "msg-1", providerID: "p1", modelID: "m1" };
    const res = await fetch(`${proxyBase}/api/session/sess-1/init`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/session/sess-1/init");
    expect(json.body).toEqual(body);
  });

  test("POST /api/session/:id/fork proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/session/sess-1/fork`, {
      method: "POST",
      body: JSON.stringify({ messageID: "msg-5" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/session/sess-1/fork");
  });

  test("POST /api/session/:id/abort proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/session/sess-1/abort`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/session/sess-1/abort");
  });

  test("POST /api/session/:id/share proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/session/sess-1/share`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/session/sess-1/share");
  });

  test("DELETE /api/session/:id/share proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/session/sess-1/share`, {
      method: "DELETE",
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("DELETE");
    expect(json.path).toBe("/session/sess-1/share");
  });

  test("GET /api/session/:id/diff proxies with query params", async () => {
    const res = await fetch(
      `${proxyBase}/api/session/sess-1/diff?messageID=msg-1`
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/session/sess-1/diff");
    expect(json.search).toBe("?messageID=msg-1");
  });

  test("POST /api/session/:id/summarize proxies correctly", async () => {
    const body = { providerID: "p1", modelID: "m1" };
    const res = await fetch(`${proxyBase}/api/session/sess-1/summarize`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/session/sess-1/summarize");
  });

  test("POST /api/session/:id/revert proxies correctly", async () => {
    const body = { messageID: "msg-1", partID: "part-1" };
    const res = await fetch(`${proxyBase}/api/session/sess-1/revert`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/session/sess-1/revert");
    expect(json.body).toEqual(body);
  });

  test("POST /api/session/:id/unrevert proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/session/sess-1/unrevert`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/session/sess-1/unrevert");
  });

  test("POST /api/session/:id/permissions/:permissionID proxies correctly", async () => {
    const body = { response: "allow", remember: true };
    const res = await fetch(
      `${proxyBase}/api/session/sess-1/permissions/perm-42`,
      {
        method: "POST",
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
      }
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/session/sess-1/permissions/perm-42");
    expect(json.body).toEqual(body);
  });

  // ── Message API ──

  test("GET /api/session/:id/message proxies to /session/:id/message", async () => {
    const res = await fetch(
      `${proxyBase}/api/session/sess-1/message?limit=10`
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/session/sess-1/message");
    expect(json.search).toBe("?limit=10");
  });

  test("POST /api/session/:id/message sends message", async () => {
    const body = {
      parts: [{ type: "text", text: "Hello" }],
    };
    const res = await fetch(`${proxyBase}/api/session/sess-1/message`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/session/sess-1/message");
    expect(json.body).toEqual(body);
  });

  test("GET /api/session/:id/message/:messageID proxies correctly", async () => {
    const res = await fetch(
      `${proxyBase}/api/session/sess-1/message/msg-abc-123`
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/session/sess-1/message/msg-abc-123");
  });

  test("POST /api/session/:id/prompt_async proxies correctly", async () => {
    const body = { parts: [{ type: "text", text: "async prompt" }] };
    const res = await fetch(`${proxyBase}/api/session/sess-1/prompt_async`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/session/sess-1/prompt_async");
  });

  test("POST /api/session/:id/command proxies correctly", async () => {
    const body = { command: "/help", arguments: "" };
    const res = await fetch(`${proxyBase}/api/session/sess-1/command`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/session/sess-1/command");
  });

  test("POST /api/session/:id/shell proxies correctly", async () => {
    const body = { agent: "default", command: "ls -la" };
    const res = await fetch(`${proxyBase}/api/session/sess-1/shell`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/session/sess-1/shell");
    expect(json.body).toEqual(body);
  });

  // ── Command API ──

  test("GET /api/command proxies to /command", async () => {
    const res = await fetch(`${proxyBase}/api/command`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/command");
  });

  // ── File API ──

  test("GET /api/find proxies with pattern query", async () => {
    const res = await fetch(`${proxyBase}/api/find?pattern=TODO`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/find");
    expect(json.search).toBe("?pattern=TODO");
  });

  test("GET /api/find/file proxies with query params", async () => {
    const res = await fetch(
      `${proxyBase}/api/find/file?query=main&type=file&limit=50`
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/find/file");
    expect(json.search).toBe("?query=main&type=file&limit=50");
  });

  test("GET /api/find/symbol proxies with query", async () => {
    const res = await fetch(
      `${proxyBase}/api/find/symbol?query=handleRequest`
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/find/symbol");
    expect(json.search).toBe("?query=handleRequest");
  });

  test("GET /api/file proxies with path query", async () => {
    const res = await fetch(`${proxyBase}/api/file?path=/src`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/file");
    expect(json.search).toBe("?path=/src");
  });

  test("GET /api/file/content proxies with path query", async () => {
    const res = await fetch(
      `${proxyBase}/api/file/content?path=/src/index.ts`
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/file/content");
    expect(json.search).toBe("?path=/src/index.ts");
  });

  test("GET /api/file/status proxies to /file/status", async () => {
    const res = await fetch(`${proxyBase}/api/file/status`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/file/status");
  });

  // ── Experimental Tool API ──

  test("GET /api/experimental/tool/ids proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/experimental/tool/ids`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/experimental/tool/ids");
  });

  test("GET /api/experimental/tool proxies with provider and model", async () => {
    const res = await fetch(
      `${proxyBase}/api/experimental/tool?provider=openai&model=gpt-4`
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/experimental/tool");
    expect(json.search).toBe("?provider=openai&model=gpt-4");
  });

  // ── LSP, Formatter, MCP API ──

  test("GET /api/lsp proxies to /lsp", async () => {
    const res = await fetch(`${proxyBase}/api/lsp`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/lsp");
  });

  test("GET /api/formatter proxies to /formatter", async () => {
    const res = await fetch(`${proxyBase}/api/formatter`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/formatter");
  });

  test("GET /api/mcp proxies to /mcp", async () => {
    const res = await fetch(`${proxyBase}/api/mcp`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/mcp");
  });

  test("POST /api/mcp adds MCP server", async () => {
    const body = { name: "my-mcp", config: { command: "npx my-mcp" } };
    const res = await fetch(`${proxyBase}/api/mcp`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/mcp");
    expect(json.body).toEqual(body);
  });

  // ── Agent API ──

  test("GET /api/agent proxies to /agent", async () => {
    const res = await fetch(`${proxyBase}/api/agent`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/agent");
  });

  // ── Log API ──

  test("POST /api/log proxies to /log", async () => {
    const body = {
      service: "test",
      level: "info",
      message: "test message",
      extra: { key: "value" },
    };
    const res = await fetch(`${proxyBase}/api/log`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/log");
    expect(json.body).toEqual(body);
  });

  // ── TUI API ──

  test("POST /api/tui/append-prompt proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/tui/append-prompt`, {
      method: "POST",
      body: JSON.stringify({ text: "hello" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/tui/append-prompt");
  });

  test("POST /api/tui/submit-prompt proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/tui/submit-prompt`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/tui/submit-prompt");
  });

  test("POST /api/tui/clear-prompt proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/tui/clear-prompt`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/tui/clear-prompt");
  });

  test("POST /api/tui/execute-command proxies correctly", async () => {
    const body = { command: "/help" };
    const res = await fetch(`${proxyBase}/api/tui/execute-command`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/tui/execute-command");
  });

  test("POST /api/tui/show-toast proxies correctly", async () => {
    const body = { title: "Info", message: "Done", variant: "success" };
    const res = await fetch(`${proxyBase}/api/tui/show-toast`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/tui/show-toast");
    expect(json.body).toEqual(body);
  });

  test("POST /api/tui/open-help proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/tui/open-help`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/tui/open-help");
  });

  test("POST /api/tui/open-sessions proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/tui/open-sessions`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/tui/open-sessions");
  });

  test("POST /api/tui/open-themes proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/tui/open-themes`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/tui/open-themes");
  });

  test("POST /api/tui/open-models proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/tui/open-models`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/tui/open-models");
  });

  test("GET /api/tui/control/next proxies correctly", async () => {
    const res = await fetch(`${proxyBase}/api/tui/control/next`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/tui/control/next");
  });

  test("POST /api/tui/control/response proxies correctly", async () => {
    const body = { body: "response-data" };
    const res = await fetch(`${proxyBase}/api/tui/control/response`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("POST");
    expect(json.path).toBe("/tui/control/response");
  });

  // ── Auth API ──

  test("PUT /api/auth/:id proxies to /auth/:id", async () => {
    const body = { apiKey: "sk-xxx" };
    const res = await fetch(`${proxyBase}/api/auth/openai`, {
      method: "PUT",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.method).toBe("PUT");
    expect(json.path).toBe("/auth/openai");
    expect(json.body).toEqual(body);
  });

  // ── Event API ──

  test("GET /api/event proxies to /event", async () => {
    const res = await fetch(`${proxyBase}/api/event`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/event");
  });

  // ── Doc API ──

  test("GET /api/doc proxies to /doc", async () => {
    const res = await fetch(`${proxyBase}/api/doc`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/doc");
  });
});

// ─── Dynamic path parameters ──────────────────────────────────────

describe("dynamic path parameters", () => {
  test("deeply nested session/message path", async () => {
    const res = await fetch(
      `${proxyBase}/api/session/sess-abc-123/message/msg-xyz-789`
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/session/sess-abc-123/message/msg-xyz-789");
  });

  test("session permissions with nested IDs", async () => {
    const res = await fetch(
      `${proxyBase}/api/session/s-1/permissions/perm-2`,
      { method: "POST", body: JSON.stringify({ response: "deny" }), headers: { "Content-Type": "application/json" } }
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/session/s-1/permissions/perm-2");
  });

  test("provider OAuth with dynamic provider ID", async () => {
    const res = await fetch(
      `${proxyBase}/api/provider/anthropic/oauth/authorize`,
      { method: "POST" }
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/provider/anthropic/oauth/authorize");
  });

  test("auth with dynamic provider ID", async () => {
    const res = await fetch(`${proxyBase}/api/auth/custom-provider`, {
      method: "PUT",
      body: JSON.stringify({ token: "tok" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.path).toBe("/auth/custom-provider");
  });
});

// ─── Request body forwarding ──────────────────────────────────────

describe("request body forwarding", () => {
  test("JSON body is forwarded correctly for POST", async () => {
    const body = { key: "value", nested: { a: 1 } };
    const res = await fetch(`${proxyBase}/api/session`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.body).toEqual(body);
  });

  test("JSON body is forwarded correctly for PATCH", async () => {
    const body = { title: "updated" };
    const res = await fetch(`${proxyBase}/api/session/sess-1`, {
      method: "PATCH",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.body).toEqual(body);
  });

  test("JSON body is forwarded correctly for PUT", async () => {
    const body = { apiKey: "sk-test-123" };
    const res = await fetch(`${proxyBase}/api/auth/test`, {
      method: "PUT",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.body).toEqual(body);
  });

  test("complex nested body is preserved", async () => {
    const body = {
      parts: [
        { type: "text", text: "Hello world" },
        { type: "tool_use", id: "t1", name: "bash", input: { cmd: "ls" } },
      ],
      model: "gpt-4",
      agent: "default",
    };
    const res = await fetch(`${proxyBase}/api/session/sess-1/message`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.body).toEqual(body);
  });
});

// ─── Header forwarding ────────────────────────────────────────────

describe("header forwarding", () => {
  test("Authorization header is forwarded", async () => {
    const res = await fetch(`${proxyBase}/api/session`, {
      headers: { Authorization: "Basic b3BlbmNvZGU6cGFzc3dvcmQ=" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.headers.authorization).toBe(
      "Basic b3BlbmNvZGU6cGFzc3dvcmQ="
    );
  });

  test("custom headers are forwarded", async () => {
    const res = await fetch(`${proxyBase}/api/config`, {
      headers: { "X-Custom": "my-value" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.headers["x-custom"]).toBe("my-value");
  });

  test("Content-Type header is forwarded on POST", async () => {
    const res = await fetch(`${proxyBase}/api/log`, {
      method: "POST",
      body: JSON.stringify({ service: "test", level: "info", message: "hi" }),
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.headers["content-type"]).toBe("application/json");
  });
});
