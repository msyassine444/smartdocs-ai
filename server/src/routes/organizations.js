import { Router } from "express";
import { isValidObjectId } from "mongoose";
import Organization from "../models/Organization.js";
import User from "../models/User.js";
import { requireAuth } from "../middleware/auth.js";
import { getEffectivePlan, getPlanLimits } from "../utils/quota.js";
import { recordAudit } from "../utils/audit.js";

const router = Router();
const EMAIL_RE = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;
router.use(requireAuth);

router.get("/", async (req, res, next) => {
  try {
    const user = await User.findById(req.userId).select("plan proExpiresAt subscriptionStatus").lean();
    const effectivePlan = getEffectivePlan(user);
    const limits = await getPlanLimits(effectivePlan);

    const ownedOrg = await Organization.findOne({ owner: req.userId }).lean();
    const memberOfOrg = ownedOrg
      ? null
      : await Organization.findOne({ "members.user": req.userId }).select("name owner members createdAt").lean();

    res.json({
      canManageTeam: limits.maxTeamMembers > 1,
      maxTeamMembers: limits.maxTeamMembers,
      organization: ownedOrg || memberOfOrg || null,
      isOwner: Boolean(ownedOrg)
    });
  } catch (e) {
    next(e);
  }
});

router.post("/", async (req, res, next) => {
  try {
    const user = await User.findById(req.userId).select("plan proExpiresAt subscriptionStatus").lean();
    const effectivePlan = getEffectivePlan(user);
    const limits = await getPlanLimits(effectivePlan);
    if (limits.maxTeamMembers <= 1) {
      return res.status(403).json({ message: "إدارة فريق العمل متاحة في باقة الأعمال (Business) فقط." });
    }

    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!name || name.length > 100) {
      return res.status(400).json({ message: "اسم المؤسسة أو الفريق مطلوب (حتى 100 حرف)." });
    }

    const org = await Organization.findOneAndUpdate(
      { owner: req.userId },
      { $set: { name } },
      { upsert: true, new: true }
    );
    await User.updateOne({ _id: req.userId }, { $set: { organization: org._id } });

    res.json({ message: "تم حفظ مساحة عمل الفريق بنجاح.", organization: org });
  } catch (e) {
    next(e);
  }
});

router.post("/members", async (req, res, next) => {
  try {
    const user = await User.findById(req.userId).select("plan proExpiresAt subscriptionStatus").lean();
    const limits = await getPlanLimits(getEffectivePlan(user));
    if (limits.maxTeamMembers <= 1) {
      return res.status(403).json({ message: "إضافة الأعضاء متاحة في باقة الأعمال (Business) فقط." });
    }

    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
      return res.status(400).json({ message: "يرجى إدخال بريد إلكتروني صالح للعضو." });
    }

    const org = await Organization.findOne({ owner: req.userId });
    if (!org) return res.status(400).json({ message: "أنشئ اسم المؤسسة أولاً قبل إضافة الأعضاء." });

    if (org.members.length + 1 >= limits.maxTeamMembers) {
      return res.status(403).json({
        message: `وصلت إلى الحد الأقصى لأعضاء الفريق (${limits.maxTeamMembers}) في باقتك.`
      });
    }

    const memberUser = await User.findOne({ email }).select("name email organization");
    if (!memberUser) {
      return res.status(404).json({ message: "لم يتم العثور على حساب مسجل بهذا البريد." });
    }
    if (String(memberUser._id) === String(req.userId)) {
      return res.status(400).json({ message: "أنت مالك المؤسسة بالفعل." });
    }
    if (org.members.some((m) => String(m.user) === String(memberUser._id))) {
      return res.status(409).json({ message: "هذا العضو مضاف بالفعل." });
    }
    if (memberUser.organization && String(memberUser.organization) !== String(org._id)) {
      return res.status(409).json({ message: "هذا الحساب مرتبط بالفعل بمؤسسة أخرى." });
    }

    org.members.push({
      user: memberUser._id,
      email: memberUser.email,
      name: memberUser.name,
      role: req.body?.role === "manager" ? "manager" : "member"
    });
    await org.save();
    await User.updateOne({ _id: memberUser._id }, { $set: { organization: org._id } });

    recordAudit({ category: "billing", action: "org_member_added", actor: req.userId, target: memberUser.email });
    res.status(201).json({ message: "تمت إضافة العضو إلى الفريق.", organization: org });
  } catch (e) {
    next(e);
  }
});

router.delete("/members/:memberId", async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.memberId)) {
      return res.status(404).json({ message: "العضو غير موجود." });
    }
    const org = await Organization.findOne({ owner: req.userId });
    if (!org) return res.status(404).json({ message: "المؤسسة غير موجودة." });

    const before = org.members.length;
    org.members = org.members.filter((m) => String(m.user) !== String(req.params.memberId));
    if (org.members.length === before) {
      return res.status(404).json({ message: "العضو غير موجود." });
    }
    await org.save();
    await User.updateOne({ _id: req.params.memberId }, { $set: { organization: null } });

    res.json({ message: "تمت إزالة العضو من الفريق.", organization: org });
  } catch (e) {
    next(e);
  }
});

export default router;
