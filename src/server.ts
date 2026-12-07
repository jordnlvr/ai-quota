import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { renderDashboardHtml } from "./dashboard.js";
import type { QuotaReport } from "./types.js";

export async function startDashboardServer({
  port,
  host = "127.0.0.1",
  getReport,
}: {
  port: number;
  host?: string;
  getReport: () => Promise<QuotaReport>;
}): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer(async (request, response) => {
    const path = request.url?.split("?", 1)[0];
    if (request.method !== "GET" || (path !== "/" && path !== "/api/quota")) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not found");
      return;
    }

    try {
      const report = await getReport();
      if (path === "/api/quota") {
        const json = JSON.stringify(report);
        response.writeHead(200, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        response.end(json);
      } else {
        const html = renderDashboardHtml(report, { liveApiUrl: "/api/quota" });
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        response.end(html);
      }
    } catch {
      response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Unable to load the quota report");
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const address = server.address() as AddressInfo;
  const urlHost = host.includes(":") ? `[${host}]` : host;
  return {
    url: `http://${urlHost}:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    }),
  };
}
