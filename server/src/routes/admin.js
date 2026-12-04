import { Router } from "express";
import mongoose from "mongoose";
import User from "../models/User.js";
import Document from "../models/Document.js";
import Plan from "../models/Plan.js";
import Payment from "../models/Payment.js";
import AiUsageLog from "../models/AiUsageLog.js";
import AuditLog from "../models/AuditLog.js";
import SupportTicket from "../models/SupportTicket.js";
import { isProtectedOwner, requireAdmin, requireAuth, requireStaff, ROLE_RANK } from "../middleware/auth.js";
import { getConfiguredEnv } from "../utils/env.js";
import { getAllPlans, invalidatePlanCache } from "../utils/quota.js";
import { recordAudit } from "../utils/audit.js";

const router = Router();
router.use(requireAuth, requireStaff);

router.param("id", (req, res, next, id) => {
  if (!mongoose.isValidObjectId(id)) {
    return res.status(404).json({ message: "العنصر غير موجود." });
  }
  next();
});

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

router.get("/overview", requireAdmin, async (_req, res, next) => {
  try {
    const now = Date.now();
    const sevenDaysAgo = new Date(now - 7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(now - 30 * 24 * 60 * 60 * 1000);
    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);
    const startOfMonth = new Date(Date.UTC(startOfToday.getUTCFullYear(), startOfToday.getUTCMonth(), 1));

    const [
      totalUsers,
      activeUsers7d,
      newUsers30d,
      proUsers,
      businessUsers,
      cancelledSubscriptions,
      totalDocuments,
      storageAgg,
      revenueAgg,
      aiTotalAgg,
      aiMonthAgg,
      aiDayAgg,
      topAiUsersRaw,
      openTickets
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ lastActiveAt: { $gte: sevenDaysAgo } }),
      User.countDocuments({ createdAt: { $gte: thirtyDaysAgo } }),
      User.countDocuments({ plan: "pro", subscriptionStatus: { $ne: "expired" } }),
      User.countDocuments({ plan: "business", subscriptionStatus: { $ne: "expired" } }),
      User.countDocuments({ subscriptionStatus: "cancelled" }),
      Document.countDocuments(),
      Document.aggregate([{ $group: { _id: null, bytes: { $sum: "$fileSize" } } }]),
      Payment.aggregate([
        { $match: { status: { $in: ["paid", "completed"] } } },
        { $group: { _id: null, totalUsd: { $sum: "$amount" }, count: { $sum: 1 } } }
      ]),
      AiUsageLog.aggregate([
        {
          $group: {
            _id: null,
            requests: { $sum: 1 },
            tokens: { $sum: "$totalTokens" },
            costUsd: { $sum: "$estimatedCostUsd" }
          }
        }
      ]),
      AiUsageLog.aggregate([
        { $match: { createdAt: { $gte: startOfMonth } } },
        {
          $group: {
            _id: null,
            requests: { $sum: 1 },
            tokens: { $sum: "$totalTokens" },
            costUsd: { $sum: "$estimatedCostUsd" }
          }
        }
      ]),
      AiUsageLog.aggregate([
        { $match: { createdAt: { $gte: startOfToday } } },
        {
          $group: {
            _id: null,
            requests: { $sum: 1 },
            tokens: { $sum: "$totalTokens" },
            costUsd: { $sum: "$estimatedCostUsd" }
          }
        }
      ]),
      AiUsageLog.aggregate([
        { $match: { createdAt: { $gte: startOfMonth } } },
        {
          $group: {
            _id: "$owner",
            requests: { $sum: 1 },
            tokens: { $sum: "$totalTokens" },
            costUsd: { $sum: "$estimatedCostUsd" }
          }
        },
        { $sort: { costUsd: -1, tokens: -1 } },
        { $limit: 5 }
      ]),
      SupportTicket.countDocuments({ status: { $in: ["open", "in_progress"] } })
    ]);

    const userIds = topAiUsersRaw.map((u) => u._id).filter(Boolean);
    const userDocs = userIds.length
      ? await User.find({ _id: { $in: userIds } }).select("name email plan").lean()
      : [];
    const userMap = new Map(userDocs.map((u) => [String(u._id), u]));

    const paidActiveCount = proUsers + businessUsers;
    const conversionRate = totalUsers > 0 ? Number(((paidActiveCount / totalUsers) * 100).toFixed(1)) : 0;

    const aiTotal = aiTotalAgg[0] || { requests: 0, tokens: 0, costUsd: 0 };
    const aiMonth = aiMonthAgg[0] || { requests: 0, tokens: 0, costUsd: 0 };
    const aiDay = aiDayAgg[0] || { requests: 0, tokens: 0, costUsd: 0 };
    const budgetUsd = Number(process.env.AI_MONTHLY_BUDGET_USD) || 50;

    res.json({
      analytics: {
        totalUsers,
        activeUsers7d,
        newUsers30d,
        activePaidSubscriptions: paidActiveCount,
        proUsers,
        businessUsers,
        cancelledSubscriptions,
        conversionRate,
        totalRevenueUsd: Number((revenueAgg[0]?.totalUsd || 0).toFixed(2)),
        totalPayments: revenueAgg[0]?.count || 0,
        totalDocuments,
        totalStorageBytes: storageAgg[0]?.bytes || 0,
        openTickets
      },
      aiCosts: {
        totalRequests: aiTotal.requests,
        totalTokens: aiTotal.tokens,
        totalCostUsd: Number((aiTotal.costUsd || 0).toFixed(4)),
        monthlyRequests: aiMonth.requests,
        monthlyTokens: aiMonth.tokens,
        monthlyCostUsd: Number((aiMonth.costUsd || 0).toFixed(4)),
        dailyRequests: aiDay.requests,
        dailyTokens: aiDay.tokens,
        dailyCostUsd: Number((aiDay.costUsd || 0).toFixed(4)),
        avgCostPerRequestUsd:
          aiTotal.requests > 0 ? Number((aiTotal.costUsd / aiTotal.requests).toFixed(6)) : 0,
        monthlyBudgetUsd: budgetUsd,
        budgetAlert: aiMonth.costUsd >= budgetUsd * 0.8,
        topUsers: topAiUsersRaw.map((row) => {
          const u = userMap.get(String(row._id));
          return {
            userId: String(row._id),
            name: u?.name || "User",
            email: u?.email || "",
            plan: u?.plan || "free",
            requests: row.requests,
            tokens: row.tokens,
            costUsd: Number((row.costUsd || 0).toFixed(4))
          };
        })
      },
      system: {
        dbConnected: mongoose.connection.readyState === 1,
        uptimeSeconds: Math.round(process.uptime()),
        memoryRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        nodeVersion: process.version
      }
    });
  } catch (e) {
    next(e);
  }
});

