import { useEffect, useState } from "react";
import {
  FileText,
  Search,
  Trash2,
  X,
  Copy,
  Check,
  ShieldCheck,
  KeyRound,
  User,
  MailCheck,
  Sparkles,
  CheckCircle2,
  CreditCard,
  Wallet,
  Receipt,
  Coins,
  Clock,
  AlertCircle,
  XCircle,
  ExternalLink,
  RefreshCw,
  HardDrive,
  FileCheck2
} from "lucide-react";
import { apiClient, extractErrorMessage } from "../api";

const STATUS_META = {
  paid: { label: "Paid — مدفوع", cls: "paid" },
  completed: { label: "Paid — مدفوع", cls: "paid" },
  pending: { label: "Pending — قيد الانتظار", cls: "pending" },
  expired: { label: "Expired — منتهي", cls: "expired" },
  failed: { label: "Failed — فشل", cls: "failed" },
  refunded: { label: "Refunded — مسترجع", cls: "expired" }
};

export function DeleteDocumentModal({ doc, deleting, onCancel, onConfirm }) {
  if (!doc) return null;

  return (
    <div
      className="modal-overlay"
      onClick={() => {
        if (!deleting) onCancel();
      }}
    >
      <div
        className="delete-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="delete-modal-icon">
          <Trash2 size={25} />
        </div>

        <h3 id="delete-modal-title">تأكيد حذف المستند</h3>
        <p>هل أنت متأكد أنك تريد حذف هذا المستند؟</p>

        <div className="delete-modal-filename">
          <FileText size={17} />
          <span>{doc.originalName}</span>
        </div>

        <small className="delete-modal-warning">
          سيتم حذف المستند وسجل المحادثة المرتبط به نهائياً.
        </small>

        <div className="delete-modal-actions">
          <button
            type="button"
            className="delete-cancel-btn"
            disabled={deleting}
            onClick={onCancel}
          >
            إلغاء
          </button>

          <button
            type="button"
            className="delete-confirm-btn"
            disabled={deleting}
            onClick={onConfirm}
          >
            {deleting ? "جارٍ الحذف..." : "حذف المستند"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function RenameDocumentModal({ doc, saving, onCancel, onSave }) {
  const [name, setName] = useState(doc?.originalName || "");

  useEffect(() => {
    setName(doc?.originalName || "");
  }, [doc]);

  if (!doc) return null;

  return (
    <div
      className="modal-overlay"
      onClick={() => {
        if (!saving) onCancel();
      }}
    >
      <form
        className="rename-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rename-modal-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSave(name.trim());
        }}
      >
        <div className="modal-head">
          <h3 id="rename-modal-title">إعادة تسمية المستند</h3>
          <button
            type="button"
            className="icon-btn"
            aria-label="إغلاق"
            disabled={saving}
            onClick={onCancel}
          >
            <X size={18} />
          </button>
        </div>

        <input
          autoFocus
          required
          maxLength={255}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="اسم المستند"
        />

        <div className="delete-modal-actions">
          <button
            type="button"
            className="delete-cancel-btn"
            disabled={saving}
            onClick={onCancel}
          >
            إلغاء
          </button>

          <button
            type="submit"
            className="primary"
            style={{ flex: 1 }}
            disabled={saving || !name.trim()}
          >
            {saving ? "جارٍ الحفظ..." : "حفظ الاسم"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function PreviewDocumentModal({ doc, text, loading, error, reExtracting, onReExtract, onClose }) {
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setQuery("");
    setCopied(false);
  }, [doc]);

  if (!doc) return null;

  const filteredText = (() => {
    if (!text) return "";
    const q = query.trim().toLowerCase();
    if (!q) return text;
    const paragraphs = text.split(/\n{2,}/);
    const matches = paragraphs.filter((p) => p.toLowerCase().includes(q));
    return matches.length
      ? matches.join("\n\n---\n\n")
      : "لا توجد فقرات مطابقة لعبارة البحث.";
  })();

  async function handleCopyAll() {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failures cleanly.
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="preview-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="preview-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <div className="preview-title-wrap">
            <FileText size={18} />
            <h3 id="preview-modal-title">{doc.originalName}</h3>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="إغلاق المعاينة"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        <div className="preview-toolbar">
          <div className="search-box">
            <Search size={15} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث داخل النص المستخرج..."
              disabled={loading || !text}
            />
          </div>

          <button
            type="button"
            className="toolbar-btn"
            disabled={loading || reExtracting || !text}
            onClick={handleCopyAll}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? "تم النسخ" : "نسخ النص"}
          </button>

          {onReExtract && (
            <button
              type="button"
              className="toolbar-btn accent"
              disabled={loading || reExtracting}
              onClick={onReExtract}
              title="إعادة استخراج النص مباشرة من ملف PDF بالذكاء الاصطناعي لحل مشاكل الخطوط أو الأسماء المعكوسة"
            >
              {reExtracting ? "جارٍ إعادة القراءة..." : "إعادة قراءة بـ OCR"}
            </button>
          )}
        </div>

        <div className="preview-body">
          {loading && (
            <div className="loading">
              <span className="spinner" />
              جارٍ تحميل النص المستخرج…
            </div>
          )}
          {error && <div className="notice error">{error}</div>}
          {!loading && !error && <pre className="preview-text">{filteredText}</pre>}
        </div>
      </div>
    </div>
  );
}

export function AccountModal({
  open,
  lang = "ar",
  user,
  docCount,
  plans,
  payments,
  billingConfigured,
  onClose,
  onOpenPricing,
  onInspectBlokbayPayment,
  onCancelSubscription,
  onDowngradeFree,
  onUpdateProfile,
  onResendVerification,
  onChangePassword,
  onDeleteAccount
}) {
  const [profileName, setProfileName] = useState(user?.name || "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [confirmDeleteMode, setConfirmDeleteMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [invoiceView, setInvoiceView] = useState(null);

  const isEn = lang === "en";

  useEffect(() => {
    if (!open) return;
    setProfileName(user?.name || "");
    setCurrentPassword("");
    setNewPassword("");
    setDeletePassword("");
    setConfirmDeleteMode(false);
    setFeedback(null);
    setInvoiceView(null);
  }, [open, user?.name]);

  if (!open || !user) return null;

  const quota = user.quota || {};
  const dailyUsed = quota.dailyAiUsed ?? 0;
  const dailyLimit = quota.dailyAiLimit ?? 50;
  const maxDocs = quota.maxDocsPerUser ?? 25;
  const storageUsedMb = quota.storageMbUsed ?? 0;
  const maxStorageMb = quota.maxStorageMb ?? 50;
  const monthlyUsed = quota.monthlyAiUsed ?? 0;
  const monthlyLimit = quota.monthlyAiLimit ?? 600;
  const planObj = Array.isArray(plans) ? plans.find((p) => p.id === user.plan) : null;
  const currentPlanLabel =
    (isEn ? planObj?.nameEn || planObj?.name : planObj?.name) ||
    (user.plan === "business"
      ? isEn
        ? "Business"
        : "الأعمال (Business)"
      : user.plan === "pro"
        ? isEn
          ? "Pro"
          : "الاحترافية (Pro)"
        : isEn
          ? "Free"
          : "المجانية");
  const isPaidPlan = user.plan === "pro" || user.plan === "business";

  async function handleProfileSubmit(e) {
    e.preventDefault();
    if (!profileName.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const msg = await onUpdateProfile(profileName.trim());
      setFeedback({ type: "success", text: msg });
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    setBusy(true);
    setFeedback(null);
    try {
      const msg = await onResendVerification();
      setFeedback({ type: "success", text: msg });
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handlePasswordSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const msg = await onChangePassword(currentPassword, newPassword);
      setFeedback({ type: "success", text: msg });
      setCurrentPassword("");
      setNewPassword("");
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await onDeleteAccount(deletePassword);
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
      setBusy(false);
    }
  }

  async function handleSubscriptionAction(fn) {
    if (!fn) return;
    setBusy(true);
    setFeedback(null);
    try {
      const msg = await fn();
      if (msg) setFeedback({ type: "success", text: msg });
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenInvoice(paymentId) {
    try {
      const res = await apiClient.get(`/billing/invoice/${paymentId}`);
      setInvoiceView(res.data?.invoice || null);
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, lang) });
    }
  }

  return (
    <div
      className="modal-overlay"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="account-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h3 id="account-modal-title">
            {isEn ? "Account & Usage Settings" : "إعدادات الحساب والاستخدام"}
          </h3>
          <button
            type="button"
            className="icon-btn"
            aria-label={isEn ? "Close" : "إغلاق"}
            disabled={busy}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        <div className="quota-grid">
          <div className="quota-card">
            <small>{isEn ? "Stored Documents" : "المستندات المحفوظة"}</small>
            <b dir="ltr">
              {docCount} / {maxDocs}
            </b>
          </div>
          <div className="quota-card">
            <small>{isEn ? "Daily AI Questions" : "الأسئلة اليومية"}</small>
            <b dir="ltr">
              {dailyUsed} / {dailyLimit}
            </b>
          </div>
          <div className="quota-card">
            <small>
              <HardDrive size={12} style={{ verticalAlign: "-2px" }} />{" "}
              {isEn ? "Storage" : "التخزين"}
            </small>
            <b dir="ltr">
              {storageUsedMb} / {maxStorageMb} MB
            </b>
          </div>
          <div className="quota-card">
            <small>{isEn ? "Monthly AI Quota" : "الحد الشهري للأسئلة"}</small>
            <b dir="ltr">
              {monthlyUsed} / {monthlyLimit}
            </b>
          </div>
        </div>

        <div className="verify-row">
          <div className="verify-status">
            <span>
              <small>{isEn ? "Email status: " : "حالة البريد: "}</small>
              <b className={user.emailVerified ? "verified-ok" : "verified-wait"}>
                {user.emailVerified ? (isEn ? "Verified" : "مفعّل") : isEn ? "Unverified" : "غير مفعّل"}
              </b>
            </span>
            <span className="plan-pill">
              <Sparkles size={12} /> {isEn ? "Plan:" : "الباقة:"} {currentPlanLabel}
            </span>
          </div>
          {!user.emailVerified && onResendVerification && (
            <button
              type="button"
              className="toolbar-btn"
              disabled={busy}
              onClick={handleResend}
            >
              <MailCheck size={14} />
              {isEn ? "Resend verification" : "إرسال رابط التفعيل"}
            </button>
          )}
        </div>

        {isPaidPlan && (
          <div className="pro-expiry-note">
            <div>
              {user.subscriptionStatus === "cancelled"
                ? isEn
                  ? "Subscription auto-renewal cancelled. Active until "
                  : "تم إلغاء التجديد؛ الباقة نشطة حتى "
                : isEn
                  ? "Active until "
                  : "تنتهي صلاحية الباقة في "}
              {user.proExpiresAt
                ? new Date(user.proExpiresAt).toLocaleDateString(isEn ? "en-US" : "ar-EG", {
                    year: "numeric",
                    month: "long",
                    day: "numeric"
                  })
                : isEn
                  ? "Unlimited"
                  : "مفتوحة"}
            </div>
            <div className="sub-manage-actions">
              {user.subscriptionStatus !== "cancelled" && onCancelSubscription && (
                <button
                  type="button"
                  className="toolbar-btn"
                  disabled={busy}
                  onClick={() => handleSubscriptionAction(onCancelSubscription)}
                >
                  {isEn ? "Cancel renewal" : "إلغاء التجديد"}
                </button>
              )}
              {onDowngradeFree && (
                <button
                  type="button"
                  className="toolbar-btn"
                  disabled={busy}
                  onClick={() => handleSubscriptionAction(onDowngradeFree)}
                >
                  {isEn ? "Switch to Free" : "العودة للمجانية"}
                </button>
              )}
            </div>
          </div>
        )}

        {Array.isArray(plans) && plans.length > 0 && (
          <div className="plans-strip">
            {plans.map((p) => (
              <div key={p.id} className={`plan-mini ${user.plan === p.id ? "active" : ""}`}>
                <div className="plan-mini-head">
                  <b>{isEn ? p.nameEn || p.name : p.name}</b>
                  <span className="plan-price">
                    {p.priceMonthly > 0
                      ? `$${p.priceMonthly}/${isEn ? "mo" : "شهر"}`
                      : isEn
                        ? "Free"
                        : "مجاناً"}
                  </span>
                </div>
                <small>
                  {p.maxDocsPerUser} {isEn ? "docs" : "مستند"} • {p.dailyAiLimit}{" "}
                  {isEn ? "Q/day" : "سؤال/يوم"} • {p.maxStorageMb}MB
                </small>
                {p.id !== "free" && user.plan !== p.id && onOpenPricing && (
                  <button
                    type="button"
                    className="plan-upgrade-btn"
                    disabled={busy}
                    onClick={onOpenPricing}
                  >
                    <Sparkles size={13} />
                    {billingConfigured
                      ? `${isEn ? "Upgrade to" : "الترقية إلى"} ${p.id.toUpperCase()}`
                      : isEn
                        ? "View Plan"
                        : "عرض الباقة والدفع"}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {Array.isArray(payments) && payments.length > 0 && (
          <div className="account-section">
            <h4>
              <Receipt size={15} />
              {isEn ? "Payment History" : "سجل المدفوعات"}
            </h4>
            <div className="payment-history">
              {payments.map((pay) => {
                const st = STATUS_META[pay.status] || STATUS_META.pending;
                const providerLabel =
                  pay.provider === "blokbay"
                    ? "Blokbay (Crypto)"
                    : pay.provider === "paypal"
                      ? "PayPal"
                      : "Stripe";
                return (
                  <div key={pay._id} className="payment-row">
                    <div>
                      <div className="payment-row-top">
                        <b>
                          {pay.plan === "business"
                            ? isEn
                              ? "Business Plan"
                              : "باقة الأعمال"
                            : isEn
                              ? "Pro Plan"
                              : "باقة Pro"}
                        </b>
                        <span className={`pay-status-badge ${st.cls}`}>{st.label}</span>
                      </div>
                      <small>
                        {providerLabel}
                        {pay.coin ? ` • ${pay.coin}${pay.network ? ` (${pay.network})` : ""}` : ""} •{" "}
                        {new Date(pay.createdAt).toLocaleDateString(isEn ? "en-US" : "ar-EG")}
                      </small>
                    </div>
                    <div className="payment-row-end">
                      <span className="payment-amount">
                        ${Number(pay.amount || 0).toFixed(2)} {pay.currency || "USD"}
                      </span>
                      <div style={{ display: "flex", gap: "6px" }}>
                        {pay.status === "paid" && (
                          <button
                            type="button"
                            className="foot-link"
                            onClick={() => handleOpenInvoice(pay._id)}
                          >
                            <FileCheck2 size={12} /> {isEn ? "Invoice" : "الفاتورة"}
                          </button>
                        )}
                        {pay.provider === "blokbay" && pay.reference && onInspectBlokbayPayment && (
                          <button
                            type="button"
                            className="foot-link"
                            onClick={() => onInspectBlokbayPayment(pay)}
                          >
                            {isEn ? "Details" : "التفاصيل"}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {invoiceView && (
              <div className="invoice-card">
                <div className="invoice-head">
                  <b>
                    {isEn ? "Invoice" : "فاتورة"} #{invoiceView.invoiceNumber}
                  </b>
                  <button type="button" className="foot-link" onClick={() => setInvoiceView(null)}>
                    {isEn ? "Hide" : "إخفاء"}
                  </button>
                </div>
                <small>
                  {invoiceView.plan?.toUpperCase()} • {invoiceView.provider} • ${invoiceView.amount}{" "}
                  {invoiceView.currency} •{" "}
                  {invoiceView.paidAt
                    ? new Date(invoiceView.paidAt).toLocaleString(isEn ? "en-US" : "ar-EG")
                    : ""}
                </small>
              </div>
            )}
          </div>
        )}

        <form className="account-section" onSubmit={handleProfileSubmit}>
          <h4>
            <User size={15} />
            {isEn ? "Edit Name" : "تعديل الاسم"}
          </h4>
          <div className="inline-form">
            <input
              required
              maxLength={80}
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              placeholder={isEn ? "Name" : "الاسم"}
            />
            <button
              type="submit"
              className="primary"
              disabled={busy || !profileName.trim() || profileName.trim() === user.name}
            >
              {isEn ? "Save" : "حفظ"}
            </button>
          </div>
        </form>

        <form className="account-section" onSubmit={handlePasswordSubmit}>
          <h4>
            <KeyRound size={15} />
            {isEn ? "Change Password" : "تغيير كلمة المرور"}
          </h4>
          <input
            type="password"
            required
            placeholder={isEn ? "Current password" : "كلمة المرور الحالية"}
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            dir="ltr"
          />
          <input
            type="password"
            required
            minLength={8}
            maxLength={72}
            placeholder={isEn ? "New password (min 8 chars)" : "كلمة المرور الجديدة (8 أحرف على الأقل)"}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            dir="ltr"
          />
          <button type="submit" className="primary" disabled={busy}>
            {busy ? (isEn ? "Saving..." : "جارٍ الحفظ...") : isEn ? "Update Password" : "تحديث كلمة المرور"}
          </button>
        </form>

        <div className="account-danger-zone">
          {!confirmDeleteMode ? (
            <button
              type="button"
              className="danger-outline-btn"
              disabled={busy}
              onClick={() => setConfirmDeleteMode(true)}
            >
              <Trash2 size={15} />
              {isEn ? "Delete Account Permanently" : "حذف الحساب نهائياً"}
            </button>
          ) : (
            <form className="account-section" onSubmit={handleDeleteSubmit}>
              <small className="delete-modal-warning">
                {isEn
                  ? "This permanently deletes your account, documents, and conversations."
                  : "سيتم حذف حسابك وجميع مستنداتك ومحادثاتك نهائياً ولا يمكن استرجاعها."}
              </small>
              <input
                type="password"
                required
                placeholder={isEn ? "Enter password to confirm" : "أدخل كلمة المرور للتأكيد"}
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                dir="ltr"
              />
              <div className="delete-modal-actions">
                <button
                  type="button"
                  className="delete-cancel-btn"
                  disabled={busy}
                  onClick={() => setConfirmDeleteMode(false)}
                >
                  {isEn ? "Cancel" : "إلغاء"}
                </button>
                <button type="submit" className="delete-confirm-btn" disabled={busy}>
                  {busy ? (isEn ? "Deleting..." : "جارٍ الحذف...") : isEn ? "Confirm Delete" : "تأكيد حذف الحساب"}
                </button>
              </div>
            </form>
          )}
        </div>

        {feedback && (
          <div className={`notice ${feedback.type === "error" ? "error" : ""}`}>
            <span>{feedback.text}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function PricingModal({
  open,
  lang = "ar",
  user,
  plans,
  gateways,
  onClose,
  onBlokbayCheckout,
  onPayPalCheckout,
  onStripeCheckout,
  onCancelSubscription,
  onDowngradeFree
}) {
  const [busyGateway, setBusyGateway] = useState("");
  const [error, setError] = useState("");
  const isEn = lang === "en";

  useEffect(() => {
    if (!open) {
      setBusyGateway("");
      setError("");
    }
  }, [open]);

  if (!open || !user) return null;

  const normalizedPlans =
    Array.isArray(plans) && plans.length > 0
      ? plans
      : [
          {
            id: "free",
            name: "المجانية",
            nameEn: "Free",
            priceMonthly: 0,
            features: ["حتى 20 مستنداً محفوظاً", "25 سؤالاً يومياً"],
            featuresEn: ["Up to 20 saved documents", "25 AI questions / day"]
          },
          {
            id: "pro",
            name: "الاحترافية (Pro)",
            nameEn: "Pro",
            priceMonthly: 9,
            features: ["حتى 200 مستنداً محفوظاً", "250 سؤالاً يومياً"],
            featuresEn: ["Up to 200 saved documents", "250 AI questions / day"]
          },
          {
            id: "business",
            name: "الأعمال (Business)",
            nameEn: "Business",
            priceMonthly: 29,
            features: ["حتى 1000 مستند محفوظ", "1000 سؤال يومياً", "مساحة عمل للفرق"],
            featuresEn: ["Up to 1000 saved documents", "1000 AI questions / day", "Team workspace"]
          }
        ];

  const blokbayEnabled = Boolean(gateways?.blokbay);
  const blokbayAssets = Array.isArray(gateways?.blokbayAssets) ? gateways.blokbayAssets : [];
  const paypalEnabled = Boolean(gateways?.paypal);
  const stripeEnabled = Boolean(gateways?.stripe);
  const hasAnyGateway = blokbayEnabled || paypalEnabled || stripeEnabled;

  async function handleGateway(key, fn, planId) {
    if (!fn) return;
    setBusyGateway(key);
    setError("");
    try {
      await fn(planId);
    } catch (err) {
      setError(err.message || (isEn ? "Failed to start checkout." : "تعذّر بدء عملية الدفع."));
      setBusyGateway("");
    }
  }

  return (
    <div
      className="modal-overlay"
      onClick={() => {
        if (!busyGateway) onClose();
      }}
    >
      <div
        className="pricing-modal wide-pricing"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pricing-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <h3 id="pricing-modal-title">
              {isEn ? "Subscription Plans & Billing" : "خطط الاشتراك والدفع"}
            </h3>
            <p className="pricing-sub">
              {isEn
                ? "Plans activate automatically after backend payment verification."
                : "اختر الباقة المناسبة لاحتياجاتك؛ يتم التفعيل فوراً بعد تأكيد الدفع من الخادم."}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label={isEn ? "Close" : "إغلاق"}
            disabled={Boolean(busyGateway)}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        <div className="pricing-grid three-col">
          {normalizedPlans.map((plan) => {
            const isCurrent = user.plan === plan.id;
            const isPaid = plan.id !== "free";
            const planFeatures = isEn
              ? plan.featuresEn?.length
                ? plan.featuresEn
                : plan.features
              : plan.features;
            const labelName = isEn ? plan.nameEn || plan.name : plan.name;
            const stripeAvailableForPlan =
              stripeEnabled && (plan.id === "pro" || Boolean(plan.stripeConfigured));

            return (
              <div
                key={plan.id}
                className={`pricing-card ${plan.id === "pro" ? "featured" : ""} ${
                  isCurrent ? "current" : ""
                }`}
              >
                <div className="pricing-card-head">
                  <h4>{labelName}</h4>
                  {isCurrent ? (
                    <span className="pricing-tag accent">
                      <Sparkles size={12} /> {isEn ? "Current" : "باقتك الحالية"}
                    </span>
                  ) : plan.id === "pro" ? (
                    <span className="pricing-tag accent">
                      <Sparkles size={12} /> {isEn ? "Most Popular" : "الأكثر توفيراً"}
                    </span>
                  ) : null}
                </div>

                <div className="pricing-price">
                  <b>${plan.priceMonthly}</b>
                  <span>
                    {plan.priceMonthly > 0
                      ? isEn
                        ? "/ 30 days"
                        : "/ 30 يوماً"
                      : isEn
                        ? "/ Free forever"
                        : "/ مجانية دائماً"}
                  </span>
                </div>

                <ul className="pricing-features">
                  {(planFeatures || []).map((f) => (
                    <li key={f}>
                      <CheckCircle2 size={15} />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>

                {!isPaid ? (
                  isCurrent ? (
                    <button type="button" className="pricing-current-btn" disabled>
                      {isEn ? "Active Plan" : "الباقة المفعّلة حالياً"}
                    </button>
                  ) : onDowngradeFree ? (
                    <button
                      type="button"
                      className="pricing-current-btn"
                      disabled={Boolean(busyGateway)}
                      onClick={() => handleGateway("downgrade", () => onDowngradeFree(), "free")}
                    >
                      {isEn ? "Downgrade to Free" : "التبديل للمجانية"}
                    </button>
                  ) : (
                    <button type="button" className="pricing-current-btn" disabled>
                      {isEn ? "Starter Plan" : "الباقة الأساسية"}
                    </button>
                  )
                ) : isCurrent && !user.proExpiresAt ? (
                  <button type="button" className="pricing-current-btn" disabled>
                    {isEn ? "Already Active" : "باقتك نشطة بالفعل"}
                  </button>
                ) : (
                  <div className="pricing-pay-actions">
                    <button
                      type="button"
                      className="blokbay-btn"
                      disabled={!blokbayEnabled || Boolean(busyGateway)}
                      onClick={() =>
                        handleGateway(`${plan.id}-blokbay`, onBlokbayCheckout, plan.id)
                      }
                    >
                      <Coins size={16} />
                      {busyGateway === `${plan.id}-blokbay`
                        ? isEn
                          ? "Creating Blokbay invoice..."
                          : "جارٍ إنشاء طلب Blokbay..."
                        : isCurrent
                          ? isEn
                            ? "Extend 30d with Crypto (Blokbay)"
                            : "تمديد 30 يوماً بالعملات الرقمية (Blokbay)"
                          : isEn
                            ? "Pay with Crypto (Blokbay)"
                            : "الدفع بالعملات الرقمية (Blokbay)"}
                    </button>

                    {blokbayAssets.length > 0 && plan.id === "pro" && (
                      <div className="crypto-coins-row" aria-label="Supported crypto assets">
                        {blokbayAssets.map((a) => (
                          <span
                            key={a.coin}
                            className="crypto-chip"
                            title={`${isEn ? "Networks" : "الشبكات"}: ${a.networks.join(", ")}`}
                          >
                            {a.coin}
                          </span>
                        ))}
                      </div>
                    )}

                    {paypalEnabled && (
                      <button
                        type="button"
                        className="paypal-btn"
                        disabled={Boolean(busyGateway)}
                        onClick={() =>
                          handleGateway(`${plan.id}-paypal`, onPayPalCheckout, plan.id)
                        }
                      >
                        <Wallet size={16} />
                        {busyGateway === `${plan.id}-paypal`
                          ? isEn
                            ? "Redirecting to PayPal..."
                            : "جارٍ التحويل إلى PayPal..."
                          : isCurrent
                            ? isEn
                              ? "Extend 30d via PayPal"
                              : "تمديد 30 يوماً عبر PayPal"
                            : isEn
                              ? "Pay via PayPal"
                              : "الدفع عبر PayPal"}
                      </button>
                    )}

                    {stripeAvailableForPlan && (
                      <button
                        type="button"
                        className="stripe-btn"
                        disabled={Boolean(busyGateway)}
                        onClick={() =>
                          handleGateway(`${plan.id}-stripe`, onStripeCheckout, plan.id)
                        }
                      >
                        <CreditCard size={16} />
                        {busyGateway === `${plan.id}-stripe`
                          ? isEn
                            ? "Opening Stripe checkout..."
                            : "جارٍ فتح بوابة البطاقة..."
                          : isEn
                            ? "Pay by Card (Stripe)"
                            : "الدفع بالبطاقة البنكية (Stripe)"}
                      </button>
                    )}

                    {isCurrent && user.subscriptionStatus !== "cancelled" && onCancelSubscription && (
                      <button
                        type="button"
                        className="toolbar-btn"
                        disabled={Boolean(busyGateway)}
                        onClick={() =>
                          handleGateway(`${plan.id}-cancel`, () => onCancelSubscription(), plan.id)
                        }
                      >
                        {isEn ? "Cancel renewal" : "إلغاء التجديد التلقائي"}
                      </button>
                    )}

                    {!hasAnyGateway && (
                      <small className="gateway-note">
                        {isEn
                          ? "Configure Blokbay, PayPal, or Stripe keys in server/.env to enable live checkout."
                          : "أضف مفاتيح Blokbay أو PayPal أو Stripe في server/.env لتفعيل الدفع."}
                      </small>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {error && <div className="notice error">{error}</div>}
      </div>
    </div>
  );
}

export function PaymentStatusModal({
  state,
  lang = "ar",
  onRefresh,
  onRetry,
  onClose
}) {
  if (!state?.open) return null;

  const isEn = lang === "en";
  const { payment, loading, error, cancelledRedirect } = state;
  const rawStatus = payment?.status || (cancelledRedirect ? "failed" : "pending");
  const isPaid = rawStatus === "paid" || rawStatus === "completed";
  const isExpired = rawStatus === "expired";
  const isFailed = rawStatus === "failed" || (!isPaid && !isExpired && cancelledRedirect);
  const effectiveStatus = isPaid ? "paid" : isExpired ? "expired" : isFailed ? "failed" : "pending";
  const meta = STATUS_META[effectiveStatus] || STATUS_META.pending;
  const planName = payment?.plan === "business" ? "Business" : "Pro";

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="payment-result-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-result-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h3 id="payment-result-title">
            {isEn ? "Payment Status (Blokbay)" : "حالة طلب الدفع (Blokbay)"}
          </h3>
          <button
            type="button"
            className="icon-btn"
            aria-label={isEn ? "Close" : "إغلاق"}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        <div className={`payment-result-hero ${effectiveStatus}`}>
          {isPaid ? (
            <CheckCircle2 size={38} />
          ) : isExpired ? (
            <AlertCircle size={38} />
          ) : isFailed ? (
            <XCircle size={38} />
          ) : (
            <Clock size={38} />
          )}

          <span className={`pay-status-badge ${meta.cls}`}>{meta.label}</span>

          <h4>
            {isPaid
              ? isEn
                ? `Payment confirmed! ${planName} plan is now active.`
                : `تم تأكيد الدفع بنجاح وتفعيل باقة ${planName}!`
              : isExpired
                ? isEn
                  ? "Payment link expired"
                  : "انتهت صلاحية رابط الدفع"
                : isFailed
                  ? isEn
                    ? "Payment not completed"
                    : "لم تكتمل عملية الدفع"
                  : isEn
                    ? "Waiting for blockchain confirmation"
                    : "الطلب قيد انتظار التأكيد من الشبكة"}
          </h4>

          <p>
            {isPaid
              ? isEn
                ? `Verified on backend and upgraded your limits to ${planName}.`
                : `تم التحقق من المعاملة على الخادم وتحديث حدود حسابك إلى باقة ${planName}.`
              : isExpired
                ? isEn
                  ? "24 hours passed without payment. You can start a new request."
                  : "مضت 24 ساعة على إنشاء الطلب دون استلام التحويل. يمكنك إنشاء طلب جديد."
                : isFailed
                  ? isEn
                    ? "Payment was cancelled or failed. No subscription was granted."
                    : "تم إلغاء الدفع أو فشل الطلب. لم يتم تفعيل أي اشتراك؛ يمكنك المحاولة مجدداً."
                  : isEn
                    ? "Subscription is only granted after server Webhook confirmation."
                    : "لا يُمنح الاشتراك قبل تأكيد الشبكة وإشعار الخادم (Webhook). إذا أرسلت العملة للتو، انتظر قليلاً ثم حدّث الحالة."}
          </p>
        </div>

        {payment && (
          <div className="payment-details-box">
            <div>
              <small>{isEn ? "Reference:" : "المرجع:"}</small>
              <code dir="ltr">{payment.reference || payment.externalId}</code>
            </div>
            <div>
              <small>{isEn ? "Amount:" : "المبلغ:"}</small>
              <b dir="ltr">
                ${Number(payment.amount || 0).toFixed(2)} {payment.currency || "USD"}
              </b>
            </div>
            {payment.coin && (
              <div>
                <small>{isEn ? "Coin / Network:" : "العملة / الشبكة:"}</small>
                <b dir="ltr">
                  {payment.coin}
                  {payment.network ? ` (${payment.network})` : ""}
                </b>
              </div>
            )}
            {payment.txHash && (
              <div>
                <small>{isEn ? "Transaction Hash (TX):" : "معرّف المعاملة (TX):"}</small>
                <code dir="ltr" className="tx-hash">{payment.txHash}</code>
              </div>
            )}
          </div>
        )}

        {error && <div className="notice error">{error}</div>}

        <div className="payment-result-actions">
          {!isPaid && payment?.reference && (
            <button
              type="button"
              className="toolbar-btn"
              disabled={loading}
              onClick={() => onRefresh(payment.reference)}
            >
              <RefreshCw size={15} className={loading ? "spin-icon" : ""} />
              {loading ? (isEn ? "Checking..." : "جارٍ التحقق...") : isEn ? "Refresh Status" : "تحديث الحالة"}
            </button>
          )}

          {!isPaid && payment?.paymentUrl && rawStatus === "pending" && (
            <a
              href={payment.paymentUrl}
              className="blokbay-btn"
              style={{ textDecoration: "none" }}
            >
              <ExternalLink size={15} />
              {isEn ? "Go to Blokbay Checkout" : "الانتقال لصفحة الدفع في Blokbay"}
            </a>
          )}

          {(isFailed || isExpired) && onRetry && (
            <button type="button" className="primary" onClick={onRetry}>
              {isEn ? "Create New Request" : "إنشاء طلب دفع جديد"}
            </button>
          )}

          {isPaid && (
            <button type="button" className="primary" onClick={onClose}>
              {isEn ? "Back to Documents" : "العودة إلى المستندات"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function PrivacyModal({ open, lang = "ar", onClose }) {
  const [tab, setTab] = useState("privacy");
  if (!open) return null;
  const isEn = lang === "en";

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="privacy-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="privacy-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <div className="preview-title-wrap">
            <ShieldCheck size={18} />
            <h3 id="privacy-modal-title">
              {isEn ? "Privacy, Terms & Data Retention" : "الخصوصية، الشروط والاحتفاظ بالبيانات"}
            </h3>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label={isEn ? "Close" : "إغلاق"}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        <div className="tab-strip" style={{ padding: "12px 20px 0" }}>
          <button
            type="button"
            className={`tab-pill ${tab === "privacy" ? "active" : ""}`}
            onClick={() => setTab("privacy")}
          >
            {isEn ? "Privacy Policy" : "سياسة الخصوصية"}
          </button>
          <button
            type="button"
            className={`tab-pill ${tab === "terms" ? "active" : ""}`}
            onClick={() => setTab("terms")}
          >
            {isEn ? "Terms of Service" : "شروط الاستخدام"}
          </button>
          <button
            type="button"
            className={`tab-pill ${tab === "retention" ? "active" : ""}`}
            onClick={() => setTab("retention")}
          >
            {isEn ? "Data & Providers" : "الاحتفاظ والمزودون"}
          </button>
        </div>

        <div className="privacy-body">
          {tab === "privacy" && (
            <ul>
              <li>
                {isEn
                  ? "Every uploaded file, extracted text, and conversation history is strictly scoped to your account ID."
                  : "كل مستند وسجل محادثة مرتبطان بحسابك فقط ولا يمكن لأي مستخدم آخر الوصول إليهما."}
              </li>
              <li>
                {isEn
                  ? "Passwords are hashed with bcrypt, sessions use signed JWTs with token revocation on password resets, and inputs are sanitized against injection."
                  : "يتم تشفير كلمات المرور واستخدام رموز JWT مع إبطال الجلسات القديمة عند تغيير كلمة المرور وتنقية جميع المدخلات."}
              </li>
              <li>
                {isEn
                  ? "You can delete any individual document or permanently erase your entire account at any time from Account Settings."
                  : "يمكنك حذف أي مستند منفرد أو حذف حسابك بالكامل في أي وقت من إعدادات الحساب."}
              </li>
            </ul>
          )}

          {tab === "terms" && (
            <ul>
              <li>
                {isEn
                  ? "AI answers are grounded in your uploaded documents with page citations, but remain advisory—always verify legal or financial figures against the original file."
                  : "إجابات الذكاء الاصطناعي تعتمد على محتوى مستندك مع الاستشهاد بأرقام الصفحات، وتبقى استرشادية ويجب مراجعة المستند الأصلي للأمور القانونية والمالية."}
              </li>
              <li>
                {isEn
                  ? "Paid subscriptions (Pro / Business) run for 30 days per billing period and activate only after backend payment verification."
                  : "الاشتراكات المدفوعة (Pro / Business) تمتد 30 يوماً لكل دورة ولا تُفعّل إلا بعد التحقق الرسمي من الدفع عبر الخادم."}
              </li>
              <li>
                {isEn
                  ? "Automated abuse, quota circumvention, or uploading unlawful material may lead to account suspension."
                  : "يُمنع إساءة استخدام الحصص أو محاولة التحايل الأمني أو رفع محتوى مخالف، وقد يؤدي ذلك لتعليق الحساب."}
              </li>
            </ul>
          )}

          {tab === "retention" && (
            <ul>
              <li>
                {isEn
                  ? "Original files, page text chunks, and vector embeddings remain stored in MongoDB only until you delete the document or your account."
                  : "تُحفظ الملفات والنصوص المفهرسة ومتجهات البحث داخل قاعدة البيانات فقط حتى تحذف المستند أو الحساب."}
              </li>
              <li>
                {isEn
                  ? "Relevant document chunks (or OCR pages when enabled) are sent to Google Gemini solely to process your request."
                  : "تُرسل المقاطع ذات الصلة (أو الصفحات عند تفعيل OCR) إلى Google Gemini فقط لتوليد إجابتك وفهرسة البحث."}
              </li>
              <li>
                {isEn
                  ? "Billing payments are processed externally by Blokbay, PayPal, or Stripe; SmartDocs does not store card numbers or private wallet keys."
                  : "تُعالج المدفوعات عبر Blokbay أو PayPal أو Stripe؛ ولا يحتفظ SmartDocs بأرقام البطاقات أو مفاتيح المحافظ الخاصة."}
              </li>
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
