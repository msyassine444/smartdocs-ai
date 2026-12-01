import mongoose from "mongoose";
import User from "../models/User.js";
import Document from "../models/Document.js";
import Plan, { DEFAULT_PLANS, seedDefaultPlans } from "../models/Plan.js";

const CACHE_TTL_MS = 30 * 1000;
let plansCache = null;
let plansCachedAt = 0;

export function invalidatePlanCache() {
  plansCache = null;
  plansCachedAt = 0;
}

export function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

export function currentMonthUtc() {
  return new Date().toISOString().slice(0, 7);
}

export function getNextDailyResetIso() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
}

export function getNextMonthlyResetIso() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
}

export function getEffectivePlan(user) {
  if (!user || (user.plan !== "pro" && user.plan !== "business")) return "free";
  if (user.subscriptionStatus === "expired") return "free";
  if (user.proExpiresAt && new Date(user.proExpiresAt).getTime() <= Date.now()) {
    return "free";
  }
  return user.plan;
}

/**
 * Synchronous fallback config (used when DB isn't connected in unit tests).
 */
export function getQuotaConfig(plan = "free") {
  const def = DEFAULT_PLANS.find((p) => p.slug === plan) || DEFAULT_PLANS[0];
  if (plan === "free") {
    const baseDocs = Math.max(1, Number(process.env.MAX_DOCS_PER_USER) || def.maxDocs);
    const baseAi = Math.max(1, Number(process.env.DAILY_AI_LIMIT_PER_USER) || def.dailyAiLimit);
    return {
      maxDocsPerUser: baseDocs,
      dailyAiLimit: baseAi,
      maxFileSizeMb: def.maxFileSizeMb,
      maxStorageMb: def.maxStorageMb,
      monthlyAiLimit: def.monthlyAiLimit,
      monthlyTokenLimit: def.monthlyTokenLimit,
      maxTeamMembers: def.maxTeamMembers
    };
  }
  return {
    maxDocsPerUser: def.maxDocs,
    dailyAiLimit: def.dailyAiLimit,
    maxFileSizeMb: def.maxFileSizeMb,
    maxStorageMb: def.maxStorageMb,
    monthlyAiLimit: def.monthlyAiLimit,
    monthlyTokenLimit: def.monthlyTokenLimit,
    maxTeamMembers: def.maxTeamMembers
  };
}

export async function getAllPlans() {
  if (mongoose.connection.readyState !== 1) {
    return DEFAULT_PLANS;
  }

  if (plansCache && Date.now() - plansCachedAt < CACHE_TTL_MS) {
    return plansCache;
  }

  let plans = await Plan.find({ isActive: true }).sort({ priceMonthly: 1 }).lean();
  if (!plans.length) {
    await seedDefaultPlans();
    plans = await Plan.find({ isActive: true }).sort({ priceMonthly: 1 }).lean();
  }
  if (!plans.length) return DEFAULT_PLANS;

  plansCache = plans;
  plansCachedAt = Date.now();
  return plans;
}

export async function getPlanLimits(planSlug = "free") {
  const plans = await getAllPlans();
  const match = plans.find((p) => p.slug === planSlug) || plans.find((p) => p.slug === "free") || DEFAULT_PLANS[0];
  return {
    slug: match.slug,
    nameAr: match.nameAr,
    nameEn: match.nameEn,
    priceMonthly: Number(match.priceMonthly) || 0,
    currency: match.currency || "USD",
    maxDocsPerUser: Number(match.maxDocs) || 25,
    maxFileSizeMb: Number(match.maxFileSizeMb) || 10,
    maxFileSizeBytes: (Number(match.maxFileSizeMb) || 10) * 1024 * 1024,
    maxStorageMb: Number(match.maxStorageMb) || 100,
    maxStorageBytes: (Number(match.maxStorageMb) || 100) * 1024 * 1024,
    dailyAiLimit: Number(match.dailyAiLimit) || 50,
    monthlyAiLimit: Number(match.monthlyAiLimit) || 1000,
    monthlyTokenLimit: Number(match.monthlyTokenLimit) || 500000,
    maxTeamMembers: Number(match.maxTeamMembers) || 1,
    ocrEnabled: match.ocrEnabled !== false
  };
}

export function getUserDailyUsed(user) {
  return user?.aiUsage?.date === todayUtc() ? Number(user.aiUsage.count) || 0 : 0;
}

export function getUserMonthlyUsed(user) {
  if (user?.monthlyAiUsage?.month !== currentMonthUtc()) {
    return { count: 0, tokens: 0 };
  }
  return {
    count: Number(user.monthlyAiUsage.count) || 0,
    tokens: Number(user.monthlyAiUsage.tokens) || 0
  };
}

export async function syncUserStorageBytes(userId) {
  const agg = await Document.aggregate([
    { $match: { owner: new mongoose.Types.ObjectId(String(userId)) } },
    { $group: { _id: null, totalBytes: { $sum: "$fileSize" }, count: { $sum: 1 } } }
  ]);
  const totalBytes = Number(agg?.[0]?.totalBytes) || 0;
  const docCount = Number(agg?.[0]?.count) || 0;
  await User.updateOne({ _id: userId }, { $set: { storageBytesUsed: totalBytes } }).catch(() => {});
  return { totalBytes, docCount };
}

