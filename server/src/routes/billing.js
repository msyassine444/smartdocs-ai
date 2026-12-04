import crypto from "node:crypto";
import { Router } from "express";
import { isValidObjectId } from "mongoose";
import User from "../models/User.js";
import Document from "../models/Document.js";
import Payment from "../models/Payment.js";
import WebhookEvent from "../models/WebhookEvent.js";
import { requireAuth } from "../middleware/auth.js";
import { buildPublicUser } from "./auth.js";
import { getAllPlans, getEffectivePlan, getPlanLimits } from "../utils/quota.js";
import { getConfiguredEnv } from "../utils/env.js";
import { recordAudit } from "../utils/audit.js";
import { getRegisteredGateways } from "../utils/paymentRegistry.js";
import {
  constructStripeWebhookEvent,
  createCheckoutSession,
  isStripeConfigured
} from "../utils/stripe.js";
import {
  capturePayPalOrder,
  createPayPalOrder,
  isPayPalConfigured
} from "../utils/paypal.js";
import {
  createBlokbayPayment,
  getBlokbayPayment,
  isBlokbayConfigured,
  isBlokbayWebhookConfigured,
  verifyBlokbayWebhookSignature
} from "../utils/blokbay.js";

const router = Router();
router.param("id", (_req, res, next, id) => {
  if (!isValidObjectId(id)) return res.status(404).json({ message: "الفاتورة غير موجودة." });
  next();
});
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function normalizeTargetPlan(rawPlan) {
  return rawPlan === "pro" || rawPlan === "business" ? rawPlan : null;
}

