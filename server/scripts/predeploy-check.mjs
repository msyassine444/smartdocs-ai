import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { isConfiguredValue } from "../src/utils/env.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../..");
const serverEnvPath = path.join(rootDir, "server", ".env");

const SECRET_PATTERNS = [
  { name: "Google API key", re: /AIza[0-9A-Za-z_-]{20,}/ },
  { name: "OpenAI/Stripe live key", re: /sk_(live|test)_[0-9A-Za-z]{16,}|sk-[0-9A-Za-z_-]{20,}/ },
  { name: "Blokbay key", re: /bb_(live|test)_[0-9A-Za-z_-]{10,}/ },
  { name: "MongoDB Atlas URI", re: /mongodb\+srv:\/\/[^"'\s]+@/ },
  { name: "Webhook secret", re: /whsec_[0-9A-Za-z]{10,}/ }
];

function scanSourceForLeaks(dir) {
  const leaks = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", "dist", ".git"].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      leaks.push(...scanSourceForLeaks(full));
      continue;
    }
    if (entry.name.startsWith(".env") || full.includes(`${path.sep}tests${path.sep}`)) continue;
    if (!/\.(js|jsx|ts|tsx|mjs|json|yml|yaml|md|html|css|sh)$/.test(entry.name)) continue;
    const content = fs.readFileSync(full, "utf8");
    for (const pat of SECRET_PATTERNS) {
      if (pat.re.test(content)) {
        leaks.push({ file: path.relative(rootDir, full), pattern: pat.name });
      }
    }
  }
  return leaks;
}

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const k = line.slice(0, eq).trim();
    let v = line.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    out[k] = v;
  }
  return out;
}

const leaks = scanSourceForLeaks(rootDir);
const gitignorePath = path.join(rootDir, ".gitignore");
const gitignore = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, "utf8") : "";
const gitignoreOk =
  gitignore.includes(".env") &&
  gitignore.includes("server/.env") &&
  gitignore.includes("*.key") &&
  gitignore.includes("*.pem");

const env = parseEnvFile(serverEnvPath);
const publicAppUrl = env.APP_URL || process.env.APP_URL || env.RENDER_EXTERNAL_URL || process.env.RENDER_EXTERNAL_URL || "";
let publicAppUrlUsesHttps = false;
try {
  publicAppUrlUsesHttps = new URL(publicAppUrl).protocol === "https:";
} catch {
  publicAppUrlUsesHttps = false;
}
const jwtVal = env.JWT_SECRET || process.env.JWT_SECRET || "";
const jwtStrong =
  isConfiguredValue(jwtVal) && jwtVal.length >= 32 && new Set(jwtVal).size >= 8;

const checks = [
  { name: "No secrets hardcoded in source/config", pass: leaks.length === 0, detail: leaks },
  { name: ".gitignore protects .env & private keys", pass: gitignoreOk },
  { name: "Client production bundle built (client/dist)", pass: fs.existsSync(path.join(rootDir, "client", "dist", "index.html")) },
  { name: "JWT_SECRET >= 32 chars & high entropy", pass: jwtStrong },
  { name: "MONGODB_URI configured", pass: isConfiguredValue(env.MONGODB_URI || process.env.MONGODB_URI) },
  { name: "OPENAI_API_KEY configured", pass: isConfiguredValue(env.OPENAI_API_KEY || process.env.OPENAI_API_KEY) },
  {
    name: "Public APP_URL/RENDER_EXTERNAL_URL uses HTTPS in production",
    pass: process.env.NODE_ENV !== "production" || publicAppUrlUsesHttps
  },
  {
    name: "ADMIN_EMAIL configured (needed for first admin)",
    warnOnly: true,
    pass: isConfiguredValue(env.ADMIN_EMAIL || process.env.ADMIN_EMAIL)
  },
  {
    name: "PAYPAL_MODE set to live for public payments",
    warnOnly: true,
    pass: (env.PAYPAL_MODE || process.env.PAYPAL_MODE) === "live"
  }
];

console.log("\n=== SmartDocs AI Pre-Deploy Security Audit ===");
let hasFailure = false;
for (const c of checks) {
  const tag = c.pass ? "[PASS]" : c.warnOnly ? "[WARN]" : "[FAIL]";
  console.log(`${tag} ${c.name}`);
  if (!c.pass && !c.warnOnly) hasFailure = true;
}

if (leaks.length > 0) {
  console.error("\nDetected potential secret leaks in source files:", leaks);
}

console.log(
  `\nGenerated fresh production JWT_SECRET helper (use a unique value in your host dashboard):\nJWT_SECRET=${crypto.randomBytes(48).toString("hex")}\n`
);

if (hasFailure) {
  process.exit(1);
}
