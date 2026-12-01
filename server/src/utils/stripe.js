import Stripe from "stripe";
import { logEvent } from "./logger.js";
import { getConfiguredEnv } from "./env.js";

export function isStripeConfigured() {
  return Boolean(getConfiguredEnv("STRIPE_SECRET_KEY"));
}

function getStripeClient() {
  const secretKey = getConfiguredEnv("STRIPE_SECRET_KEY");
  if (!secretKey) return null;
  return new Stripe(secretKey);
}

function getPublicAppUrl() {
  const firstOrigin = (process.env.CLIENT_ORIGIN || "http://localhost:5173")
    .split(",")[0]
    .trim();
  return (
    getConfiguredEnv("APP_URL") ||
    getConfiguredEnv("RENDER_EXTERNAL_URL") ||
    firstOrigin ||
    "http://localhost:5055"
  ).replace(/\/+$/, "");
}

/**
 * Create a Stripe Checkout session for upgrading a user to Pro or Business.
 */
export async function createCheckoutSession({
  userId,
  email,
  stripeCustomerId,
  planId = "pro",
  planName = "SmartDocs AI Pro",
  amountUsd = 9
}) {
  const stripe = getStripeClient();
  if (!stripe) {
    const err = new Error("بوابة الدفع بالبطاقة (Stripe) غير مفعّلة بعد.");
    err.status = 503;
    err.expose = true;
    throw err;
  }

  const safePlan = planId === "business" ? "business" : "pro";
  const configuredPriceId =
    safePlan === "business"
      ? getConfiguredEnv("STRIPE_BUSINESS_PRICE_ID")
      : getConfiguredEnv("STRIPE_PRO_PRICE_ID");

  const lineItem = configuredPriceId
    ? { price: configuredPriceId, quantity: 1 }
    : {
        price_data: {
          currency: "usd",
          product_data: { name: planName },
          unit_amount: Math.max(100, Math.round(Number(amountUsd || 9) * 100)),
          recurring: { interval: "month" }
        },
        quantity: 1
      };

  const baseUrl = getPublicAppUrl();
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    line_items: [lineItem],
    client_reference_id: String(userId),
    ...(stripeCustomerId ? { customer: stripeCustomerId } : { customer_email: email }),
    success_url: `${baseUrl}/?billing=success`,
    cancel_url: `${baseUrl}/?billing=cancel`,
    metadata: { userId: String(userId), planId: safePlan }
  });

  logEvent("info", "stripe_checkout_created", { userId: String(userId), planId: safePlan, sessionId: session.id });
  return { url: session.url };
}

export function constructStripeWebhookEvent(rawBody, signature) {
  const stripe = getStripeClient();
  const webhookSecret = getConfiguredEnv("STRIPE_WEBHOOK_SECRET");
  if (!stripe || !webhookSecret) {
    const err = new Error("Stripe webhook is not configured.");
    err.status = 503;
    err.expose = true;
    throw err;
  }
  return stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
}
