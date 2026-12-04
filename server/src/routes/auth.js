import crypto from "node:crypto";
import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import Document from "../models/Document.js";
import DocumentFile from "../models/DocumentFile.js";
import Message from "../models/Message.js";
import AiUsageLog from "../models/AiUsageLog.js";
import SupportTicket from "../models/SupportTicket.js";
import Organization from "../models/Organization.js";
import { requireAuth, syncEnvAdminRole } from "../middleware/auth.js";
import { forgotLimiter, loginLimiter, registerLimiter } from "../middleware/limits.js";
import {
  getEffectivePlan,
  getNextDailyResetIso,
  getNextMonthlyResetIso,
  getPlanLimits,
  getQuotaConfig,
  getUserDailyUsed,
  getUserMonthlyUsed,
  syncUserStorageBytes
} from "../utils/quota.js";
import {
  isEmailConfigured,
  sendPasswordResetEmail,
  sendVerificationEmail
} from "../utils/mailer.js";
import { recordAudit } from "../utils/audit.js";
import { issueSessionCookies, clearSessionCookies } from "../utils/session.js";

const router = Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

const isText = (v) => typeof v === "string";
const bad = (res, message) => res.status(400).json({ message });
const isNativeClient = (req) => req.get("X-Client-Type") === "native";
const isEmailVerificationRequired = () => {
  if (!isEmailConfigured()) return false;
  if (process.env.REQUIRE_EMAIL_VERIFICATION === "false") return false;
  if (process.env.REQUIRE_EMAIL_VERIFICATION === "true") return true;
  return process.env.NODE_ENV === "production";
};
const hashToken = (raw) => crypto.createHash("sha256").update(raw).digest("hex");
const makeTokenPair = () => {
  const raw = crypto.randomBytes(32).toString("hex");
  return { raw, hash: hashToken(raw) };
};
const signToken = (user) =>
  jwt.sign(
    { userId: user._id, tv: Number(user.tokenVersion ?? 0) },
    process.env.JWT_SECRET,
    { expiresIn: "12h", algorithm: "HS256" }
  );

export function publicUser(user, docCount = null, limits = null) {
  const plan = getEffectivePlan(user);
  const cfg = limits || getQuotaConfig(plan);
  const monthly = getUserMonthlyUsed(user);
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role || "user",
    status: user.status || "active",
    emailVerified: Boolean(user.emailVerified),
    plan,
    subscriptionStatus: plan === "free" ? "active" : user.subscriptionStatus || "active",
    proExpiresAt: plan !== "free" ? user.proExpiresAt || null : null,
    storageBytesUsed: Number(user.storageBytesUsed) || 0,
    quota: {
      dailyAiUsed: getUserDailyUsed(user),
      dailyAiLimit: cfg.dailyAiLimit,
      monthlyAiUsed: monthly.count,
      monthlyAiLimit: cfg.monthlyAiLimit || 1000,
      monthlyTokensUsed: monthly.tokens,
      monthlyTokenLimit: cfg.monthlyTokenLimit || 500000,
      maxDocsPerUser: cfg.maxDocsPerUser,
      maxFileSizeMb: cfg.maxFileSizeMb || 10,
      maxStorageMb: cfg.maxStorageMb || 100,
      maxTeamMembers: cfg.maxTeamMembers || 1,
      usageResetAt: getNextDailyResetIso(),
      monthResetAt: getNextMonthlyResetIso(),
      ...(docCount !== null ? { docCount } : {})
    }
  };
}

export async function buildPublicUser(user, docCount = null) {
  const effectivePlan = getEffectivePlan(user);
  const limits = await getPlanLimits(effectivePlan);
  return publicUser(user, docCount, limits);
}

