import { spawnOpencode, waitForReady, killOpencode } from "./process-manager";
import { startServer, stopServer } from "./server";
import { logger } from "./logger";

function shutdown() {
  logger.info("Shutting down...");
  stopServer();
  killOpencode();
  process.exit(0);
}

async function main() {
  spawnOpencode();
  await waitForReady();
  startServer();

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  logger.error("Fatal startup error", { error: String(err) });
  killOpencode();
  process.exit(1);
});
