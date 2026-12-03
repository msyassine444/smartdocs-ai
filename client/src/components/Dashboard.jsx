import { FileText, HardDrive, Cpu, Sparkles, Clock, Plus, ArrowUpRight, FolderOpen, Search, Zap, CalendarDays } from "lucide-react";

function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export default function Dashboard({
  lang,
  user,
  docs,
  activity,
  onUploadClick,
  onOpenLibrary,
  onOpenPricing,
  onSelectDoc
}) {
  const isEn = lang === "en";
  const quota = user?.quota || {};
  const storageUsed = Number(user?.storageBytesUsed) || 0;
  const maxStorageBytes = (Number(quota.maxStorageMb) || 100) * 1024 * 1024;
  const storagePct = Math.min(100, Math.round((storageUsed / Math.max(1, maxStorageBytes)) * 100));
  const docLimit = Math.max(1, Number(quota.maxDocsPerUser) || 25);
  const docPct = Math.min(100, Math.round((docs.length / docLimit) * 100));
  const dailyAiLimit = Math.max(1, Number(quota.dailyAiLimit) || 50);
  const dailyAiUsed = Number(quota.dailyAiUsed) || 0;
  const dailyAiPct = Math.min(100, Math.round((dailyAiUsed / dailyAiLimit) * 100));
  const dateLabel = new Intl.DateTimeFormat(isEn ? "en-US" : "ar-EG", {
    weekday: "short", month: "short", day: "numeric"
  }).format(new Date());

  const planNames = {
    free: isEn ? "Free" : "المجانية",
    pro: isEn ? "Pro" : "الاحترافية (Pro)",
    business: isEn ? "Business" : "الأعمال (Business)"
  };
  const subLabels = {
    active: isEn ? "Active" : "نشط",
    cancelled: isEn ? "Cancelled (active until expiry)" : "ملغي (سارٍ حتى الانتهاء)",
    expired: isEn ? "Expired" : "منتهي"
  };

  return (
    <div className="dashboard-view">
      <div className="dash-head">
        <div className="dash-welcome-copy">
          <span className="dash-eyebrow"><CalendarDays size={14} /> {dateLabel}</span>
          <h1>{isEn ? `Welcome, ${user.name}` : `مرحباً، ${user.name}`}</h1>
          <p>{isEn ? "Your documents and AI workspace at a glance." : "نظرة سريعة على مستنداتك ومساحة عملك بالذكاء الاصطناعي."}</p>
        </div>
        <div className="dash-head-actions">
          <button type="button" className="dash-secondary-action" onClick={onOpenLibrary}>
            <FolderOpen size={16} /> {isEn ? "My Library" : "مكتبتي"}
          </button>
          <button type="button" className="primary" onClick={onUploadClick}>
            <Plus size={16} /> {isEn ? "Upload Document" : "رفع مستند"}
          </button>
        </div>
      </div>

      <div className="dash-stats-grid">
        <div className="dash-stat-card">
          <div className="dash-stat-top">
            <FileText size={18} />
            <span>{isEn ? "Documents" : "المستندات"}</span>
          </div>
          <b dir="ltr">
            {docs.length} / {quota.maxDocsPerUser ?? 25}
          </b>
          <div className="dash-stat-progress" role="progressbar" aria-label={isEn ? "Document limit used" : "المستندات المستخدمة"} aria-valuenow={docs.length} aria-valuemin={0} aria-valuemax={docLimit}>
            <span style={{ width: `${docPct}%` }} />
          </div>
          <small>
            {isEn ? "Max file size: " : "أقصى حجم للملف: "}
            <bdi dir="ltr">{quota.maxFileSizeMb ?? 5} MB</bdi>
          </small>
        </div>

        <div className="dash-stat-card">
          <div className="dash-stat-top">
            <HardDrive size={18} />
            <span>{isEn ? "Storage Used" : "مساحة التخزين"}</span>
          </div>
          <b dir="ltr">
            {formatBytes(storageUsed)} / {quota.maxStorageMb ?? 100} MB
          </b>
          <div className="progress-track" role="progressbar" aria-label={isEn ? "Storage used" : "مساحة التخزين المستخدمة"} aria-valuenow={storagePct} aria-valuemin={0} aria-valuemax={100}>
            <div className="progress-fill" style={{ width: `${storagePct}%` }} />
          </div>
          <small>{storagePct}% {isEn ? "used" : "مستخدم"}</small>
        </div>

        <div className="dash-stat-card">
          <div className="dash-stat-top">
            <Cpu size={18} />
            <span>{isEn ? "AI Usage & Tokens" : "استهلاك الذكاء الاصطناعي"}</span>
          </div>
          <b>
            <bdi dir="ltr">
              {quota.dailyAiUsed ?? 0} / {quota.dailyAiLimit ?? 50}
            </bdi>{" "}
            <small>{isEn ? "today" : "اليوم"}</small>
          </b>
          <div className="dash-stat-progress" role="progressbar" aria-label={isEn ? "Daily AI usage" : "استهلاك الذكاء الاصطناعي اليومي"} aria-valuenow={dailyAiUsed} aria-valuemin={0} aria-valuemax={dailyAiLimit}>
            <span style={{ width: `${dailyAiPct}%` }} />
          </div>
          <small>{dailyAiPct}% {isEn ? "of daily limit used" : "من الحد اليومي مستخدم"}</small>
          <small>
            {isEn ? "Monthly: " : "شهرياً: "}
            <bdi dir="ltr">
              {quota.monthlyAiUsed ?? 0}/{quota.monthlyAiLimit ?? 1000}
            </bdi>{" "}
            • <bdi dir="ltr">{(quota.monthlyTokensUsed ?? 0).toLocaleString()}</bdi>{" "}
            {isEn ? "tokens" : "توكن"}
          </small>
        </div>

        <div className="dash-stat-card plan-highlight">
          <div className="dash-stat-top">
            <Sparkles size={18} />
            <span>{isEn ? "Current Plan" : "الباقة الحالية"}</span>
          </div>
          <b>{planNames[user.plan] || planNames.free}</b>
          <small>
            {isEn ? "Status:" : "الحالة:"}{" "}
            {subLabels[user.subscriptionStatus] || subLabels.active}
            {user.proExpiresAt
              ? ` • ${new Date(user.proExpiresAt).toLocaleDateString(isEn ? "en-US" : "ar-EG")}`
              : ""}
          </small>
          <button type="button" className="dash-link-btn" onClick={onOpenPricing}>
            {user.plan === "free"
              ? isEn
                ? "Upgrade Plan"
                : "ترقية الباقة"
              : isEn
                ? "Manage Plan"
                : "إدارة الاشتراك"}{" "}
            <ArrowUpRight size={14} />
          </button>
        </div>
      </div>

      <div className="dash-panels">
        <div className="dash-panel dash-documents-panel">
          <div className="dash-panel-heading">
              {docs.length > 0 && <button type="button" className="dash-panel-link" onClick={onOpenLibrary}>{isEn ? "View all" : "عرض الكل"} <ArrowUpRight size={14} /></button>}
          </div>
          <h3>{isEn ? "Recent Documents" : "أحدث المستندات"}</h3>
          {!docs.length ? (
            <p className="muted" style={{ margin: 0 }}>
              {isEn ? "No documents uploaded yet." : "لم تقم برفع أي مستند بعد."}
            </p>
          ) : (
            <div className="dash-list">
              {(activity?.recentDocs?.length ? activity.recentDocs : docs.slice(0, 5)).map((d) => (
                <button
                  key={d._id || d.id}
                  type="button"
                  className="dash-list-item"
                  onClick={() => onSelectDoc(d)}
                >
                  <div>
                    <FileText size={15} />
                    <span title={d.originalName}>{d.originalName}</span>
                  </div>
                  <small>
                    {d.pageCount || 1} {isEn ? "pg" : "ص"} •{" "}
                    <bdi dir="ltr">{formatBytes(d.fileSize)}</bdi>
                  </small>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="dash-panel">
          <div className="dash-panel-heading">
            <h3><Clock size={15} /> {isEn ? "Recent AI Activity" : "النشاط الأخير للذكاء الاصطناعي"}</h3>
            <span className="dash-panel-caption"><Zap size={13} /> {isEn ? "Usage" : "الاستخدام"}</span>
          </div>
          {!activity?.recentAiLogs?.length ? (
            <p className="muted" style={{ margin: 0 }}>
              {isEn ? "No AI queries yet." : "لا توجد عمليات ذكاء اصطناعي مسجلة بعد."}
            </p>
          ) : (
            <div className="dash-list">
              {activity.recentAiLogs.map((log) => (
                <div key={log._id} className="dash-list-item static">
                  <div>
                    <b>{log.mode === "summarize" ? (isEn ? "Summary" : "تلخيص") : isEn ? "Q&A" : "سؤال"}</b>
                    <span title={log.document?.originalName}>
                      {log.document?.originalName || (isEn ? "Document" : "مستند")}
                    </span>
                  </div>
                  <small>
                    <bdi dir="ltr">{(log.totalTokens || 0).toLocaleString()} tok</bdi> •{" "}
                    {new Date(log.createdAt).toLocaleDateString(isEn ? "en-US" : "ar-EG")}
                  </small>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