router.post("/register", registerLimiter, async (req, res, next) => {
  try {
    const { name, email, password } = req.body || {};
    if (![name, email, password].every(isText)) return bad(res, "الاسم والبريد وكلمة المرور مطلوبة.");
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanName || cleanName.length > 80) return bad(res, "الاسم مطلوب (حتى 80 حرفاً).");
    if (cleanEmail.length > 254 || !EMAIL_RE.test(cleanEmail)) return bad(res, "البريد الإلكتروني غير صالح.");
    if (password.length < 8) return bad(res, "كلمة المرور يجب ألا تقل عن 8 أحرف.");
    if (password.length > 72) return bad(res, "كلمة المرور يجب ألا تزيد عن 72 حرفاً.");

    const exists = await User.findOne({ email: cleanEmail });
    if (exists) return res.status(409).json({ message: "هذا البريد الإلكتروني مسجّل مسبقاً." });

    const passwordHash = await bcrypt.hash(password, 12);
    const { raw, hash } = makeTokenPair();
    const user = await User.create({
      name: cleanName,
      email: cleanEmail,
      passwordHash,
      role: "user",
      status: "active",
      emailVerified: false,
      verificationTokenHash: hash,
      verificationExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
    });

    const mailResult = await sendVerificationEmail(user, raw).catch(() => ({ sent: false }));
    recordAudit({
      category: "auth",
      action: "user_registered",
      actor: user._id,
      ip: req.ip,
      meta: { verificationSent: mailResult.sent }
    });
    const requireVerify = isEmailVerificationRequired();

    if (requireVerify) {
      return res.status(201).json({
        verificationRequired: true,
        message: "تم إنشاء الحساب! يرجى تفعيل بريدك الإلكتروني عبر الرابط المرسل قبل تسجيل الدخول."
      });
    }

    if (!isNativeClient(req)) issueSessionCookies(res, signToken(user));
    res.status(201).json({
      ...(isNativeClient(req) ? { token: signToken(user) } : {}),
      user: await buildPublicUser(user, 0),
      verificationEmailSent: mailResult.sent
    });
  } catch (e) {
    next(e);
  }
});

router.post("/login", loginLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!isText(email) || !isText(password)) return bad(res, "البريد وكلمة المرور مطلوبان.");
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || cleanEmail.length > 254 || !EMAIL_RE.test(cleanEmail) || !password.length || password.length > 72) {
      return bad(res, "البريد أو كلمة المرور غير صالحين.");
    }
    const user = await User.findOne({ email: cleanEmail });
    const ok = await bcrypt.compare(password, user?.passwordHash || DUMMY_HASH);
    if (!user || !ok) {
      recordAudit({
        level: "warn",
        category: "security",
        action: "login_failed",
        ip: req.ip,
        meta: { email: cleanEmail }
      });
      return res.status(401).json({ message: "البريد أو كلمة المرور غير صحيحة." });
    }

    await syncEnvAdminRole(user);

    if (user.status === "suspended") {
      return res.status(403).json({ message: "تم تعليق هذا الحساب. تواصل مع الدعم الفني." });
    }

    if (isEmailVerificationRequired() && !user.emailVerified) {
      return res.status(403).json({
        message: "يرجى تفعيل بريدك الإلكتروني أولاً عبر الرابط المرسل إليك."
      });
    }

    user.lastActiveAt = new Date();
    await syncEnvAdminRole(user);
    await user.save().catch(() => {});

    const usage = await syncUserStorageBytes(user._id);
    user.storageBytesUsed = usage.totalBytes;

    if (!isNativeClient(req)) issueSessionCookies(res, signToken(user));
    res.json({
      ...(isNativeClient(req) ? { token: signToken(user) } : {}),
      user: await buildPublicUser(user, usage.docCount)
    });
  } catch (e) {
    next(e);
  }
});

