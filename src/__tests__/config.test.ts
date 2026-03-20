import { describe, test, expect, beforeEach, afterEach } from "bun:test";

describe("config", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    // Clear relevant env vars before each test
    delete process.env.PROXY_PORT;
    delete process.env.UPSTREAM_PORT;
    delete process.env.HEALTH_CHECK_INTERVAL;
    delete process.env.HEALTH_CHECK_TIMEOUT;
    delete process.env.OPENCODE_BIN;
  });

  afterEach(() => {
    // Restore original env
    process.env = { ...originalEnv };
  });

  async function loadConfig() {
    // Use cache buster to get a fresh module instance
    const mod = await import(`../config?t=${Date.now()}-${Math.random()}`);
    return mod.config;
  }

  test("proxyPort defaults to 8080", async () => {
    const config = await loadConfig();
    expect(config.proxyPort).toBe(8080);
  });

  test("upstreamPort defaults to 18090", async () => {
    const config = await loadConfig();
    expect(config.upstreamPort).toBe(18090);
  });

  test("healthCheckInterval defaults to 500", async () => {
    const config = await loadConfig();
    expect(config.healthCheckInterval).toBe(500);
  });

  test("healthCheckTimeout defaults to 15000", async () => {
    const config = await loadConfig();
    expect(config.healthCheckTimeout).toBe(15_000);
  });

  test("opencodeBin defaults to 'opencode'", async () => {
    const config = await loadConfig();
    expect(config.opencodeBin).toBe("opencode");
  });

  test("upstreamBase returns correct URL from default port", async () => {
    const config = await loadConfig();
    expect(config.upstreamBase).toBe("http://127.0.0.1:18090");
  });

  test("PROXY_PORT env overrides default", async () => {
    process.env.PROXY_PORT = "9090";
    const config = await loadConfig();
    expect(config.proxyPort).toBe(9090);
  });

  test("UPSTREAM_PORT env overrides default and upstreamBase", async () => {
    process.env.UPSTREAM_PORT = "3000";
    const config = await loadConfig();
    expect(config.upstreamPort).toBe(3000);
    expect(config.upstreamBase).toBe("http://127.0.0.1:3000");
  });

  test("non-numeric env vars fall back to defaults", async () => {
    process.env.PROXY_PORT = "not_a_number";
    process.env.UPSTREAM_PORT = "";
    const config = await loadConfig();
    expect(config.proxyPort).toBe(8080);
    expect(config.upstreamPort).toBe(18090);
  });
});
