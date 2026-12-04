import { getSafeRequestPath, reportError } from "../utils/logger.js";

// Central error handler. Details go to the structured log; the browser only gets safe messages.
export function errorHandler(err, req, res, _next) {
  if (!err?.expose || (err.status && err.status >= 500)) {
    reportError(err, {
      requestId: req?.requestId,
      method: req?.method,
      path: getSafeRequestPath(req)
    });
  }

  if (err.expose && (!err.status || err.status < 500)) {
    return res.status(err.status || 400).json({ message: err.message });
  }

  if (err.name === "MulterError") {
    const message = err.code === "LIMIT_FILE_SIZE" ? "حجم الملف أكبر من الحد المسموح (15 ميغابايت)." : "تعذّر رفع الملف.";
    return res.status(400).json({ message });
  }
  if (err.type === "entity.parse.failed") return res.status(400).json({ message: "بيانات غير صالحة." });
  if (err.type === "entity.too.large") return res.status(413).json({ message: "حجم الطلب كبير جداً." });
  if (err.name === "ValidationError") return res.status(400).json({ message: "بيانات غير صالحة." });
  if (err.name === "CastError") return res.status(404).json({ message: "العنصر غير موجود." });
  if (err.code === 11000) return res.status(409).json({ message: "هذا البريد الإلكتروني مسجّل مسبقاً." });

  res.status(500).json({ message: "حدث خطأ غير متوقع. حاول مرة أخرى." });
}
