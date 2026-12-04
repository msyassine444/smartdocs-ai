import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import authRoutes from "./routes/auth.js";
import documentRoutes from "./routes/documents.js";
import billingRoutes, { handleBlokbayWebhook, handleStripeWebhook } from "./routes/billing.js";
import organizationRoutes from "./routes/organizations.js";
import supportRoutes from "./routes/support.js";
import adminRoutes from "./routes/admin.js";
import { errorHandler } from "./middleware/error.js";
import { apiLimiter } from "./middleware/limits.js";
import { sanitizeInputs } from "./middleware/sanitize.js";
import { seedDefaultPlans } from "./models/Plan.js";
import { requestLogger, logEvent } from "./utils/logger.js";
import { isEmailConfigured } from "./utils/mailer.js";
import { isConfiguredValue } from "./utils/env.js";
import { isGeminiNativeConfigured } from "./utils/pdfExtractor.js";
import { isStripeConfigured } from "./utils/stripe.js";
import { isPayPalConfigured } from "./utils/paypal.js";
import { isBlokbayConfigured } from "./utils/blokbay.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDistDir = path.resolve(__dirname, "../../client/dist");

function collectAllowedOrigins() {
  const raw = [
    process.env.CLIENT_ORIGIN || "http://localhost:5173",
    process.env.APP_URL || "",
    process.env.RENDER_EXTERNAL_URL || ""
  ]
    .join(",")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  return new Set(raw);
}