router.post("/verify-email", async (req, res, next) => {
  try {
    const rawToken = isText(req.body?.token) ? req.body.token.trim() : "";
    if (!rawToken || rawToken.length > 128) return bad(res, "رمز التفعيل غير صالح.");

    const user = await User.findOne({
      verificationTokenHash: hashToken(rawToken),
      verificationExpiresAt: { $gt: new Date() }
    });

    if (!user) {
      return res.status(400).json({ message: "رابط التفعيل غير صالح أو منتهي الصلاحية." });
    }

    user.emailVerified = true;
    user.verificationTokenHash = null;
    user.verificationExpiresAt = null;
    await syncEnvAdminRole(user);
    await user.save();

    recordAudit({ category: "auth", action: "user_email_verified", actor: user._id, ip: req.ip });

    const docCount = await Document.countDocuments({ owner: user._id });
    if (!isNativeClient(req)) issueSessionCookies(res, signToken(user));
    res.json({
      message: "تم تفعيل البريد الإلكتروني بنجاح.",
      ...(isNativeClient(req) ? { token: signToken(user) } : {}),
      user: await buildPublicUser(user, docCount)
    });
  } catch (e) {
    next(e);
  }
});

router.post("/resend-verification", requireAuth, forgotLimiter, async (req, res, next) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ message: "المستخدم غير موجود." });
    if (user.emailVerified) return res.json({ message: "البريد الإلكتروني مفعّل بالفعل." });

    if (!isEmailConfigured()) {
      return res.status(503).json({ message: "خدمة إرسال البريد غير مُعدّة على الخادم حالياً." });
    }

    const { raw, hash } = makeTokenPair();
    user.verificationTokenHash = hash;
    user.verificationExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await user.save();

    await sendVerificationEmail(user, raw);
    res.json({ message: "تم إرسال رابط التفعيل إلى بريدك الإلكتروني." });
  } catch (e) {
    next(e);
  }
});

router.post("/forgot-password", forgotLimiter, async (req, res, next) => {
  try {
    const email = isText(req.body?.email) ? req.body.email.trim().toLowerCase() : "";
    if (!email || email.length > 254 || !EMAIL_RE.test(email)) return bad(res, "يرجى إدخال بريد إلكتروني صالح.");

    if (!isEmailConfigured()) {
      return res.status(503).json({
        message: "خدمة استعادة كلمة المرور عبر البريد غير مُعدّة على الخادم حالياً."
      });
    }

    const user = await User.findOne({ email });
    if (user) {
      const { raw, hash } = makeTokenPair();
      user.resetTokenHash = hash;
      user.resetExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
      await user.save();
      await sendPasswordResetEmail(user, raw);
    }

    res.json({
      message: "إذا كان البريد الإلكتروني مسجلاً لدينا، فستصلك رسالة لإعادة تعيين كلمة المرور."
    });
  } catch (e) {
    next(e);
  }
});

router.post("/reset-password", forgotLimiter, async (req, res, next) => {
  try {
    const { token, newPassword } = req.body || {};
    if (!isText(token) || !token.trim() || token.length > 128) return bad(res, "رابط إعادة التعيين غير صالح.");
    if (!isText(newPassword) || newPassword.length < 8 || newPassword.length > 72) {
      return bad(res, "كلمة المرور الجديدة يجب أن تكون بين 8 و72 حرفاً.");
    }

    const user = await User.findOne({
      resetTokenHash: hashToken(token.trim()),
      resetExpiresAt: { $gt: new Date() }
    });

    if (!user) {
      return res.status(400).json({ message: "رابط إعادة التعيين غير صالح أو منتهي الصلاحية." });
    }

    user.passwordHash = await bcrypt.hash(newPassword, 12);
    user.resetTokenHash = null;
    user.resetExpiresAt = null;
    user.emailVerified = true;
    user.tokenVersion = Number(user.tokenVersion ?? 0) + 1;
    await syncEnvAdminRole(user);
    await user.save();

    recordAudit({ category: "security", action: "password_reset_completed", actor: user._id, ip: req.ip });
    res.json({ message: "تم تعيين كلمة المرور الجديدة بنجاح. يمكنك تسجيل الدخول الآن." });
  } catch (e) {
    next(e);
  }
});

router.post("/logout", (_req, res) => {
  clearSessionCookies(res);
  res.status(204).end();
});

