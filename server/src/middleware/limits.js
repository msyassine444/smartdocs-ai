import rateLimit from "express-rate-limit";

const handler = (message) => (_req, res) => res.status(429).json({ message });
const base = { standardHeaders: true, legacyHeaders: false };
const byUser = (req) => String(req.userId);

// General API protection against abuse/scraping.
export const apiLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  limit: 300,
  handler: handler("طلبات كثيرة خلال وقت قصير. انتظر قليلاً ثم أعد المحاولة.")
});

// Failed logins only: normal use is never limited, brute-force guessing is.
export const loginLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  handler: handler("محاولات دخول كثيرة. حاول مرة أخرى بعد 15 دقيقة.")
});

export const registerLimiter = rateLimit({
  ...base,
  windowMs: 60 * 60 * 1000,
  limit: 10,
  handler: handler("تم إنشاء حسابات كثيرة من هذا الجهاز. حاول لاحقاً.")
});

export const forgotLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  limit: 6,
  handler: handler("محاولات كثيرة لاستعادة كلمة المرور. حاول بعد 15 دقيقة.")
});

// Per signed-in user, so one person cannot burn the whole AI quota.
export const askLimiter = rateLimit({
  ...base,
  windowMs: 10 * 60 * 1000,
  limit: 30,
  keyGenerator: byUser,
  handler: handler("أرسلت أسئلة كثيرة خلال وقت قصير. انتظر قليلاً ثم أعد المحاولة.")
});

export const uploadLimiter = rateLimit({
  ...base,
  windowMs: 60 * 60 * 1000,
  limit: 30,
  keyGenerator: byUser,
  handler: handler("رفعت ملفات كثيرة خلال ساعة. حاول لاحقاً.")
});
