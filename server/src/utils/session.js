import crypto from "node:crypto";

export const SESSION_COOKIE = "sd_session";
export const CSRF_COOKIE = "sd_csrf";
const SESSION_MAX_AGE = 12 * 60 * 60 * 1000;

function cookieOptions(httpOnly, maxAge) {
  return {
    httpOnly,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    ...(maxAge ? { maxAge } : {})
  };
}

export function readCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    if (key !== name) continue;
    const value = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return "";
}

export function issueSessionCookies(res, token) {
  const csrfToken = crypto.randomBytes(32).toString("base64url");
  res.cookie(SESSION_COOKIE, token, cookieOptions(true, SESSION_MAX_AGE));
  res.cookie(CSRF_COOKIE, csrfToken, cookieOptions(false, SESSION_MAX_AGE));
}

export function clearSessionCookies(res) {
  res.clearCookie(SESSION_COOKIE, cookieOptions(true));
  res.clearCookie(CSRF_COOKIE, cookieOptions(false));
}
