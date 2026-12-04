import jwt from "jsonwebtoken";
import { timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import User from "../models/User.js";
import { getConfiguredEnv } from "../utils/env.js";
import { readCookie, SESSION_COOKIE, CSRF_COOKIE } from "../utils/session.js";

/**
 * The verified ADMIN_EMAIL is the immutable primary owner identity.
 * Other admins remain ordinary admins and cannot promote themselves.
 */
export function isProtectedOwner(user) {
  if (user?.role === "owner") return true;
  const adminEmail = getConfiguredEnv("ADMIN_EMAIL").toLowerCase();
  return Boolean(
    adminEmail &&
    user?.emailVerified === true &&
    user?.email?.toLowerCase() === adminEmail
  );
}

export async function syncEnvAdminRole(user) {
  if (!user) return user;
  const adminEmail = getConfiguredEnv("ADMIN_EMAIL").toLowerCase();
  const isConfiguredOwner =
    adminEmail && user.emailVerified === true && user.email?.toLowerCase() === adminEmail;

  if (isConfiguredOwner) {
    let changed = false;
    if (user.role !== "owner") {
      user.role = "owner";
      changed = true;
    }
    if (user.status === "suspended") {
      user.status = "active";
      changed = true;
    }
    // Do not authenticate with an owner role/status change that was not persisted.
    if (changed) await user.save();
  }
  return user;
}

function cryptoSafeEqual(left, right) {
  try {
    return timingSafeEqual(Buffer.from(left), Buffer.from(right));
  } catch {
    return false;
  }
}

export async function requireAuth(req, res, next) {
  const cookieToken = readCookie(req, SESSION_COOKIE);
  const getHeader = (name) =>
    typeof req.get === "function"
      ? req.get(name) || ""
      : req.headers?.[name.toLowerCase()] || "";
  const authorization = getHeader("Authorization");
  const nativeBearer = getHeader("X-Client-Type") === "native" && authorization.startsWith("Bearer ")
    ? authorization.slice(7)
    : "";
  const token = cookieToken || nativeBearer;
  if (!token) return res.status(401).json({ message: "يرجى تسجيل الدخول." });

  if (cookieToken && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const csrfCookieToken = readCookie(req, CSRF_COOKIE);
    const headerToken = getHeader("X-CSRF-Token");
    if (
      !csrfCookieToken ||
      !headerToken ||
      csrfCookieToken.length !== headerToken.length ||
      !cryptoSafeEqual(csrfCookieToken, headerToken)
    ) {
      return res.status(403).json({ message: "تعذّر التحقق من الطلب. حدّث الصفحة ثم أعد المحاولة." });
    }
  }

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

    await syncEnvAdminRole(user);

    if (user.status === "suspended") {
      return res.status(403).json({ message: "تم تعليق هذا الحساب. تواصل مع الدعم الفني." });
    }
    const tokenVersion = Number(payload.tv ?? 0);
    if (tokenVersion !== Number(user.tokenVersion ?? 0)) {
      return res.status(401).json({ message: "تم إبطال الجلسة. يرجى تسجيل الدخول مجدداً." });
    }

    req.userId = String(user._id);
    req.userRole = user.role || "user";
    req.userEmail = user.email;
    next();
  } catch (e) {
    next(e);
  }
}

export const ROLES = ["user", "premium", "support", "moderator", "admin", "super_admin", "owner"];
export const STAFF_ROLES = ["support", "moderator", "admin", "super_admin", "owner"];
export const ROLE_RANK = {
  user: 1,
  premium: 2,
  support: 3,
  moderator: 4,
  admin: 5,
  super_admin: 6,
  owner: 7
};

export function requireStaff(req, res, next) {
  if (!STAFF_ROLES.includes(req.userRole)) {
    return res.status(403).json({ message: "صلاحية غير كافية. هذه الصفحة مخصصة لفريق الإدارة والدعم." });
  }
  next();
}

export function requireAdmin(req, res, next) {
  if (!["admin", "super_admin", "owner"].includes(req.userRole)) {
    return res.status(403).json({ message: "صلاحية غير كافية. هذه الصفحة مخصصة للمسؤولين فقط." });
  }
  next();
}
