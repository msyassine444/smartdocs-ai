import { getConfiguredEnv } from "./env.js";
import { logEvent } from "./logger.js";

export function isPayPalConfigured() {
  return Boolean(
    getConfiguredEnv("PAYPAL_CLIENT_ID") &&
      getConfiguredEnv("PAYPAL_CLIENT_SECRET")
  );
}

export function getPayPalMode() {
  return getConfiguredEnv("PAYPAL_MODE", "sandbox").toLowerCase() === "live" ? "live" : "sandbox";
}

function getPayPalBaseUrl() {
  return getPayPalMode() === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";
}

function getPublicAppUrl() {
  const firstOrigin = (process.env.CLIENT_ORIGIN || "http://localhost:5173")
    .split(",")[0]
    .trim();
  return (
    getConfiguredEnv("APP_URL") ||
    getConfiguredEnv("RENDER_EXTERNAL_URL") ||
    firstOrigin ||
    "http://localhost:5173"
  ).replace(/\/+$/, "");
}

async function getPayPalAccessToken() {
  const clientId = getConfiguredEnv("PAYPAL_CLIENT_ID");
  const clientSecret = getConfiguredEnv("PAYPAL_CLIENT_SECRET");
  if (!clientId || !clientSecret) {
    const err = new Error("بوابة الدفع PayPal غير مفعّلة بعد على الخادم.");
    err.status = 503;
    err.expose = true;
    throw err;
  }

  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const res = await fetch(`${getPayPalBaseUrl()}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: "grant_type=client_credentials"
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    logEvent("error", "paypal_auth_failed", { status: res.status, detail: data?.error_description });
    const err = new Error("تعذّر الاتصال ببوابة PayPal. تحقق من بيانات التاجر.");
    err.status = 502;
    err.expose = true;
    throw err;
  }

  return data.access_token;
}

export async function createPayPalOrder({ userId, amountUsd, planId = "pro", description = null }) {
  const token = await getPayPalAccessToken();
  const baseUrl = getPublicAppUrl();
  const value = Number(amountUsd || 9).toFixed(2);
  const safePlan = planId === "business" ? "business" : "pro";

  const res = await fetch(`${getPayPalBaseUrl()}/v2/checkout/orders`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [
        {
          reference_id: `smartdocs-${safePlan}-monthly`,
          custom_id: `${String(userId)}:${safePlan}`,
          description: description || `SmartDocs AI — ${safePlan.toUpperCase()} Plan (30 Days)`,
          amount: {
            currency_code: "USD",
            value
          }
        }
      ],
      application_context: {
        brand_name: "SmartDocs AI",
        shipping_preference: "NO_SHIPPING",
        user_action: "PAY_NOW",
        return_url: `${baseUrl}/?paypal=success`,
        cancel_url: `${baseUrl}/?paypal=cancel`
      }
    })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.id) {
    logEvent("error", "paypal_create_order_failed", { status: res.status, detail: data?.message });
    const err = new Error("تعذّر إنشاء طلب الدفع عبر PayPal.");
    err.status = 502;
    err.expose = true;
    throw err;
  }

  const approvalUrl = (data.links || []).find((l) => l.rel === "approve")?.href;
  if (!approvalUrl) {
    const err = new Error("لم يتم استلام رابط الدفع من PayPal.");
    err.status = 502;
    err.expose = true;
    throw err;
  }

  logEvent("info", "paypal_order_created", { userId: String(userId), orderId: data.id, mode: getPayPalMode() });
  return { orderId: data.id, approvalUrl };
}

export async function capturePayPalOrder(orderId) {
  if (typeof orderId !== "string" || !/^[A-Za-z0-9_-]{8,40}$/.test(orderId.trim())) {
    const err = new Error("معرّف طلب PayPal غير صالح.");
    err.status = 400;
    err.expose = true;
    throw err;
  }

  const token = await getPayPalAccessToken();
  const res = await fetch(`${getPayPalBaseUrl()}/v2/checkout/orders/${encodeURIComponent(orderId.trim())}/capture`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    }
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    logEvent("error", "paypal_capture_failed", { status: res.status, orderId, detail: data?.message });
    const err = new Error("تعذّر تأكيد عملية الدفع في PayPal.");
    err.status = 402;
    err.expose = true;
    throw err;
  }

  return data;
}