router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const [user, usage] = await Promise.all([
      User.findById(req.userId).select(
        "name email role status emailVerified plan subscriptionStatus proExpiresAt storageBytesUsed aiUsage monthlyAiUsage"
      ),
      syncUserStorageBytes(req.userId)
    ]);
    if (!user) return res.status(404).json({ message: "المستخدم غير موجود." });
    user.storageBytesUsed = usage.totalBytes;
    res.json({ user: await buildPublicUser(user, usage.docCount) });
  } catch (e) {
    next(e);
  }
});

router.patch("/profile", requireAuth, async (req, res, next) => {
  try {
    const cleanName = isText(req.body?.name) ? req.body.name.trim() : "";
    if (!cleanName || cleanName.length > 80) {
      return bad(res, "الاسم مطلوب (حتى 80 حرفاً).");
    }

    const [user, docCount] = await Promise.all([
      User.findByIdAndUpdate(req.userId, { name: cleanName }, { new: true }).select(
        "name email role status emailVerified plan subscriptionStatus proExpiresAt storageBytesUsed aiUsage monthlyAiUsage"
      ),
      Document.countDocuments({ owner: req.userId })
    ]);
    if (!user) return res.status(404).json({ message: "المستخدم غير موجود." });
    res.json({ message: "تم تحديث الاسم بنجاح.", user: await buildPublicUser(user, docCount) });
  } catch (e) {
    next(e);
  }
});

router.post("/change-password", requireAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!isText(currentPassword) || !isText(newPassword) || currentPassword.length > 72) {
      return bad(res, "كلمة المرور الحالية والجديدة مطلوبتان.");
    }
    if (newPassword.length < 8 || newPassword.length > 72) {
      return bad(res, "كلمة المرور الجديدة يجب أن تكون بين 8 و72 حرفاً.");
    }

    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ message: "المستخدم غير موجود." });

    const matches = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!matches) return res.status(401).json({ message: "كلمة المرور الحالية غير صحيحة." });

    user.passwordHash = await bcrypt.hash(newPassword, 12);
    user.tokenVersion = Number(user.tokenVersion ?? 0) + 1;
    await user.save();

    recordAudit({ category: "security", action: "password_changed", actor: user._id, ip: req.ip });
    if (!isNativeClient(req)) issueSessionCookies(res, signToken(user));
    res.json({
      message: "تم تحديث كلمة المرور بنجاح وإبطال الجلسات الأخرى.",
      ...(isNativeClient(req) ? { token: signToken(user) } : {})
    });
  } catch (e) {
    next(e);
  }
});

router.delete("/account", requireAuth, async (req, res, next) => {
  try {
    const { password } = req.body || {};
    if (!isText(password) || !password || password.length > 72) {
      return bad(res, "يرجى إدخال كلمة المرور لتأكيد حذف الحساب.");
    }

    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ message: "المستخدم غير موجود." });

    const matches = await bcrypt.compare(password, user.passwordHash);
    if (!matches) return res.status(401).json({ message: "كلمة المرور غير صحيحة." });
    if (user.role === "owner") {
      recordAudit({
        level: "warn",
        category: "security",
        action: "owner_self_deletion_blocked",
        actor: user._id,
        ip: req.ip
      });
      return res.status(403).json({ message: "لا يمكن حذف حساب المالك الأساسي من داخل التطبيق." });
    }

    await Promise.all([
      Message.deleteMany({ owner: req.userId }),
      DocumentFile.deleteMany({ owner: req.userId }),
      Document.deleteMany({ owner: req.userId }),
      AiUsageLog.deleteMany({ owner: req.userId }),
      SupportTicket.deleteMany({ owner: req.userId }),
      Organization.deleteOne({ owner: req.userId }),
      Organization.updateMany({}, { $pull: { members: { user: req.userId } } }),
      User.deleteOne({ _id: req.userId })
    ]);

    recordAudit({ category: "auth", action: "user_account_deleted", target: String(req.userId), ip: req.ip });
    res.json({ message: "تم حذف الحساب وجميع البيانات المرتبطة به نهائياً." });
  } catch (e) {
    next(e);
  }
});

export default router;
