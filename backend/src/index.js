/**
 * Process entrypoint — binds HTTP port and wires graceful shutdown.
 *
 * Phase 5: delegates HTTP stack to `createApp()`; owns only lifecycle (listen, signals).
 */

import { createApp } from "./app.js";
import { disconnectPrisma } from "./db/prisma.js";
import { disconnectRedis } from "./redis/client.js";
import { log } from "./utils/logger.js";

const port = Number(process.env.BACKEND_PORT ?? process.env.PORT ?? 3000);

const app = createApp();

const server = app.listen(port, "0.0.0.0", () => {
  log("info", "server_listening", { port, host: "0.0.0.0" });
});

/**
 * @param {NodeJS.Signals} signal
 */
async function shutdown(signal) {
  log("info", "shutdown_signal", { signal });
  await new Promise((resolve) => server.close(resolve));
  await disconnectPrisma();
  disconnectRedis();
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
