import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

loadDotEnv(path.resolve(rootDir, ".env"));

function csvEnv(name, fallback) {
  const value = process.env[name] || fallback;
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export const config = {
  host: process.env.HOST || "127.0.0.1",
  port: Number(process.env.PORT || 4410),
  clientApiKeys: csvEnv("CLIENT_API_KEYS", "dev_client_key"),
  adminApiKeys: csvEnv("ADMIN_API_KEYS", "dev_admin_key"),
  rateLimitPerMinute: Number(process.env.RATE_LIMIT_PER_MINUTE || 120),
  dataFile: path.resolve(rootDir, process.env.DATA_FILE || "./data/prices.json")
};

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const index = trimmed.indexOf("=");
    if (index === -1) {
      continue;
    }
    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}
