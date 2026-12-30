import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { e2eOutDir, ensureE2eBuild } from "./build-e2e.mjs";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".bcmap": "application/octet-stream",
  ".pfb": "application/octet-stream",
  ".icc": "application/octet-stream",
  ".ttf": "font/ttf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

export async function startE2eServer({
  port = 4175,
  skipBuild = false,
  host = "127.0.0.1",
} = {}) {
  if (!skipBuild) {
    ensureE2eBuild();
  }
  const root = resolve(e2eOutDir);
  const server = createServer((req, res) => {
    if (!req.url || (req.method !== "GET" && req.method !== "HEAD")) {
      res.writeHead(405);
      res.end();
      return;
    }
    const url = new URL(req.url, `http://${host}`);
    const pathname = decodeURIComponent(url.pathname);
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      res.writeHead(404);
      res.end();
      return;
    }
    const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const safeRel = normalize(rel).replace(/^(\.\.(\/|\\|$))+/, "");
    const candidate = resolve(root, safeRel);
    if (
      !candidate.startsWith(root) ||
      !existsSync(candidate) ||
      !statSync(candidate).isFile()
    ) {
      res.writeHead(404);
      res.end();
      return;
    }
    const ext = extname(candidate).toLowerCase();
    const isHtml = ext === ".html";
    const isHashedAsset = pathname.startsWith("/assets/");
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": isHashedAsset && !isHtml
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    res.end(readFileSync(candidate));
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(port, host, resolveListen);
  });
  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  return {
    server,
    port: actualPort,
    url: `http://${host}:${actualPort}`,
    close: () => new Promise((r) => server.close(() => r())),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const portIdx = process.argv.indexOf("--port");
  const port = portIdx >= 0 ? Number(process.argv[portIdx + 1]) : 4175;
  const skipBuild = process.argv.includes("--skip-build");
  const handle = await startE2eServer({ port, skipBuild });
  console.log(`[e2e-server] Serving dist-e2e at ${handle.url}`);
  const shutdown = async () => {
    await handle.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
