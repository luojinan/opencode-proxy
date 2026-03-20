import { config } from "./config";
import { logger } from "./logger";

import type { Subprocess } from "bun";

let proc: Subprocess | null = null;

export function spawnOpencode(): void {
  const args = [
    config.opencodeBin,
    "serve",
    "--hostname",
    "127.0.0.1",
    "--port",
    String(config.upstreamPort),
  ];

  logger.info("Spawning opencode", { cmd: args.join(" "), port: config.upstreamPort });

  proc = Bun.spawn(args, {
    stdout: "inherit",
    stderr: "inherit",
    onExit(_proc, exitCode, signalCode) {
      logger.info("opencode exited", { exitCode, signalCode });
      proc = null;
    },
  });
}

export async function waitForReady(): Promise<void> {
  const url = `${config.upstreamBase}/global/health`;
  const deadline = Date.now() + config.healthCheckTimeout;

  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        logger.info("opencode is ready");
        return;
      }
    } catch {
      // not ready yet
    }
    await Bun.sleep(config.healthCheckInterval);
  }

  throw new Error(
    `opencode did not become ready within ${config.healthCheckTimeout}ms`
  );
}

export function killOpencode(): void {
  if (proc) {
    logger.info("Killing opencode process");
    proc.kill("SIGTERM");
    proc = null;
  }
}