router.get("/users", requireAdmin, async (req, res, next) => {
  try {
    const q = typeof req.query?.q === "string" ? req.query.q.trim() : "";
    if (q.length > 100) return res.status(400).json({ message: "عبارة البحث طويلة جداً." });
    const filter = {};
    if (q) {
      const re = new RegExp(escapeRegex(q), "i");
      filter.$or = [{ name: re }, { email: re }];
    }
    if (["free", "pro", "business"].includes(req.query?.plan)) {
      filter.plan = req.query.plan;
    }
    if (["active", "suspended"].includes(req.query?.status)) {
      filter.status = req.query.status;
    }

    const users = await User.find(filter)
      .select(
        "name email role status emailVerified plan subscriptionStatus proExpiresAt storageBytesUsed aiUsage monthlyAiUsage lastActiveAt createdAt"
      )
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    res.json({ users });
  } catch (e) {
    next(e);
  }
});

router.patch("/users/:id", requireAdmin, async (req, res, next) => {
  try {
    const target = await User.findById(req.params.id);
    if (!target) return res.status(404).json({ message: "المستخدم غير موجود." });

    const { role, status, plan, subscriptionStatus } = req.body || {};
    const assignableRoles = ["user", "premium", "support", "moderator", "admin", "super_admin"];
    if (role !== undefined && !assignableRoles.includes(role)) {
      return res.status(400).json({ message: "الرتبة المطلوبة غير صالحة." });
    }
    if (status !== undefined && !["active", "suspended"].includes(status)) {
      return res.status(400).json({ message: "حالة الحساب غير صالحة." });
    }
    if (plan !== undefined && !["free", "pro", "business"].includes(plan)) {
      return res.status(400).json({ message: "الخطة المطلوبة غير صالحة." });
    }
    if (subscriptionStatus !== undefined && !["active", "cancelled", "expired"].includes(subscriptionStatus)) {
      return res.status(400).json({ message: "حالة الاشتراك غير صالحة." });
    }
    if (isProtectedOwner(target)) {
      recordAudit({
        level: "warn",
        category: "security",
        action: "admin_owner_mutation_blocked",
        actor: req.userId,
        target: String(target._id),
        ip: req.ip
      });
      return res.status(403).json({ message: "لا يمكن لأي مسؤول تعديل حساب المالك الأساسي." });
    }

    const actorRank = ROLE_RANK[req.userRole] || 0;
    const targetRank = ROLE_RANK[target.role] || 1;
    if (String(target._id) !== String(req.userId) && targetRank >= actorRank) {
      return res.status(403).json({ message: "لا تملك صلاحية تعديل حساب برتبة مساوية أو أعلى من رتبتك." });
    }

    if (String(target._id) === String(req.userId)) {
      if (status === "suspended" || (role && role !== req.userRole)) {
        return res.status(400).json({ message: "لا يمكنك تعليق حسابك الإداري أو تغيير رتبتك." });
      }
    }

    if (role && assignableRoles.includes(role)) {
      const requestedRank = ROLE_RANK[role] || 1;
      if (req.userRole !== "owner" && requestedRank >= actorRank) {
        return res.status(403).json({ message: "لا يمكنك منح رتبة مساوية أو أعلى من رتبتك." });
      }
      target.role = role;
    }
    if (status && ["active", "suspended"].includes(status)) {
      if (status === "suspended" && target.status !== "suspended") {
        target.tokenVersion = Number(target.tokenVersion ?? 0) + 1;
      }
      target.status = status;
    }
    if (plan && ["free", "pro", "business"].includes(plan)) {
      target.plan = plan;
      if (plan === "free") target.proExpiresAt = null;
    }
    if (subscriptionStatus && ["active", "cancelled", "expired"].includes(subscriptionStatus)) {
      target.subscriptionStatus = subscriptionStatus;
    }

    await target.save();
    recordAudit({
      category: "admin",
      action: "admin_updated_user",
      actor: req.userId,
      target: String(target._id),
      meta: { role: target.role, status: target.status, plan: target.plan }
    });

    res.json({
      message: "تم تحديث بيانات المستخدم.",
      user: {
        _id: target._id,
        name: target.name,
        email: target.email,
        role: target.role,
        status: target.status,
        plan: target.plan,
        subscriptionStatus: target.subscriptionStatus
      }
    });
  } catch (e) {
    next(e);
  }
});