function makeInvoiceNumber() {
  return `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${crypto
    .randomBytes(3)
    .toString("hex")
    .toUpperCase()}`;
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

export async function getPlansCatalog() {
  const dbPlans = await getAllPlans();
  return dbPlans.map((p) => ({
    id: p.slug,
    slug: p.slug,
    name: p.nameAr,
    nameAr: p.nameAr,
    nameEn: p.nameEn,
    priceMonthly: Number(p.priceMonthly) || 0,
    currency: p.currency || "USD",
    maxDocsPerUser: Number(p.maxDocs) || 25,
    maxFileSizeMb: Number(p.maxFileSizeMb) || 10,
    maxStorageMb: Number(p.maxStorageMb) || 100,
    dailyAiLimit: Number(p.dailyAiLimit) || 50,
    monthlyAiLimit: Number(p.monthlyAiLimit) || 1000,
    monthlyTokenLimit: Number(p.monthlyTokenLimit) || 500000,
    maxTeamMembers: Number(p.maxTeamMembers) || 1,
    features: p.featuresAr || [],
    featuresAr: p.featuresAr || [],
    featuresEn: p.featuresEn || []
  }));
}

async function finalizeBlokbayPaymentPaid({ payment, blokbayData }) {
  if (!payment || !blokbayData || blokbayData.status !== "paid") {
    return { upgraded: false, payment };
  }

  const paidAmount = Number(blokbayData.amount || 0);
  const paidCurrency = String(blokbayData.currency || "USD").toUpperCase();
  if (
    paidCurrency !== String(payment.currency || "USD").toUpperCase() ||
    paidAmount + 0.01 < Number(payment.amount)
  ) {
    const err = new Error("قيمة الدفع المستلمة لا تطابق قيمة الطلب.");
    err.status = 400;
    err.expose = true;
    throw err;
  }

  const user = await User.findById(payment.owner);
  if (!user) return { upgraded: false, payment };

  const targetPlan = normalizeTargetPlan(payment.plan);
  if (!targetPlan) return { upgraded: false, payment };
  const now = Date.now();
  const baseTime =
    user.plan === targetPlan && user.proExpiresAt && new Date(user.proExpiresAt).getTime() > now
      ? new Date(user.proExpiresAt).getTime()
      : now;
  const periodStart = new Date(now);
  const periodEnd = new Date(baseTime + THIRTY_DAYS_MS);

  const transitioned = await Payment.findOneAndUpdate(
    { _id: payment._id, status: { $ne: "paid" } },
    {
      $set: {
        status: "paid",
        invoiceNumber: payment.invoiceNumber || makeInvoiceNumber(),
        externalId: blokbayData.id || payment.externalId,
        coin: blokbayData.coin || null,
        network: blokbayData.network || null,
        txHash: blokbayData.tx || null,
        paidAt: blokbayData.paid_at ? new Date(blokbayData.paid_at) : new Date(now),
        periodStart,
        periodEnd
      }
    },
    { new: true }
  );

  if (!transitioned) {
    return { upgraded: false, payment: await Payment.findById(payment._id) };
  }

  user.plan = targetPlan;
  user.subscriptionStatus = "active";
  user.proExpiresAt = periodEnd;
  await user.save();

  recordAudit({
    category: "billing",
    action: "user_upgraded_blokbay",
    actor: user._id,
    target: String(transitioned._id),
    meta: { plan: targetPlan, coin: transitioned.coin, network: transitioned.network, amount: paidAmount }
  });

  return { upgraded: true, payment: transitioned };
}

router.get("/plans", async (_req, res, next) => {
  try {
    const [plans, gateways] = await Promise.all([getPlansCatalog(), Promise.resolve(getRegisteredGateways())]);
    res.json({
      billingConfigured: gateways.billingConfigured,
      gateways,
      plans
    });
  } catch (e) {
    next(e);
  }
});

router.get("/history", requireAuth, async (req, res, next) => {
  try {
    const payments = await Payment.find({ owner: req.userId })
      .sort({ createdAt: -1 })
      .limit(20)
      .select(
        "provider externalId reference invoiceNumber amount currency plan status paymentUrl coin network txHash expiresAt paidAt refundedAt refundReason periodStart periodEnd createdAt"
      )
      .lean();
    res.json({ payments });
  } catch (e) {
    next(e);
  }
});

router.get("/invoice/:id", requireAuth, async (req, res, next) => {
  try {
    const payment = await Payment.findOne({ _id: req.params.id, owner: req.userId }).lean();
    if (!payment) return res.status(404).json({ message: "الفاتورة غير موجودة." });
    const user = await User.findById(req.userId).select("name email").lean();
    res.json({
      invoice: {
        invoiceNumber: payment.invoiceNumber || `INV-${String(payment._id).slice(-6).toUpperCase()}`,
        customerName: user?.name || "",
        customerEmail: user?.email || "",
        ...payment
      }
    });
  } catch (e) {
    next(e);
  }
});

router.post("/cancel", requireAuth, async (req, res, next) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ message: "المستخدم غير موجود." });
    const effective = getEffectivePlan(user);
    if (effective === "free") {
      return res.status(400).json({ message: "أنت بالفعل على الباقة المجانية." });
    }

    user.subscriptionStatus = "cancelled";
    await user.save();

    recordAudit({ category: "billing", action: "subscription_cancelled", actor: user._id, ip: req.ip });
    const docCount = await Document.countDocuments({ owner: req.userId });
    res.json({
      message: user.proExpiresAt
        ? "تم إلغاء التجديد؛ ستبقى باقتك فعالة حتى نهاية الفترة المدفوعة."
        : "تم إلغاء الاشتراك بنجاح.",
      user: await buildPublicUser(user, docCount)
    });
  } catch (e) {
    next(e);
  }
});

router.post("/downgrade", requireAuth, async (req, res, next) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ message: "المستخدم غير موجود." });

    user.plan = "free";
    user.subscriptionStatus = "active";
    user.proExpiresAt = null;
    await user.save();

    recordAudit({ category: "billing", action: "subscription_downgraded_free", actor: user._id, ip: req.ip });
    const docCount = await Document.countDocuments({ owner: req.userId });
    res.json({
      message: "تم تحويل حسابك إلى الباقة المجانية.",
      user: await buildPublicUser(user, docCount)
    });
  } catch (e) {
    next(e);
  }
});

