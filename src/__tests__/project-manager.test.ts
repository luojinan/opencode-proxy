import { describe, test, expect, beforeEach, afterEach, spyOn, mock } from "bun:test";

// Mock config before importing project-manager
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

import { listProjects, getCurrentProject } from "../project-manager";
import { logger } from "../logger";

describe("listProjects", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test("fetches from /project endpoint", async () => {
    let capturedUrl = "";
    globalThis.fetch = async (input: any) => {
      capturedUrl = typeof input === "string" ? input : input.toString();
      return new Response(JSON.stringify([]), { status: 200 });
    };

    await listProjects();

    expect(capturedUrl).toBe("http://127.0.0.1:19999/project");
  });

  test("returns array of projects", async () => {
    const mockProjects = [
      { id: "1", name: "Project 1", path: "/path/to/project1" },
      { id: "2", name: "Project 2", path: "/path/to/project2" },
    ];

    globalThis.fetch = async () => {
      return new Response(JSON.stringify(mockProjects), { status: 200 });
    };

    const result = await listProjects();

    expect(Array.isArray(result)).toBe(true);
    expect(result.length).toBe(2);
    expect(result[0].id).toBe("1");
    expect(result[0].name).toBe("Project 1");
    expect(result[1].id).toBe("2");
  });

  test("throws error when fetch fails", async () => {
    globalThis.fetch = async () => {
      throw new Error("Network error");
    };

    await expect(listProjects()).rejects.toThrow("Network error");
  });

  test("throws error when response is not ok", async () => {
    globalThis.fetch = async () => {
      return new Response("Not Found", { status: 404, statusText: "Not Found" });
    };

    await expect(listProjects()).rejects.toThrow("Failed to list projects: Not Found");
  });

  test("logs error when fetch fails", async () => {
    const errorSpy = spyOn(logger, "error");
    globalThis.fetch = async () => {
      throw new Error("Network error");
    };

    try {
      await listProjects();
    } catch {
      // Expected to throw
    }

    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });
});

describe("getCurrentProject", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test("fetches from /project/current endpoint", async () => {
    let capturedUrl = "";
    globalThis.fetch = async (input: any) => {
      capturedUrl = typeof input === "string" ? input : input.toString();
      return new Response(JSON.stringify({ id: "1", name: "Test", path: "/test" }), {
        status: 200,
      });
    };

    await getCurrentProject();

    expect(capturedUrl).toBe("http://127.0.0.1:19999/project/current");
  });

  test("returns current project object", async () => {
    const mockProject = {
      id: "current-1",
      name: "Current Project",
      path: "/path/to/current",
    };

    globalThis.fetch = async () => {
      return new Response(JSON.stringify(mockProject), { status: 200 });
    };

    const result = await getCurrentProject();

    expect(result.id).toBe("current-1");
    expect(result.name).toBe("Current Project");
    expect(result.path).toBe("/path/to/current");
  });

  test("throws error when fetch fails", async () => {
    globalThis.fetch = async () => {
      throw new Error("Connection refused");
    };

    await expect(getCurrentProject()).rejects.toThrow("Connection refused");
  });

  test("throws error when response is not ok", async () => {
    globalThis.fetch = async () => {
      return new Response("Internal Server Error", {
        status: 500,
        statusText: "Internal Server Error",
      });
    };

    await expect(getCurrentProject()).rejects.toThrow(
      "Failed to get current project: Internal Server Error"
    );
  });

  test("logs error when fetch fails", async () => {
    const errorSpy = spyOn(logger, "error");
    globalThis.fetch = async () => {
      throw new Error("Connection refused");
    };

    try {
      await getCurrentProject();
    } catch {
      // Expected to throw
    }

    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  test("handles extra fields in project object", async () => {
    const mockProject = {
      id: "1",
      name: "Test Project",
      path: "/test",
      description: "A test project",
      createdAt: "2024-01-01",
    };

    globalThis.fetch = async () => {
      return new Response(JSON.stringify(mockProject), { status: 200 });
    };

    const result = await getCurrentProject();

    expect(result.id).toBe("1");
    expect(result.name).toBe("Test Project");
    expect(result.path).toBe("/test");
    expect(result.description).toBe("A test project");
    expect(result.createdAt).toBe("2024-01-01");
  });
});