router.get("/plans", requireAdmin, async (_req, res, next) => {
  try {
    const plans = await getAllPlans();
    res.json({ plans });
  } catch (e) {
    next(e);
  }
});

router.put("/plans/:slug", requireAdmin, async (req, res, next) => {
  try {
    const slug = String(req.params.slug || "").trim();
    if (!["free", "pro", "business"].includes(slug)) {
      return res.status(400).json({ message: "معرّف الخطة غير صالح." });
    }

    const body = req.body || {};
    const update = {};
    for (const [field, maxLength] of [["nameAr", 80], ["nameEn", 80]]) {
      if (body[field] === undefined) continue;
      if (typeof body[field] !== "string" || body[field].trim().length > maxLength) {
        return res.status(400).json({ message: "اسم الخطة غير صالح." });
      }
      if (body[field].trim()) update[field] = body[field].trim();
    }

    const numericRules = [
      ["priceMonthly", 0, 10000, false],
      ["maxDocs", 1, 10000, true],
      ["maxFileSizeMb", 1, 15, true],
      ["maxStorageMb", 1, 1000000, true],
      ["dailyAiLimit", 1, 100000, true],
      ["monthlyAiLimit", 1, 1000000, true],
      ["monthlyTokenLimit", 1000, 100000000, true],
      ["maxTeamMembers", 1, 500, true]
    ];
    for (const [field, min, max, integer] of numericRules) {
      if (body[field] === undefined) continue;
      const raw = body[field];
      if (
        !(typeof raw === "number" || (typeof raw === "string" && raw.trim())) ||
        !Number.isFinite(Number(raw)) ||
        Number(raw) < min ||
        Number(raw) > max
      ) {
        return res.status(400).json({ message: "إحدى قيم إعدادات الخطة خارج النطاق المسموح." });
      }
      update[field] = integer ? Math.round(Number(raw)) : Number(raw);
    }
    if (body.ocrEnabled !== undefined && typeof body.ocrEnabled !== "boolean") {
      return res.status(400).json({ message: "قيمة OCR غير صالحة." });
    }
    if (typeof body.ocrEnabled === "boolean") update.ocrEnabled = body.ocrEnabled;

    const updated = await Plan.findOneAndUpdate({ slug }, { $set: update }, { new: true });
    if (!updated) return res.status(404).json({ message: "الخطة غير موجودة." });

    invalidatePlanCache();
    recordAudit({
      category: "admin",
      action: "admin_updated_plan",
      actor: req.userId,
      target: slug,
      meta: update
    });

    res.json({ message: "تم تحديث إعدادات الخطة بنجاح.", plan: updated });
  } catch (e) {
    next(e);
  }
});

