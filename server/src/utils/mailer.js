import nodemailer from "nodemailer";
import { logEvent } from "./logger.js";
import { getConfiguredEnv, isConfiguredValue } from "./env.js";

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getEmailProvider() {
  if (isConfiguredValue(process.env.RESEND_API_KEY)) return "resend";
  if (isConfiguredValue(process.env.BREVO_API_KEY)) return "brevo";
  if (
    isConfiguredValue(process.env.SMTP_HOST) &&
    isConfiguredValue(process.env.SMTP_USER) &&
    isConfiguredValue(process.env.SMTP_PASS)
  ) {
    return "smtp";
  }
  return null;
}

export function isEmailConfigured() {
  return Boolean(getEmailProvider());
}

function getTransporter() {
  const host = getConfiguredEnv("SMTP_HOST");
  const user = getConfiguredEnv("SMTP_USER").replace(/^["']|["']$/g, "");
  const pass = (process.env.SMTP_PASS || "").replace(/[\s"']/g, "");
  if (!host || !user || !pass) return null;

  const port = Number(process.env.SMTP_PORT) || 587;
  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass }
  });
}

function getAppBaseUrl() {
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

function parseFromHeader(rawFrom) {
  const match = rawFrom.match(/^(.+?)\s*<([^>]+)>$/);
  if (!match) return { name: "SmartDocs AI", email: rawFrom.trim() };
  return { name: match[1].trim().replace(/^["']|["']$/g, ""), email: match[2].trim() };
}

async function sendViaResend({ from, replyTo, to, subject, text, html }) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getConfiguredEnv("RESEND_API_KEY")}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from,
      to: [to],
      ...(replyTo ? { reply_to: replyTo } : {}),
      subject,
      text,
      html
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || `Resend failed (${res.status})`);
  }
  return { messageId: data?.id || null };
}

async function sendViaBrevo({ from, replyTo, to, subject, text, html }) {
  const sender = parseFromHeader(from);
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": getConfiguredEnv("BREVO_API_KEY"),
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      sender,
      to: [{ email: to }],
      ...(replyTo ? { replyTo: { email: replyTo } } : {}),
      subject,
      textContent: text,
      htmlContent: html
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || `Brevo failed (${res.status})`);
  }
  return { messageId: data?.messageId || null };
}

function wrapEmailHtml({ title, bodyHtml }) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:24px;background:#F4F5F3;font-family:Tahoma,Arial,sans-serif;color:#171B1E;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E5E1;border-radius:14px;padding:28px;">
    <tr>
      <td style="line-height:1.85;font-size:15px;">
        <div style="font-weight:bold;font-size:17px;margin-bottom:16px;color:#171B1E;">SmartDocs AI</div>
        ${bodyHtml}
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function sendMail({ to, subject, text, html }) {
  const provider = getEmailProvider();
  if (!provider) {
    logEvent("info", "email_skipped_not_configured", { to, subject });
    return { sent: false, reason: "email_not_configured" };
  }

  const rawFrom = getConfiguredEnv("SMTP_FROM") || getConfiguredEnv("SMTP_USER") || "no-reply@smartdocs.ai";
  const replyTo = getConfiguredEnv("SMTP_REPLY_TO") || getConfiguredEnv("SMTP_USER") || undefined;

  try {
    if (provider === "resend") {
      const result = await sendViaResend({ from: rawFrom, replyTo, to, subject, text, html });
      logEvent("info", "email_sent", { provider, to, messageId: result.messageId });
      return { sent: true, messageId: result.messageId };
    }

    if (provider === "brevo") {
      const result = await sendViaBrevo({ from: rawFrom, replyTo, to, subject, text, html });
      logEvent("info", "email_sent", { provider, to, messageId: result.messageId });
      return { sent: true, messageId: result.messageId };
    }

    const transporter = getTransporter();
    const info = await transporter.sendMail({
      from: rawFrom,
      ...(replyTo ? { replyTo } : {}),
      to,
      subject,
      text,
      html
    });
    logEvent("info", "email_sent", {
      provider: "smtp",
      to,
      messageId: info?.messageId,
      accepted: info?.accepted,
      rejected: info?.rejected
    });
    return { sent: true, messageId: info?.messageId };
  } catch (error) {
    logEvent("error", "email_send_failed", { provider, code: error?.code, detail: error?.message });
    const err = new Error(
      error?.code === "EAUTH"
        ? "فشل تسجيل الدخول إلى خادم البريد (SMTP). تأكد أن بريد SMTP_USER وكلمة مرور التطبيقات (App Password) يخصان نفس حساب Gmail."
        : "تعذّر إرسال البريد الإلكتروني حالياً. تحقق من إعدادات البريد."
    );
    err.status = 502;
    err.expose = true;
    throw err;
  }
}

export async function sendVerificationEmail(user, rawToken) {
  const link = `${getAppBaseUrl()}/?verify_token=${encodeURIComponent(rawToken)}`;
  return sendMail({
    to: user.email,
    subject: "تأكيد البريد الإلكتروني — SmartDocs AI",
    text: `مرحباً ${user.name}،\n\nيرجى تأكيد بريدك الإلكتروني في SmartDocs AI عبر الرابط التالي:\n${link}\n\nينتهي الرابط خلال 24 ساعة.`,
    html: wrapEmailHtml({
      title: "تأكيد البريد الإلكتروني",
      bodyHtml: `
        <h2 style="margin:0 0 12px;font-size:19px;">مرحباً ${escapeHtml(user.name)}،</h2>
        <p style="margin:0 0 18px;">شكراً لتسجيلك في SmartDocs AI. اضغط على الزر التالي لتأكيد بريدك الإلكتروني:</p>
        <p style="margin:0 0 20px;">
          <a href="${link}" style="display:inline-block;padding:11px 22px;background:#2A8C6F;color:#FFFFFF;text-decoration:none;border-radius:8px;font-weight:bold;">تفعيل البريد الإلكتروني</a>
        </p>
        <p style="margin:0;font-size:12.5px;color:#69727A;">صلاحية هذا الرابط 24 ساعة. إذا لم تقم بالتسجيل يمكنك تجاهل هذه الرسالة.</p>
      `
    })
  });
}

export async function sendPasswordResetEmail(user, rawToken) {
  const link = `${getAppBaseUrl()}/?reset_token=${encodeURIComponent(rawToken)}`;
  return sendMail({
    to: user.email,
    subject: "تعيين كلمة مرور جديدة — SmartDocs AI",
    text: `مرحباً ${user.name}،\n\nلقد طلبت إعادة تعيين كلمة المرور لحسابك في SmartDocs AI. استخدم الرابط التالي خلال 30 دقيقة:\n${link}`,
    html: wrapEmailHtml({
      title: "إعادة تعيين كلمة المرور",
      bodyHtml: `
        <h2 style="margin:0 0 12px;font-size:19px;">إعادة تعيين كلمة المرور</h2>
        <p style="margin:0 0 18px;">مرحباً ${escapeHtml(user.name)}، إذا طلبت تغيير كلمة مرور حسابك، اضغط على الزر التالي:</p>
        <p style="margin:0 0 20px;">
          <a href="${link}" style="display:inline-block;padding:11px 22px;background:#171B1E;color:#FFFFFF;text-decoration:none;border-radius:8px;font-weight:bold;">تعيين كلمة مرور جديدة</a>
        </p>
        <p style="margin:0;font-size:12.5px;color:#69727A;">ينتهي الرابط خلال 30 دقيقة. إذا لم تطلب ذلك فتجاهل هذه الرسالة.</p>
      `
    })
  });
}
