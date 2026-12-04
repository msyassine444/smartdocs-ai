import crypto from "node:crypto";

const isProd = process.env.NODE_ENV === "production";

export function logEvent(level, message, meta = {}) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    message,
    ...meta
  };

  if (isProd) {
    const line = JSON.stringify(entry);
    if (level === "error") console.error(line);
    else console.log(line);
  } else {
    const extra = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : "";
    if (level === "error") console.error(`[${entry.level}] ${message}${extra}`);
    else console.log(`[${entry.level}] ${message}${extra}`);
  }
}

export function getSafeRequestPath(req) {
  const rawPath = typeof req?.path === "string"
    ? req.path
    : String(req?.originalUrl || "/").split("?")[0];
  return rawPath.slice(0, 2048);
}

export function reportError(err, context = {}) {
  logEvent("error", err?.message || "Unexpected error", {
    name: err?.name,
    status: err?.status,
    stack: isProd ? undefined : err?.stack,
    ...context
  });

  const webhook = process.env.ERROR_WEBHOOK_URL;
  if (webhook) {
    fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service: "smartdocs-ai",
        ts: new Date().toISOString(),
        message: err?.message || "Unexpected error",
        ...context
      })
    }).catch(() => {});
  }
}

export function requestLogger(req, res, next) {
  const requestId = req.headers["x-request-id"] || crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader("X-Request-Id", requestId);

  const startedAt = Date.now();
  res.on("finish", () => {
    if (req.path === "/api/health") return;
    logEvent("info", "http_request", {
      requestId,
      method: req.method,
      path: getSafeRequestPath(req),
      status: res.statusCode,
      durationMs: Date.now() - startedAt
    });
  });
  next();
}