router.get("/payments", requireAdmin, async (_req, res, next) => {
  try {
    const payments = await Payment.find()
      .populate("owner", "name email")
      .sort({ createdAt: -1 })
      .limit(80)
      .lean();
    res.json({ payments });
  } catch (e) {
    next(e);
  }
});

router.post("/payments/:id/refund", requireAdmin, async (req, res, next) => {
  try {
    const payment = await Payment.findById(req.params.id);
    if (!payment) return res.status(404).json({ message: "المعاملة غير موجودة." });
    if (payment.status === "refunded") {
      return res.status(400).json({ message: "تم تسجيل استرداد هذه المعاملة مسبقاً." });
    }

    const paymentOwner = await User.findById(payment.owner).select("role email emailVerified");
    if (isProtectedOwner(paymentOwner)) {
      recordAudit({
        level: "warn",
        category: "security",
        action: "admin_owner_refund_blocked",
        actor: req.userId,
        target: String(payment.owner),
        meta: { paymentId: String(payment._id) },
        ip: req.ip
      });
      return res.status(403).json({ message: "لا يمكن للمسؤولين إجراء استرداد على مدفوعات المالك الأساسي." });
    }

    payment.status = "refunded";
    payment.refundedAt = new Date();
    if (req.body?.reason !== undefined && (typeof req.body.reason !== "string" || req.body.reason.length > 250)) {
      return res.status(400).json({ message: "سبب الاسترداد غير صالح." });
    }
    if (req.body?.downgradeUser !== undefined && typeof req.body.downgradeUser !== "boolean") {
      return res.status(400).json({ message: "قيمة تغيير الخطة غير صالحة." });
    }
    payment.refundReason =
      typeof req.body?.reason === "string" ? req.body.reason.trim() : "Admin refund";
    await payment.save();

    if (req.body?.downgradeUser !== false) {
      const ownerGuard = { _id: payment.owner, role: { $ne: "owner" } };
      const configuredOwnerEmail = getConfiguredEnv("ADMIN_EMAIL").toLowerCase();
      if (configuredOwnerEmail) {
        ownerGuard.$nor = [{ email: configuredOwnerEmail, emailVerified: true }];
      }
      await User.updateOne(ownerGuard, {
        $set: { plan: "free", subscriptionStatus: "active", proExpiresAt: null }
      });
    }

    recordAudit({
      category: "billing",
      action: "admin_payment_refunded",
      actor: req.userId,
      target: String(payment._id),
      meta: { reason: payment.refundReason }
    });

    res.json({ message: "تم تسجيل استرداد المعاملة.", payment });
  } catch (e) {
    next(e);
  }
});

router.get("/logs", requireAdmin, async (req, res, next) => {
  try {
    const filter = {};
    if (["info", "warn", "error"].includes(req.query?.level)) filter.level = req.query.level;
    if (typeof req.query?.category === "string" && req.query.category) {
      if (req.query.category.length > 80) return res.status(400).json({ message: "التصنيف طويل جداً." });
      filter.category = req.query.category;
    }

    const logs = await AuditLog.find(filter)
      .populate("actor", "name email")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    res.json({ logs });
  } catch (e) {
    next(e);
  }
});

router.get("/support", async (_req, res, next) => {
  try {
    const tickets = await SupportTicket.find()
      .populate("owner", "name email plan")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json({ tickets });
  } catch (e) {
    next(e);
  }
});

router.patch("/support/:id", async (req, res, next) => {
  try {
    const ticket = await SupportTicket.findById(req.params.id);
    if (!ticket) return res.status(404).json({ message: "التذكرة غير موجودة." });

    const { status, adminReply } = req.body || {};
    if (status !== undefined && !["open", "in_progress", "resolved"].includes(status)) {
      return res.status(400).json({ message: "حالة التذكرة غير صالحة." });
    }
    if (adminReply !== undefined && (typeof adminReply !== "string" || adminReply.length > 3000)) {
      return res.status(400).json({ message: "الرد يجب ألا يتجاوز 3000 حرف." });
    }
    if (status && ["open", "in_progress", "resolved"].includes(status)) {
      ticket.status = status;
    }
    if (typeof adminReply === "string") {
      ticket.adminReply = adminReply.trim();
      ticket.repliedBy = req.userId;
      ticket.repliedAt = new Date();
    }

    await ticket.save();
    recordAudit({
      category: "support",
      action: "admin_replied_ticket",
      actor: req.userId,
      target: String(ticket._id),
      meta: { status: ticket.status }
    });

    res.json({ message: "تم تحديث التذكرة بنجاح.", ticket });
  } catch (e) {
    next(e);
  }
});

export default router;
