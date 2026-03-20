export const config = {
  proxyPort: Number(process.env.PROXY_PORT) || 8080,
  upstreamPort: Number(process.env.UPSTREAM_PORT) || 18090,
  get upstreamBase() {
    return `http://127.0.0.1:${this.upstreamPort}`;
  },
  healthCheckInterval: Number(process.env.HEALTH_CHECK_INTERVAL) || 500,
  healthCheckTimeout: Number(process.env.HEALTH_CHECK_TIMEOUT) || 15_000,
  opencodeBin: process.env.OPENCODE_BIN || "opencode",
};