export async function checkDocumentUploadLimits({ userId, incomingFileSize }) {
  const [user, usage] = await Promise.all([
    User.findById(userId).select("plan proExpiresAt subscriptionStatus").lean(),
    syncUserStorageBytes(userId)
  ]);
  if (!user) {
    return { allowed: false, status: 404, message: "المستخدم غير موجود." };
  }

  const effectivePlan = getEffectivePlan(user);
  const limits = await getPlanLimits(effectivePlan);

  if (usage.docCount >= limits.maxDocsPerUser) {
    return {
      allowed: false,
      status: 403,
      message: `وصلت إلى الحد الأقصى للمستندات (${limits.maxDocsPerUser}) في باقتك الحالية.`
    };
  }

  if (incomingFileSize > limits.maxFileSizeBytes) {
    return {
      allowed: false,
      status: 400,
      message: `حجم الملف يتجاوز الحد الأقصى المسموح لباقتك (${limits.maxFileSizeMb} ميغابايت).`
    };
  }

  if (usage.totalBytes + incomingFileSize > limits.maxStorageBytes) {
    return {
      allowed: false,
      status: 403,
      message: `تجاوزت مساحة التخزين المتاحة في باقتك (${limits.maxStorageMb} ميغابايت). احذف ملفاً قديماً أو قم بترقية الباقة.`
    };
  }

  return { allowed: true, limits, usage };
}

/**
 * Atomically consume one daily + monthly AI request for a user respecting their DB plan limits.
 */
export async function consumeDailyAiQuota(userId) {
  const user = await User.findById(userId)
    .select("plan proExpiresAt subscriptionStatus aiUsage monthlyAiUsage")
    .lean();
  if (!user) return { allowed: false, used: 0, limit: 0 };

  const effectivePlan = getEffectivePlan(user);
  const limits = await getPlanLimits(effectivePlan);
  const today = todayUtc();
  const month = currentMonthUtc();

  const updated = await User.findOneAndUpdate(
    {
      _id: userId,
      $and: [
        {
          $or: [
            { "aiUsage.date": { $ne: today } },
            { "aiUsage.date": today, "aiUsage.count": { $lt: limits.dailyAiLimit } }
          ]
        },
        {
          $or: [
            { "monthlyAiUsage.month": { $ne: month } },
            {
              "monthlyAiUsage.month": month,
              "monthlyAiUsage.count": { $lt: limits.monthlyAiLimit },
              "monthlyAiUsage.tokens": { $lt: limits.monthlyTokenLimit }
            }
          ]
        }
      ]
    },
    [
      {
        $set: {
          lastActiveAt: new Date(),
          aiUsage: {
            date: today,
            count: {
              $cond: [
                { $eq: ["$aiUsage.date", today] },
                { $add: [{ $ifNull: ["$aiUsage.count", 0] }, 1] },
                1
              ]
            }
          },
          monthlyAiUsage: {
            month,
            count: {
              $cond: [
                { $eq: ["$monthlyAiUsage.month", month] },
                { $add: [{ $ifNull: ["$monthlyAiUsage.count", 0] }, 1] },
                1
              ]
            },
            tokens: {
              $cond: [
                { $eq: ["$monthlyAiUsage.month", month] },
                { $ifNull: ["$monthlyAiUsage.tokens", 0] },
                0
              ]
            }
          }
        }
      }
    ],
    { new: true }
  ).select("aiUsage monthlyAiUsage");

  const monthly = getUserMonthlyUsed(updated || user);
  if (!updated) {
    const currentDaily = getUserDailyUsed(user);
    const reason =
      monthly.tokens >= limits.monthlyTokenLimit
        ? "token_limit"
        : monthly.count >= limits.monthlyAiLimit
          ? "monthly_limit"
          : "daily_limit";
    return {
      allowed: false,
      reason,
      used: currentDaily,
      limit: limits.dailyAiLimit,
      monthlyUsed: monthly.count,
      monthlyLimit: limits.monthlyAiLimit,
      monthlyTokens: monthly.tokens,
      monthlyTokenLimit: limits.monthlyTokenLimit
    };
  }

  return {
    allowed: true,
    used: getUserDailyUsed(updated),
    limit: limits.dailyAiLimit,
    monthlyUsed: monthly.count,
    monthlyLimit: limits.monthlyAiLimit,
    monthlyTokens: monthly.tokens,
    monthlyTokenLimit: limits.monthlyTokenLimit
  };
}

export async function recordAiTokenUsage(userId, tokens) {
  const addTokens = Math.max(0, Number(tokens) || 0);
  if (!addTokens) return;
  const month = currentMonthUtc();
  await User.findOneAndUpdate(
    { _id: userId, "monthlyAiUsage.month": month },
    { $inc: { "monthlyAiUsage.tokens": addTokens } }
  ).catch(() => {});
}

/**
 * Refund one daily + monthly AI request when the upstream AI call fails before streaming begins.
 */
export async function refundDailyAiQuota(userId) {
  const today = todayUtc();
  const month = currentMonthUtc();
  await Promise.all([
    User.findOneAndUpdate(
      { _id: userId, "aiUsage.date": today, "aiUsage.count": { $gt: 0 } },
      { $inc: { "aiUsage.count": -1 } }
    ).catch(() => {}),
    User.findOneAndUpdate(
      { _id: userId, "monthlyAiUsage.month": month, "monthlyAiUsage.count": { $gt: 0 } },
      { $inc: { "monthlyAiUsage.count": -1 } }
    ).catch(() => {})
  ]);
}