export function createApp() {
  const isProduction = process.env.NODE_ENV === "production";
  const allowedOrigins = collectAllowedOrigins();
  const shouldServeClient =
    (process.env.SERVE_CLIENT === "true" || isProduction) &&
    fs.existsSync(path.join(clientDistDir, "index.html"));

  const app = express();
  app.disable("x-powered-by");

  const trustProxy = process.env.TRUST_PROXY;
  if (trustProxy !== undefined && trustProxy !== "") {
    if (trustProxy === "true") {
      // Back4App terminates public TLS at its managed proxy and forwards
      // X-Forwarded-* headers to this container.
      app.set("trust proxy", true);
    } else if (trustProxy === "false") {
      app.set("trust proxy", false);
    } else {
      const proxyHops = Number(trustProxy);
      app.set("trust proxy", Number.isInteger(proxyHops) && proxyHops >= 0 ? proxyHops : trustProxy);
    }
  } else if (isProduction) {
    // Trust the hosting platform's forwarded protocol so HTTPS requests
    // are not mistaken for HTTP and redirected back to the same URL.
    app.set("trust proxy", true);
  }

  app.use((req, res, next) => {
    const isLoopback =
      req.ip === "127.0.0.1" ||
      req.ip === "::1" ||
      req.ip === "::ffff:127.0.0.1";
    if (!isProduction || req.secure || isLoopback) return next();

    const configuredBase = [process.env.APP_URL, process.env.RENDER_EXTERNAL_URL]
      .map((value) => String(value || "").trim())
      .find((value) => {
        try {
          return new URL(value).protocol === "https:";
        } catch {
          return false;
        }
      });

    if (!configuredBase) {
      return res.status(503).json({
        message: "يتطلب الاتصال الآمن ضبط APP_URL بعنوان HTTPS على الخادم."
      });
    }

    const secureOrigin = new URL(configuredBase).origin;
    const safePath = `/${String(req.originalUrl || "/").replace(/^\/+/, "")}`;
    const target = new URL(safePath, `${secureOrigin}/`);
    return res.redirect(308, target.toString());
  });

  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    if (isProduction) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; frame-src 'self' blob:; object-src 'self' blob:; connect-src 'self' https:; base-uri 'self'; form-action 'self' https:; frame-ancestors 'self'"
      );
    }
    next();
  });

  app.use(requestLogger);

  app.use(
    cors((req, cb) => {
      const origin = req.headers.origin;
      if (!origin || allowedOrigins.has(origin)) {
        return cb(null, { origin: true, credentials: true });
      }
      // Allow same-origin browser requests when Express serves the client bundle.
      if (shouldServeClient) {
        try {
          const originHost = new URL(origin).host;
          const reqHost = req.headers["x-forwarded-host"] || req.headers.host;
          if (reqHost && originHost === reqHost) {
            return cb(null, { origin: true });
          }
        } catch {
          // Malformed Origin header; fall through to CORS rejection.
        }
      }
      const err = new Error("Origin not allowed by CORS.");
      err.status = 403;
      err.expose = true;
      return cb(err);
    })
  );

  // Webhooks require raw request body for HMAC / signature verification.
  app.post("/api/billing/webhook", express.raw({ type: "application/json" }), handleStripeWebhook);
  app.post("/api/billing/blokbay/webhook", express.raw({ type: "application/json" }), handleBlokbayWebhook);

  app.use(express.json({ limit: "1mb" }));
  app.use(sanitizeInputs);

  app.get("/api/health", (_req, res) => {
    const dbReady = mongoose.connection.readyState === 1;
    const paypalConfigured = isPayPalConfigured();
    const stripeConfigured = isStripeConfigured();
    const blokbayConfigured = isBlokbayConfigured();
    res.status(dbReady ? 200 : 503).json({
      status: dbReady ? "ok" : "degraded",
      name: "SmartDocs AI API",
      db: dbReady ? "connected" : "disconnected",
      aiConfigured: isConfiguredValue(process.env.OPENAI_API_KEY),
      ocrConfigured: isGeminiNativeConfigured(),
      emailConfigured: isEmailConfigured(),
      billingConfigured: paypalConfigured || stripeConfigured || blokbayConfigured,
      blokbayConfigured,
      paypalConfigured,
      stripeConfigured
    });
  });

  app.use("/api", apiLimiter);
  app.use("/api/auth", authRoutes);
  app.use("/api/documents", documentRoutes);
  app.use("/api/billing", billingRoutes);
  app.use("/api/org", organizationRoutes);
  app.use("/api/support", supportRoutes);
  app.use("/api/admin", adminRoutes);

  app.use("/api", (_req, res) => {
    res.status(404).json({ message: "المسار غير موجود." });
  });

  if (shouldServeClient) {
    app.use(express.static(clientDistDir, { maxAge: "1d", index: false }));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(clientDistDir, "index.html"));
    });
  }

  app.use(errorHandler);
  return { app, shouldServeClient };
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  const isProduction = process.env.NODE_ENV === "production";
  const allowInMemory = !isProduction || process.env.ALLOW_INMEMORY_DB === "true";

  if (!process.env.JWT_SECRET) {
    console.error("Missing JWT_SECRET in server/.env");
    process.exit(1);
  }
  const uniqueSecretChars = new Set(process.env.JWT_SECRET.trim()).size;
  if (
    process.env.JWT_SECRET.length < 32 ||
    process.env.JWT_SECRET.startsWith("replace_this") ||
    uniqueSecretChars < 8
  ) {
    console.error("JWT_SECRET is too weak. Put a high-entropy random value in environment (32+ characters).");
    process.exit(1);
  }
  if (!process.env.MONGODB_URI && !allowInMemory) {
    console.error("Missing MONGODB_URI in production environment.");
    process.exit(1);
  }
  if (isProduction) {
    if (!isConfiguredValue(process.env.ADMIN_EMAIL)) {
      logEvent("warn", "security_admin_email_unset", {
        detail: "Set ADMIN_EMAIL to your verified email to grant first Admin access."
      });
    }
    if (process.env.PAYPAL_MODE === "sandbox" && isPayPalConfigured()) {
      logEvent("warn", "billing_paypal_sandbox_in_production", {
        detail: "PAYPAL_MODE is set to sandbox in production."
      });
    }
    if (!isConfiguredValue(process.env.APP_URL) && !isConfiguredValue(process.env.RENDER_EXTERNAL_URL)) {
      logEvent("warn", "security_app_url_unset", {
        detail: "Set APP_URL to your public HTTPS domain."
      });
    }
  }

  const { app, shouldServeClient } = createApp();
  const port = process.env.PORT || 5000;
  let server;
  let mongod = null;

  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI is not set");
    }
    await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: allowInMemory ? 5000 : 10000
    });
    logEvent("info", "mongodb_connected");
  } catch (primaryError) {
    if (!allowInMemory) {
      logEvent("error", "mongodb_connect_failed", { detail: primaryError.message });
      process.exit(1);
    }
    logEvent("warn", "mongodb_primary_failed", { detail: primaryError.message });
    logEvent("info", "mongodb_starting_inmemory");
    try {
      const { MongoMemoryServer } = await import("mongodb-memory-server");
      mongod = await MongoMemoryServer.create();
      await mongoose.connect(mongod.getUri());
      logEvent("info", "mongodb_inmemory_connected");
    } catch (memError) {
      logEvent("error", "mongodb_inmemory_failed", { detail: memError.message });
      process.exit(1);
    }
  }

  server = app.listen(port, "0.0.0.0", async () => {
    await seedDefaultPlans();
    logEvent("info", "server_listening", { port, servingClient: shouldServeClient });
  });

  const shutdown = async (signal) => {
    logEvent("info", "server_shutting_down", { signal });
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await mongoose.connection.close();
    if (mongod) {
      await mongod.stop();
    }
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}
