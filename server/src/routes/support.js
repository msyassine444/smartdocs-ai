import { Router } from "express";
import SupportTicket from "../models/SupportTicket.js";
import { requireAuth } from "../middleware/auth.js";
import { recordAudit } from "../utils/audit.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (req, res, next) => {
  try {
    const tickets = await SupportTicket.find({ owner: req.userId })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();
    res.json({ tickets });
  } catch (e) {
    next(e);
  }
});

router.post("/", async (req, res, next) => {
  try {
    const subject = typeof req.body?.subject === "string" ? req.body.subject.trim() : "";
    const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    const category = ["general", "billing", "technical", "privacy"].includes(req.body?.category)
      ? req.body.category
      : "general";

    if (!subject || subject.length > 160) {
      return res.status(400).json({ message: "عنوان التذكرة مطلوب (حتى 160 حرفاً)." });
    }
    if (!message || message.length < 10 || message.length > 3000) {
      return res.status(400).json({ message: "يرجى كتابة تفاصيل الطلب (10 أحرف على الأقل)." });
    }

    const ticket = await SupportTicket.create({
      owner: req.userId,
      email: req.userEmail || "",
      subject,
      category,
      message,
      status: "open"
    });

    recordAudit({
      category: "support",
      action: "support_ticket_created",
      actor: req.userId,
      target: String(ticket._id),
      meta: { category }
    });

    res.status(201).json({ message: "تم إرسال تذكرة الدعم بنجاح.", ticket });
  } catch (e) {
    next(e);
  }
});

export default router;
