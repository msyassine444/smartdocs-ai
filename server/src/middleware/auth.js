import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../models/User.js";
import { getConfiguredEnv } from "../utils/env.js";

/**
 * Promote user to admin ONLY if ADMIN_EMAIL is explicitly set in environment,
 * matches the user's email, AND the user's email is verified.
 */
export async function syncEnvAdminRole(user) {
  if (!user) return user;
  const adminEmail = getConfiguredEnv("ADMIN_EMAIL").toLowerCase();
  if (adminEmail && user.emailVerified === true && user.email?.toLowerCase() === adminEmail && user.role !== "admin") {
    user.role = "admin";
    await user.save().catch(() => {});
  }
  return user;
}

export async function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ message: "يرجى تسجيل الدخول." });

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    return res.status(401).json({ message: "انتهت الجلسة. يرجى تسجيل الدخول مجدداً." });
  }

  try {
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({ message: "قاعدة البيانات غير متصلة حالياً." });
    }
    const user = await User.findById(payload.userId).select(
      "role status tokenVersion email emailVerified"
    );
    if (!user) {
      return res.status(401).json({ message: "انتهت الجلسة. يرجى تسجيل الدخول مجدداً." });
    }
    if (user.status === "suspended") {
      return res.status(403).json({ message: "تم تعليق هذا الحساب. تواصل مع الدعم الفني." });
    }
    const tokenVersion = Number(payload.tv ?? 0);
    if (tokenVersion !== Number(user.tokenVersion ?? 0)) {
      return res.status(401).json({ message: "تم إبطال الجلسة. يرجى تسجيل الدخول مجدداً." });
    }

    await syncEnvAdminRole(user);

    req.userId = String(user._id);
    req.userRole = user.role || "user";
    req.userEmail = user.email;
    next();
  } catch (e) {
    next(e);
  }
}

export function requireAdmin(req, res, next) {
  if (req.userRole !== "admin") {
    return res.status(403).json({ message: "صلاحية غير كافية. هذه الصفحة مخصصة للمسؤولين فقط." });
  }
  next();
}
