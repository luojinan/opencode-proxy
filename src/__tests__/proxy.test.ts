import { describe, test, expect, beforeEach, afterEach, spyOn, mock } from "bun:test";

// Mock config before importing proxy
mock.module("../config", () => ({
  config: {
    upstreamPort: 19999,
    get upstreamBase() {
      return `http://127.0.0.1:${this.upstreamPort}`;
    },
  },
}));

// Suppress logger output in tests
mock.module("../logger", () => ({
  logger: {
    info: () => {},
    error: () => {},
  },
}));

import { proxyRequest, proxySSE } from "../proxy";
import { logger } from "../logger";

describe("proxyRequest", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test("rewrites URL by stripping /api prefix", async () => {
    let capturedUrl = "";
    globalThis.fetch = async (input: any, _init?: any) => {
      capturedUrl = typeof input === "string" ? input : input.toString();
      return new Response("ok");
    };

    const req = new Request("http://localhost:8080/api/v1/chat");
    await proxyRequest(req);

    expect(capturedUrl).toBe("http://127.0.0.1:19999/v1/chat");
  });

  test("preserves query parameters", async () => {
    let capturedUrl = "";
    globalThis.fetch = async (input: any) => {
      capturedUrl = typeof input === "string" ? input : input.toString();
      return new Response("ok");
    };

    const req = new Request("http://localhost:8080/api/search?q=hello&page=2");
    await proxyRequest(req);

    expect(capturedUrl).toBe("http://127.0.0.1:19999/search?q=hello&page=2");
  });

  test("forwards method to upstream", async () => {
    let capturedMethod = "";
    globalThis.fetch = async (_input: any, init?: any) => {
      capturedMethod = init?.method ?? "GET";
      return new Response("ok");
    };

    const req = new Request("http://localhost:8080/api/data", { method: "POST" });
    await proxyRequest(req);

    expect(capturedMethod).toBe("POST");
  });

  test("forwards headers to upstream", async () => {
    let capturedHeaders: Headers | undefined;
    globalThis.fetch = async (_input: any, init?: any) => {
      capturedHeaders = init?.headers;
      return new Response("ok");
    };

    const req = new Request("http://localhost:8080/api/data", {
      headers: { "X-Custom": "test-value" },
    });
    await proxyRequest(req);

    expect(capturedHeaders?.get("X-Custom")).toBe("test-value");
  });

  test("forwards body to upstream", async () => {
    let capturedBody: any;
    globalThis.fetch = async (_input: any, init?: any) => {
      capturedBody = init?.body;
      return new Response("ok");
    };

    const body = JSON.stringify({ key: "value" });
    const req = new Request("http://localhost:8080/api/data", {
      method: "POST",
      body,
      headers: { "Content-Type": "application/json" },
    });
    await proxyRequest(req);

    expect(capturedBody).toBeDefined();
  });

  test("passes through upstream response status and body", async () => {
    globalThis.fetch = async () => {
      return new Response("created", { status: 201, statusText: "Created" });
    };

    const req = new Request("http://localhost:8080/api/resource");
    const res = await proxyRequest(req);

    expect(res.status).toBe(201);
    expect(await res.text()).toBe("created");
  });

  test("returns 502 when fetch fails", async () => {
    globalThis.fetch = async () => {
      throw new Error("connection refused");
    };

    const req = new Request("http://localhost:8080/api/data");
    const res = await proxyRequest(req);

    expect(res.status).toBe(502);
    const json = await res.json();
    expect(json.error).toBe("upstream unavailable");
  });

  test("logs error when fetch fails", async () => {
    const errorSpy = spyOn(logger, "error");
    globalThis.fetch = async () => {
      throw new Error("connection refused");
    };

    const req = new Request("http://localhost:8080/api/data");
    await proxyRequest(req);

    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  test("handles paths without /api prefix gracefully", async () => {
    let capturedUrl = "";
    globalThis.fetch = async (input: any) => {
      capturedUrl = typeof input === "string" ? input : input.toString();
      return new Response("ok");
    };

    const req = new Request("http://localhost:8080/other/path");
    await proxyRequest(req);

    expect(capturedUrl).toBe("http://127.0.0.1:19999/other/path");
  });

  test("forwards Authorization header to upstream", async () => {
    let capturedHeaders: Headers | undefined;
    globalThis.fetch = async (_input: any, init?: any) => {
      capturedHeaders = init?.headers;
      return new Response("ok");
    };

    const req = new Request("http://localhost:8080/api/session", {
      headers: { Authorization: "Basic b3BlbmNvZGU6cGFzc3dvcmQ=" },
    });
    await proxyRequest(req);

    expect(capturedHeaders?.get("Authorization")).toBe(
      "Basic b3BlbmNvZGU6cGFzc3dvcmQ="
    );
  });

  test("forwards PATCH method to upstream", async () => {
    let capturedMethod = "";
    globalThis.fetch = async (_input: any, init?: any) => {
      capturedMethod = init?.method ?? "GET";
      return new Response("ok");
    };

    const req = new Request("http://localhost:8080/api/config", { method: "PATCH" });
    await proxyRequest(req);

    expect(capturedMethod).toBe("PATCH");
  });

  test("forwards DELETE method to upstream", async () => {
    let capturedMethod = "";
    globalThis.fetch = async (_input: any, init?: any) => {
      capturedMethod = init?.method ?? "GET";
      return new Response("ok");
    };

    const req = new Request("http://localhost:8080/api/session/123", { method: "DELETE" });
    await proxyRequest(req);

    expect(capturedMethod).toBe("DELETE");
  });

  test("forwards PUT method to upstream", async () => {
    let capturedMethod = "";
    globalThis.fetch = async (_input: any, init?: any) => {
      capturedMethod = init?.method ?? "GET";
      return new Response("ok");
    };

    const req = new Request("http://localhost:8080/api/auth/provider-1", { method: "PUT" });
    await proxyRequest(req);

    expect(capturedMethod).toBe("PUT");
  });
});

describe("proxySSE", () => {
  let originalFetch: typeof globalThis.fetch;

  const mockServer = {
    timeout: () => {},
  } as any;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test("calls server.timeout(req, 0)", async () => {
    const timeoutSpy = spyOn(mockServer, "timeout");
    globalThis.fetch = async () => new Response("data: hi\n\n");

    const req = new Request("http://localhost:8080/api/global/event");
    await proxySSE(req, mockServer);

    expect(timeoutSpy).toHaveBeenCalledWith(req, 0);
    timeoutSpy.mockRestore();
  });

  test("constructs /global/event path with query params", async () => {
    let capturedUrl = "";
    globalThis.fetch = async (input: any) => {
      capturedUrl = typeof input === "string" ? input : input.toString();
      return new Response("data: hi\n\n");
    };

    const req = new Request("http://localhost:8080/api/global/event?stream=true");
    await proxySSE(req, mockServer);

    expect(capturedUrl).toBe("http://127.0.0.1:19999/global/event?stream=true");
  });

  test("sets SSE response headers on success", async () => {
    globalThis.fetch = async () => new Response("data: hi\n\n", { status: 200 });

    const req = new Request("http://localhost:8080/api/global/event");
    const res = await proxySSE(req, mockServer);

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/event-stream");
    expect(res.headers.get("Cache-Control")).toBe("no-cache");
    expect(res.headers.get("Connection")).toBe("keep-alive");
  });

  test("passes through upstream error response", async () => {
    globalThis.fetch = async () =>
      new Response("Internal Error", { status: 500, statusText: "Internal Server Error" });

    const req = new Request("http://localhost:8080/api/global/event");
    const res = await proxySSE(req, mockServer);

    expect(res.status).toBe(500);
  });

  test("returns 502 when fetch fails", async () => {
    globalThis.fetch = async () => {
      throw new Error("network error");
    };

    const req = new Request("http://localhost:8080/api/global/event");
    const res = await proxySSE(req, mockServer);

    expect(res.status).toBe(502);
    const json = await res.json();
    expect(json.error).toBe("upstream unavailable");
  });
});
