import type { Server } from "bun";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyServer = Server<any>;
import { config } from "./config";
import { logger } from "./logger";
import { proxyRequest, proxySSE } from "./proxy";
import { listProjects, getCurrentProject } from "./project-manager";

let server: AnyServer;

export function startServer(): AnyServer {
  server = Bun.serve({
    port: config.proxyPort,
    routes: {
      "/api/global/event": {
        GET: (req, server) => proxySSE(req, server),
      },
      "/api/global/health": {
        GET: (req) => proxyRequest(req),
      },
      "/api/projects": {
        GET: async () => {
          try {
            const projects = await listProjects();
            return Response.json(projects);
          } catch (err) {
            return Response.json({ error: String(err) }, { status: 500 });
          }
        },
      },
      "/api/projects/current": {
        GET: async () => {
          try {
            const project = await getCurrentProject();
            return Response.json(project);
          } catch (err) {
            return Response.json({ error: String(err) }, { status: 500 });
          }
        },
      },
    },
    fetch(req) {
      const url = new URL(req.url);
      if (url.pathname.startsWith("/api/")) {
        return proxyRequest(req);
      }
      return new Response("Not Found", { status: 404 });
    },
  });

  logger.info("Proxy server started", { port: config.proxyPort });
  return server;
}

export function stopServer(): void {
  if (server) {
    server.stop();
    logger.info("Proxy server stopped");
  }
}
