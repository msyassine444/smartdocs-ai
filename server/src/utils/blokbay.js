import crypto from "node:crypto";
import { getConfiguredEnv } from "./env.js";
import { logEvent } from "./logger.js";

const DEFAULT_BLOKBAY_API_BASE = "https://blokbay.com/api/v1";

export const BLOKBAY_SUPPORTED_ASSETS = [
  { coin: "USDT", networks: ["Ethereum", "Polygon", "BNB Chain", "Base", "Arbitrum", "Solana"] },
  { coin: "USDC", networks: ["Ethereum", "Polygon", "BNB Chain", "Base", "Arbitrum", "Solana"] },
  { coin: "ETH", networks: ["Ethereum", "Base", "Arbitrum"] },
  { coin: "SOL", networks: ["Solana"] },
  { coin: "BTC", networks: ["Bitcoin"] }
];

export function isBlokbayConfigured() {
  return Boolean(getConfiguredEnv("BLOKBAY_SECRET_KEY"));
}

export function isBlokbayWebhookConfigured() {
  return Boolean(getConfiguredEnv("BLOKBAY_WEBHOOK_SECRET"));
}

function getBlokbayApiBase() {
  return getConfiguredEnv("BLOKBAY_API_BASE", DEFAULT_BLOKBAY_API_BASE).replace(/\/+$/, "");
}

/**
 * Create a payment session on Blokbay (POST /api/v1/payments).
 */
export async function createBlokbayPayment({
  reference,
  amountUsd,
  description,
  customerEmail,
  urlSuccess,
  urlCancel
}) {
  const secretKey = getConfiguredEnv("BLOKBAY_SECRET_KEY");
  if (!secretKey) {
    const err = new Error("بوابة الدفع Blokbay غير مفعّلة بعد على الخادم.");
    err.status = 503;
    err.expose = true;
    throw err;
  }

  const res = await fetch(`${getBlokbayApiBase()}/payments`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": reference
    },
    body: JSON.stringify({
      amount: Number(amountUsd).toFixed(2),
      currency: "USD",
      reference,
      description,
      customer_email: customerEmail,
      url_success: urlSuccess,
      url_cancel: urlCancel
    })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.id || !data?.url) {
    logEvent("error", "blokbay_create_payment_failed", {
      status: res.status,
      code: data?.error,
      detail: data?.message || data?.error
    });
    let message = "تعذّر إنشاء طلب الدفع عبر Blokbay.";
    let outStatus = 502;
    if (data?.error === "no_wallet") {
      message = "يجب إضافة عنوان محفظة لاستلام المدفوعات داخل إعدادات حسابك في Blokbay أولاً.";
      outStatus = 409;
    } else if (res.status === 401 || res.status === 403) {
      message = "مفتاح Blokbay السري (BLOKBAY_SECRET_KEY) غير صالح.";
      outStatus = 502;
    } else if (res.status === 400 && data?.message) {
      message = `رفض Blokbay الطلب: ${data.message}`;
      outStatus = 400;
    }
    const err = new Error(message);
    err.status = outStatus;
    err.expose = true;
    throw err;
  }

  logEvent("info", "blokbay_payment_created", {
    blokbayId: data.id,
    reference,
    test: Boolean(data.test)
  });

  return data;
}

/**
 * Retrieve a Blokbay payment directly from Blokbay API (GET /api/v1/payments/:id).
 */
export async function getBlokbayPayment(blokbayPaymentId) {
  const secretKey = getConfiguredEnv("BLOKBAY_SECRET_KEY");
  if (!secretKey) {
    const err = new Error("بوابة الدفع Blokbay غير مفعّلة بعد على الخادم.");
    err.status = 503;
    err.expose = true;
    throw err;
  }

  if (typeof blokbayPaymentId !== "string" || !/^[A-Za-z0-9_-]{6,80}$/.test(blokbayPaymentId.trim())) {
    const err = new Error("معرّف معاملة Blokbay غير صالح.");
    err.status = 400;
    err.expose = true;
    throw err;
  }

  const res = await fetch(`${getBlokbayApiBase()}/payments/${encodeURIComponent(blokbayPaymentId.trim())}`, {
    headers: {
      Authorization: `Bearer ${secretKey}`
    }
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.id) {
    logEvent("error", "blokbay_get_payment_failed", {
      status: res.status,
      blokbayId: blokbayPaymentId,
      detail: data?.message || data?.error
    });
    const err = new Error("تعذّر التحقق من حالة الدفع في Blokbay.");
    err.status = 502;
    err.expose = true;
    throw err;
  }

  return data;
}

/**
 * Parse Blokbay-Signature header (`t=<unix_seconds>,v1=<hex_hmac_sha256>`)
 * and verify HMAC-SHA256 over `<t>.<rawBody>` in constant time.
 */
export function verifyBlokbayWebhookSignature({
  rawBody,
  signatureHeader,
  secret = getConfiguredEnv("BLOKBAY_WEBHOOK_SECRET"),
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300
}) {
  if (!secret) {
    return { valid: false, reason: "webhook_secret_not_configured" };
  }
  if (typeof signatureHeader !== "string" || !signatureHeader.trim()) {
    return { valid: false, reason: "missing_signature_header" };
  }

  const rawText = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody || "");
  if (!rawText) {
    return { valid: false, reason: "empty_body" };
  }

  const parts = new Map();
  for (const segment of signatureHeader.split(",")) {
    const idx = segment.indexOf("=");
    if (idx <= 0) continue;
    const k = segment.slice(0, idx).trim();
    const v = segment.slice(idx + 1).trim();
    if (k && v) parts.set(k, v);
  }

  const timestampStr = parts.get("t");
  const v1Hex = parts.get("v1");
  if (!timestampStr || !v1Hex || !/^\d+$/.test(timestampStr) || !/^[a-fA-F0-9]{64}$/.test(v1Hex)) {
    return { valid: false, reason: "malformed_signature_header" };
  }

  const timestamp = Number(timestampStr);
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    return { valid: false, reason: "timestamp_out_of_tolerance" };
  }

  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(`${timestampStr}.${rawText}`)
    .digest("hex");

  const expectedBuf = Buffer.from(expectedHex, "hex");
  const actualBuf = Buffer.from(v1Hex.toLowerCase(), "hex");
  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    return { valid: false, reason: "signature_mismatch" };
  }

  return { valid: true, timestamp };
}
