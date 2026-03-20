import type { Server } from "bun";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyServer = Server<any>;
import { config } from "./config";
import { logger } from "./logger";

export async function proxyRequest(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const upstreamPath = url.pathname.replace(/^\/api/, "") + url.search;
  const target = `${config.upstreamBase}${upstreamPath}`;

  try {
    const upstreamRes = await fetch(target, {
      method: req.method,
      headers: req.headers,
      body: req.body,
    });
    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: upstreamRes.headers,
    });
  } catch (err) {
    logger.error("Proxy request failed", { target, error: String(err) });
    return Response.json({ error: "upstream unavailable" }, { status: 502 });
  }
}

export async function proxySSE(req: Request, server: AnyServer): Promise<Response> {
  server.timeout(req, 0);

  const url = new URL(req.url);
  const target = `${config.upstreamBase}/global/event${url.search}`;

  try {
    const upstreamRes = await fetch(target, {
      headers: req.headers,
    });

    if (!upstreamRes.ok) {
      return new Response(upstreamRes.body, {
        status: upstreamRes.status,
        statusText: upstreamRes.statusText,
        headers: upstreamRes.headers,
      });
    }

    return new Response(upstreamRes.body, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    logger.error("SSE proxy failed", { target, error: String(err) });
    return Response.json({ error: "upstream unavailable" }, { status: 502 });
  }
}