router.post("/blokbay/create-payment", requireAuth, async (req, res, next) => {
  try {
    if (!isBlokbayConfigured()) {
      return res.status(503).json({
        message: "بوابة الدفع بالعملات الرقمية (Blokbay) غير مفعّلة بعد على الخادم."
      });
    }

    const targetPlan = normalizeTargetPlan(req.body?.planId);
    if (!targetPlan) return res.status(400).json({ message: "الخطة المطلوبة غير صالحة." });
    const planLimits = await getPlanLimits(targetPlan);
    const amountUsd = planLimits.priceMonthly;
    if (amountUsd <= 0) {
      return res.status(400).json({ message: "سعر الخطة المحددة غير صالح للدفع." });
    }

    const user = await User.findById(req.userId).select("email plan proExpiresAt subscriptionStatus").lean();
    if (!user) return res.status(404).json({ message: "المستخدم غير موجود." });
    if (getEffectivePlan(user) === targetPlan && !user.proExpiresAt) {
      return res.status(400).json({ message: "أنت مشترك بالفعل في هذه الباقة." });
    }

    const reference = `sd_${String(req.userId).slice(-8)}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const baseUrl = getPublicAppUrl();

    const payment = await Payment.create({
      owner: req.userId,
      provider: "blokbay",
      reference,
      amount: amountUsd,
      currency: planLimits.currency || "USD",
      plan: targetPlan,
      status: "pending"
    });

    try {
      const bp = await createBlokbayPayment({
        reference,
        amountUsd,
        description: `SmartDocs AI — ${planLimits.nameEn} Plan (30 Days)`,
        customerEmail: user.email,
        urlSuccess: `${baseUrl}/?blokbay=success&ref=${encodeURIComponent(reference)}`,
        urlCancel: `${baseUrl}/?blokbay=cancel&ref=${encodeURIComponent(reference)}`
      });

      payment.externalId = bp.id;
      payment.paymentUrl = bp.url;
      payment.expiresAt = bp.expires_at ? new Date(bp.expires_at) : null;
      await payment.save();

      res.status(201).json({
        paymentId: payment._id,
        blokbayId: bp.id,
        reference,
        plan: targetPlan,
        paymentUrl: bp.url,
        status: payment.status,
        expiresAt: payment.expiresAt
      });
    } catch (apiErr) {
      payment.status = "failed";
      await payment.save().catch(() => {});
      throw apiErr;
    }
  } catch (e) {
    next(e);
  }
});

router.get("/blokbay/status/:reference", requireAuth, async (req, res, next) => {
  try {
    const reference = String(req.params.reference || "").trim();
    if (!reference) return res.status(400).json({ message: "مرجع الدفع مطلوب." });

    let payment = await Payment.findOne({
      owner: req.userId,
      provider: "blokbay",
      reference
    });
    if (!payment) return res.status(404).json({ message: "لم يتم العثور على طلب الدفع." });

    if (payment.status === "pending" && payment.externalId && isBlokbayConfigured()) {
      try {
        const remote = await getBlokbayPayment(payment.externalId);
        if (remote.status === "paid") {
          const result = await finalizeBlokbayPaymentPaid({ payment, blokbayData: remote });
          payment = result.payment;
        } else if (remote.status === "expired") {
          payment =
            (await Payment.findOneAndUpdate(
              { _id: payment._id, status: "pending" },
              { $set: { status: "expired" } },
              { new: true }
            )) || payment;
        } else if (remote.status === "failed") {
          payment =
            (await Payment.findOneAndUpdate(
              { _id: payment._id, status: "pending" },
              { $set: { status: "failed" } },
              { new: true }
            )) || payment;
        }
      } catch (err) {
        recordAudit({
          level: "warn",
          category: "billing",
          action: "blokbay_status_poll_error",
          actor: req.userId,
          meta: { reference, detail: err.message }
        });
      }
    }

    const [user, docCount] = await Promise.all([
      User.findById(req.userId).select(
        "name email role status emailVerified plan subscriptionStatus proExpiresAt storageBytesUsed aiUsage monthlyAiUsage"
      ),
      Document.countDocuments({ owner: req.userId })
    ]);

    res.json({
      payment,
      user: user ? await buildPublicUser(user, docCount) : null
    });
  } catch (e) {
    next(e);
  }
});

router.post("/paypal/create-order", requireAuth, async (req, res, next) => {
  try {
    if (!isPayPalConfigured()) {
      return res.status(503).json({
        message: "بوابة PayPal غير مفعّلة بعد على الخادم."
      });
    }

    const targetPlan = normalizeTargetPlan(req.body?.planId);
    if (!targetPlan) return res.status(400).json({ message: "الخطة المطلوبة غير صالحة." });
    const planLimits = await getPlanLimits(targetPlan);
    const user = await User.findById(req.userId).select("plan proExpiresAt subscriptionStatus").lean();
    if (!user) return res.status(404).json({ message: "المستخدم غير موجود." });
    if (getEffectivePlan(user) === targetPlan && !user.proExpiresAt) {
      return res.status(400).json({ message: "أنت مشترك بالفعل في هذه الباقة." });
    }

    const order = await createPayPalOrder({
      userId: req.userId,
      amountUsd: planLimits.priceMonthly,
      planId: targetPlan,
      description: `SmartDocs AI — ${planLimits.nameEn} Plan (30 Days)`
    });
    res.json(order);
  } catch (e) {
    next(e);
  }
});

router.post("/paypal/capture-order", requireAuth, async (req, res, next) => {
  try {
    if (!isPayPalConfigured()) {
      return res.status(503).json({ message: "بوابة PayPal غير مفعّلة بعد على الخادم." });
    }

    const orderId = typeof req.body?.orderId === "string" ? req.body.orderId.trim() : "";
    if (!orderId || orderId.length > 255 || !/^[A-Za-z0-9_-]+$/.test(orderId)) {
      return res.status(400).json({ message: "معرّف طلب PayPal غير صالح." });
    }

    const existing = await Payment.findOne({ provider: "paypal", externalId: orderId });
    if (existing) {
      if (String(existing.owner) !== String(req.userId)) {
        return res.status(403).json({ message: "هذا الطلب لا يخص حسابك." });
      }
      const [user, docCount] = await Promise.all([
        User.findById(req.userId).select(
          "name email role status emailVerified plan subscriptionStatus proExpiresAt storageBytesUsed aiUsage monthlyAiUsage"
        ),
        Document.countDocuments({ owner: req.userId })
      ]);
      return res.json({
        message: "الباقة مفعّلة بالفعل لهذا الدفع.",
        user: await buildPublicUser(user, docCount),
        payment: existing
      });
    }

    const captureData = await capturePayPalOrder(orderId);
    if (captureData.status !== "COMPLETED") {
      return res.status(402).json({ message: "لم تكتمل عملية الدفع في PayPal بعد." });
    }

    const unit = captureData.purchase_units?.[0];
    const [customUserId, customPlan] = String(unit?.custom_id || "").split(":");
    if (customUserId && customUserId !== String(req.userId)) {
      return res.status(403).json({ message: "هذا الدفع لا يطابق حسابك الحالي." });
    }

    const targetPlan = normalizeTargetPlan(customPlan);
    if (!targetPlan) return res.status(400).json({ message: "الخطة المرتبطة بطلب الدفع غير صالحة." });
    const planLimits = await getPlanLimits(targetPlan);
    const captureItem = unit?.payments?.captures?.[0];
    const paidAmount = Number(captureItem?.amount?.value || 0);
    const paidCurrency = captureItem?.amount?.currency_code || "USD";

    if (paidCurrency !== "USD" || paidAmount + 0.01 < planLimits.priceMonthly) {
      return res.status(400).json({ message: "قيمة الدفع المستلمة لا تطابق سعر الباقة المحددة." });
    }

    const currentUser = await User.findById(req.userId);
    if (!currentUser) return res.status(404).json({ message: "المستخدم غير موجود." });

    const now = Date.now();
    const baseTime =
      currentUser.plan === targetPlan &&
      currentUser.proExpiresAt &&
      new Date(currentUser.proExpiresAt).getTime() > now
        ? new Date(currentUser.proExpiresAt).getTime()
        : now;
    const periodStart = new Date(now);
    const periodEnd = new Date(baseTime + THIRTY_DAYS_MS);

    const payment = await Payment.create({
      owner: req.userId,
      provider: "paypal",
      externalId: orderId,
      invoiceNumber: makeInvoiceNumber(),
      amount: paidAmount,
      currency: paidCurrency,
      plan: targetPlan,
      status: "paid",
      paidAt: new Date(now),
      periodStart,
      periodEnd
    });

    currentUser.plan = targetPlan;
    currentUser.subscriptionStatus = "active";
    currentUser.proExpiresAt = periodEnd;
    await currentUser.save();

    const docCount = await Document.countDocuments({ owner: req.userId });
    recordAudit({
      category: "billing",
      action: "user_upgraded_paypal",
      actor: req.userId,
      target: String(payment._id),
      meta: { orderId, plan: targetPlan, amount: paidAmount }
    });

    res.json({
      message: "تم تأكيد الدفع عبر PayPal وتفعيل الباقة بنجاح!",
      user: await buildPublicUser(currentUser, docCount),
      payment
    });
  } catch (e) {
    next(e);
  }
});

router.post("/checkout", requireAuth, async (req, res, next) => {
  try {
    if (!isStripeConfigured()) {
      return res.status(503).json({
        message: "الدفع بالبطاقة (Stripe) غير مفعّل بعد على الخادم."
      });
    }

    const targetPlan = normalizeTargetPlan(req.body?.planId);
    if (!targetPlan) return res.status(400).json({ message: "الخطة المطلوبة غير صالحة." });
    const planLimits = await getPlanLimits(targetPlan);
    const user = await User.findById(req.userId)
      .select("email plan proExpiresAt subscriptionStatus stripeCustomerId")
      .lean();
    if (!user) return res.status(404).json({ message: "المستخدم غير موجود." });
    if (getEffectivePlan(user) === targetPlan && !user.proExpiresAt) {
      return res.status(400).json({ message: "أنت مشترك بالفعل في هذه الباقة." });
    }

    const { url } = await createCheckoutSession({
      userId: req.userId,
      email: user.email,
      stripeCustomerId: user.stripeCustomerId,
      planId: targetPlan,
      planName: `SmartDocs AI — ${planLimits.nameEn}`,
      amountUsd: planLimits.priceMonthly
    });
    res.json({ checkoutUrl: url });
  } catch (e) {
    next(e);
  }
});

export async function handleBlokbayWebhook(req, res) {
  if (!isBlokbayWebhookConfigured()) {
    return res.status(503).json({ message: "Blokbay webhook secret is not configured." });
  }

  const signatureHeader = req.get("Blokbay-Signature");
  const verification = verifyBlokbayWebhookSignature({
    rawBody: req.body,
    signatureHeader
  });

  if (!verification.valid) {
    recordAudit({
      level: "warn",
      category: "security",
      action: "blokbay_webhook_invalid_signature",
      ip: req.ip,
      meta: { reason: verification.reason }
    });
    return res.status(401).json({ message: "Invalid Blokbay webhook signature." });
  }

  let payload;
  try {
    const rawText = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : String(req.body || "");
    payload = JSON.parse(rawText);
  } catch {
    return res.status(400).json({ message: "Invalid JSON payload." });
  }

  const eventType = String(req.get("Blokbay-Event-Type") || payload?.type || "");
  const eventId = String(req.get("Blokbay-Event-Id") || payload?.id || "");

  if (eventType === "ping") {
    return res.json({ ok: true, pong: true });
  }

  const expectedPublicKey = getConfiguredEnv("BLOKBAY_PUBLIC_KEY");
  if (expectedPublicKey && payload?.account && payload.account !== expectedPublicKey) {
    return res.status(403).json({ message: "Webhook account mismatch." });
  }

  if (eventId) {
    const alreadyProcessed = await WebhookEvent.findOne({ provider: "blokbay", eventId }).lean();
    if (alreadyProcessed) {
      return res.json({ received: true, duplicate: true });
    }
  }

  try {
    const data = payload?.data || {};
    const matchConditions = [];
    if (data.id) matchConditions.push({ provider: "blokbay", externalId: String(data.id) });
    if (data.reference) matchConditions.push({ provider: "blokbay", reference: String(data.reference) });

    const payment = matchConditions.length ? await Payment.findOne({ $or: matchConditions }) : null;

    if (payment) {
      if (eventType === "payment.paid" || data.status === "paid") {
        await finalizeBlokbayPaymentPaid({ payment, blokbayData: { ...data, status: "paid" } });
      } else if (eventType === "payment.expired" || data.status === "expired") {
        await Payment.updateOne({ _id: payment._id, status: "pending" }, { $set: { status: "expired" } });
      } else if (eventType === "payment.failed" || data.status === "failed") {
        await Payment.updateOne({ _id: payment._id, status: "pending" }, { $set: { status: "failed" } });
      }
    }

    if (eventId) {
      await WebhookEvent.create({ provider: "blokbay", eventId, eventType }).catch((err) => {
        if (err?.code !== 11000) throw err;
      });
    }

    return res.json({ received: true });
  } catch (err) {
    recordAudit({
      level: "error",
      category: "billing",
      action: "blokbay_webhook_processing_failed",
      meta: { detail: err.message, eventId, eventType }
    });
    const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 500 ? err.status : 500;
    return res.status(status).json({
      message: status < 500 && err.expose
        ? err.message
        : "تعذّر معالجة إشعار الدفع."
    });
  }
}

export async function handleStripeWebhook(req, res) {
  const sig = req.headers["stripe-signature"];
  let event;
  try {
    event = constructStripeWebhookEvent(req.body, sig);
  } catch (err) {
    return res.status(err.status || 400).json({ message: err.message });
  }

  try {
    if (event.id) {
      const exists = await WebhookEvent.findOne({ provider: "stripe", eventId: event.id }).lean();
      if (exists) return res.json({ received: true, duplicate: true });
    }

    if (event.type === "checkout.session.completed") {
      const session = event.data.object;
      const userId = session.client_reference_id || session.metadata?.userId;
      const targetPlan = normalizeTargetPlan(session.metadata?.planId);
      if (userId && targetPlan) {
        await User.findByIdAndUpdate(userId, {
          plan: targetPlan,
          subscriptionStatus: "active",
          proExpiresAt: null,
          ...(session.customer ? { stripeCustomerId: String(session.customer) } : {})
        });
        await Payment.updateOne(
          { provider: "stripe", externalId: String(session.id) },
          {
            $setOnInsert: {
              owner: userId,
              provider: "stripe",
              externalId: String(session.id),
              invoiceNumber: makeInvoiceNumber(),
              amount: Number(session.amount_total || 900) / 100,
              currency: String(session.currency || "usd").toUpperCase(),
              plan: targetPlan,
              status: "paid",
              paidAt: new Date(),
              periodStart: new Date()
            }
          },
          { upsert: true }
        );
        recordAudit({ category: "billing", action: "user_upgraded_stripe", actor: userId, meta: { plan: targetPlan } });
      }
    } else if (event.type === "customer.subscription.deleted") {
      const sub = event.data.object;
      if (sub.customer) {
        await User.updateOne(
          { stripeCustomerId: String(sub.customer) },
          { plan: "free", subscriptionStatus: "active", proExpiresAt: null }
        );
      }
    } else if (event.type === "customer.subscription.updated") {
      const sub = event.data.object;
      if (sub.customer) {
        const active = sub.status === "active" || sub.status === "trialing";
        await User.updateOne(
          { stripeCustomerId: String(sub.customer) },
          {
            subscriptionStatus: active ? "active" : "cancelled",
            ...(!active ? { plan: "free", proExpiresAt: null } : {})
          }
        );
      }
    }

    if (event.id) {
      await WebhookEvent.create({ provider: "stripe", eventId: event.id, eventType: event.type }).catch(
        (err) => {
          if (err?.code !== 11000) throw err;
        }
      );
    }

    return res.json({ received: true });
  } catch (err) {
    recordAudit({ level: "error", category: "billing", action: "stripe_webhook_failed", meta: { detail: err.message } });
    return res.status(500).json({ message: "Webhook processing failed" });
  }
}

export default router;
