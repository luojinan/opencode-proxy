import { describe, test, expect, beforeEach, afterEach, spyOn, mock } from "bun:test";

mock.module("../config", () => ({
  config: {
    opencodeBin: "opencode",
    upstreamPort: 19999,
    get upstreamBase() {
      return `http://127.0.0.1:${this.upstreamPort}`;
    },
    healthCheckInterval: 50,
    healthCheckTimeout: 300,
  },
}));

mock.module("../logger", () => ({
  logger: {
    info: () => {},
    error: () => {},
  },
}));

import { spawnOpencode, waitForReady, killOpencode } from "../process-manager";

describe("spawnOpencode", () => {
  let spawnSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    const fakeProc = {
      pid: 12345,
      kill: () => {},
      stdout: null,
      stderr: null,
    };
    spawnSpy = spyOn(Bun, "spawn").mockReturnValue(fakeProc as any);
  });

  afterEach(() => {
    spawnSpy.mockRestore();
    // Clean up any spawned state
    killOpencode();
  });

  test("calls Bun.spawn with correct arguments", () => {
    spawnOpencode();

    expect(spawnSpy).toHaveBeenCalledTimes(1);
    const args = spawnSpy.mock.calls[0][0] as string[];
    expect(args).toEqual([
      "opencode",
      "serve",
      "--hostname",
      "127.0.0.1",
      "--port",
      "19999",
    ]);
  });

  test("configures stdout and stderr as inherit", () => {
    spawnOpencode();

    const opts = spawnSpy.mock.calls[0][1] as any;
    expect(opts.stdout).toBe("inherit");
    expect(opts.stderr).toBe("inherit");
  });

  test("passes onExit callback", () => {
    spawnOpencode();

    const opts = spawnSpy.mock.calls[0][1] as any;
    expect(typeof opts.onExit).toBe("function");
  });
});

describe("waitForReady", () => {
  let originalFetch: typeof globalThis.fetch;
  let sleepSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    sleepSpy = spyOn(Bun, "sleep" as any).mockResolvedValue(undefined);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    sleepSpy.mockRestore();
  });

  test("resolves when health check returns ok", async () => {
    globalThis.fetch = async () => new Response("ok", { status: 200 });

    await expect(waitForReady()).resolves.toBeUndefined();
  });

  test("retries when fetch throws, then succeeds", async () => {
    let callCount = 0;
    globalThis.fetch = async () => {
      callCount++;
      if (callCount < 3) throw new Error("not ready");
      return new Response("ok", { status: 200 });
    };

    await expect(waitForReady()).resolves.toBeUndefined();
    expect(callCount).toBe(3);
  });

  test("throws when timeout exceeded", async () => {
    globalThis.fetch = async () => {
      throw new Error("not ready");
    };

    await expect(waitForReady()).rejects.toThrow("did not become ready");
  });
});

describe("killOpencode", () => {
  let spawnSpy: ReturnType<typeof spyOn>;

  afterEach(() => {
    spawnSpy?.mockRestore();
  });

  test("calls proc.kill when process exists", () => {
    const killFn = mock(() => {});
    const fakeProc = {
      pid: 12345,
      kill: killFn,
      stdout: null,
      stderr: null,
    };
    spawnSpy = spyOn(Bun, "spawn").mockReturnValue(fakeProc as any);

    spawnOpencode();
    killOpencode();

    expect(killFn).toHaveBeenCalledWith("SIGTERM");
  });

  test("does not throw when no process exists", () => {
    expect(() => killOpencode()).not.toThrow();
  });
});
