import http from "node:http";
import { URL } from "node:url";
import { config } from "./config.js";
import { httpError, PricingStore } from "./store.js";

const store = new PricingStore(config.dataFile);
const rateBuckets = new Map();

export function createApp() {
  return async function app(req, res) {
    try {
      const url = new URL(req.url, `http://${req.headers.host}`);
      const context = authenticate(req);
      enforceRateLimit(context.apiKey);

      if (req.method === "GET" && url.pathname === "/health") {
        return send(res, 200, {
          status: "ok",
          service: "prisma-data-api",
          version: "0.1.0"
        });
      }

      if (req.method === "GET" && url.pathname === "/v1/products") {
        const result = store.listProducts(Object.fromEntries(url.searchParams));
        return send(res, 200, result);
      }

      const productPricesMatch = url.pathname.match(/^\/v1\/products\/([^/]+)\/prices$/);
      if (req.method === "GET" && productPricesMatch) {
        const result = store.getProductPrices(
          decodeURIComponent(productPricesMatch[1]),
          Object.fromEntries(url.searchParams)
        );
        return send(res, 200, result);
      }

      if (req.method === "GET" && url.pathname === "/v1/prices") {
        const result = store.listPrices(Object.fromEntries(url.searchParams));
        return send(res, 200, result);
      }

      if (req.method === "GET" && url.pathname === "/v1/sources") {
        return send(res, 200, { data: store.listSources() });
      }

      if (req.method === "GET" && url.pathname === "/v1/changes") {
        const result = store.listChanges(url.searchParams.get("since"));
        return send(res, 200, result);
      }

      if (req.method === "POST" && url.pathname === "/v1/ingest/prices") {
        requireAdmin(context);
        const body = await readJson(req);
        const inserted = await store.ingestPrices(body);
        return send(res, 201, {
          data: inserted,
          meta: {
            inserted: inserted.length
          }
        });
      }

      throw httpError(404, "Route not found");
    } catch (error) {
      const status = error.status || 500;
      send(res, status, {
        error: {
          message: status === 500 ? "Internal server error" : error.message,
          status
        }
      });
      if (status === 500) {
        console.error(error);
      }
    }
  };
}

export async function start() {
  await store.load();
  const server = http.createServer(createApp());
  server.listen(config.port, config.host, () => {
    console.log(`Prisma Data API listening on http://${config.host}:${config.port}`);
  });
  return server;
}

function authenticate(req) {
  if (req.url.startsWith("/health")) {
    return { role: "public", apiKey: "public" };
  }

  const header = req.headers.authorization || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    throw httpError(401, "Missing bearer token");
  }

  const apiKey = match[1].trim();
  if (config.adminApiKeys.includes(apiKey)) {
    return { role: "admin", apiKey };
  }
  if (config.clientApiKeys.includes(apiKey)) {
    return { role: "client", apiKey };
  }
  throw httpError(403, "Invalid API key");
}

function requireAdmin(context) {
  if (context.role !== "admin") {
    throw httpError(403, "Admin API key required");
  }
}

function enforceRateLimit(apiKey) {
  if (apiKey === "public") {
    return;
  }

  const now = Date.now();
  const windowMs = 60_000;
  const bucket = rateBuckets.get(apiKey) || {
    count: 0,
    resetAt: now + windowMs
  };

  if (now > bucket.resetAt) {
    bucket.count = 0;
    bucket.resetAt = now + windowMs;
  }

  bucket.count += 1;
  rateBuckets.set(apiKey, bucket);

  if (bucket.count > config.rateLimitPerMinute) {
    throw httpError(429, "Rate limit exceeded");
  }
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) {
    throw httpError(400, "Request body is required");
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw httpError(400, "Invalid JSON body");
  }
}

function send(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  res.end(JSON.stringify(body, null, 2));
}

if (process.argv[1] && process.argv[1].endsWith("server.js")) {
  start();
}
