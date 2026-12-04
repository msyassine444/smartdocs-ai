import { useEffect, useState } from "react";
import { X, Shield, Users, CreditCard, Activity, LifeBuoy, Sliders, AlertTriangle } from "lucide-react";
import { apiClient, extractErrorMessage } from "../api.js";

export default function AdminPanel({ open, lang, onClose, onPlansUpdated }) {
  const isEn = lang === "en";
  const [tab, setTab] = useState("overview");
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [userQuery, setUserQuery] = useState("");
  const [plans, setPlans] = useState([]);
  const [payments, setPayments] = useState([]);
  const [logs, setLogs] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [replyMap, setReplyMap] = useState({});
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  async function loadTab(activeTab) {
    setFeedback(null);
    try {
      if (activeTab === "overview") {
        const r = await apiClient.get("/admin/overview");
        setOverview(r.data);
      } else if (activeTab === "users") {
        const r = await apiClient.get("/admin/users", { params: userQuery ? { q: userQuery } : {} });
        setUsers(r.data.users || []);
      } else if (activeTab === "plans") {
        const r = await apiClient.get("/admin/plans");
        setPlans(r.data.plans || []);
      } else if (activeTab === "payments") {
        const r = await apiClient.get("/admin/payments");
        setPayments(r.data.payments || []);
      } else if (activeTab === "logs") {
        const r = await apiClient.get("/admin/logs");
        setLogs(r.data.logs || []);
      } else if (activeTab === "support") {
        const r = await apiClient.get("/admin/support");
        setTickets(r.data.tickets || []);
      }
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err) });
    }
  }

  useEffect(() => {
    if (open) loadTab(tab);
  }, [open, tab]);

  if (!open) return null;

  async function updateUser(id, patch) {
    setBusy(true);
    setFeedback(null);
    try {
      const r = await apiClient.patch(`/admin/users/${id}`, patch);
      setFeedback({ type: "success", text: r.data.message });
      loadTab("users");
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function savePlan(plan) {
    setBusy(true);
    setFeedback(null);
    try {
      const r = await apiClient.put(`/admin/plans/${plan.slug}`, {
        nameAr: plan.nameAr,
        nameEn: plan.nameEn,
        priceMonthly: Number(plan.priceMonthly),
        maxDocs: Number(plan.maxDocs),
        maxFileSizeMb: Number(plan.maxFileSizeMb),
        maxStorageMb: Number(plan.maxStorageMb),
        dailyAiLimit: Number(plan.dailyAiLimit),
        monthlyAiLimit: Number(plan.monthlyAiLimit),
        monthlyTokenLimit: Number(plan.monthlyTokenLimit),
        maxTeamMembers: Number(plan.maxTeamMembers)
      });
      setFeedback({ type: "success", text: r.data.message });
      onPlansUpdated?.();
      loadTab("plans");
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function refundPayment(id) {
    setBusy(true);
    setFeedback(null);
    try {
      const r = await apiClient.post(`/admin/payments/${id}/refund`, {
        reason: "Admin dashboard refund",
        downgradeUser: true
      });
      setFeedback({ type: "success", text: r.data.message });
      loadTab("payments");
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function updateTicket(id, status) {
    setBusy(true);
    setFeedback(null);
    try {
      const r = await apiClient.patch(`/admin/support/${id}`, {
        status,
        adminReply: replyMap[id]
      });
      setFeedback({ type: "success", text: r.data.message });
      loadTab("support");
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  function editPlanField(slug, field, value) {
    setPlans((prev) => prev.map((p) => (p.slug === slug ? { ...p, [field]: value } : p)));
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="admin-modal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <div className="preview-title-wrap">
            <Shield size={18} />
            <h3>{isEn ? "Admin Dashboard" : "لوحة الإدارة والمراقبة"}</h3>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <div className="tab-strip">
          {[
            ["overview", isEn ? "Analytics & AI" : "التحليلات والتكاليف", Activity],
            ["users", isEn ? "Users" : "المستخدمون", Users],
            ["plans", isEn ? "Plans" : "الخطط والأسعار", Sliders],
            ["payments", isEn ? "Payments" : "المدفوعات", CreditCard],
            ["logs", isEn ? "Logs" : "سجل النظام", AlertTriangle],
            ["support", isEn ? "Support" : "التذاكر", LifeBuoy]
          ].map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              className={`tab-pill ${tab === id ? "active" : ""}`}
              onClick={() => setTab(id)}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>

        {feedback && (
          <div className={`notice ${feedback.type === "error" ? "error" : ""}`}>
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="admin-body">
          {tab === "overview" && overview && (
            <div className="admin-section">
              {overview.aiCosts?.budgetAlert && (
                <div className="notice error">
                  <span>
                    {isEn
                      ? `Budget alert: Monthly AI cost ($${overview.aiCosts.monthlyCostUsd}) reached >=80% of $${overview.aiCosts.monthlyBudgetUsd} budget.`
                      : `تنبيه ميزانية: تكلفة AI الشهرية ($${overview.aiCosts.monthlyCostUsd}) وصلت إلى 80% فأكثر من الميزانية ($${overview.aiCosts.monthlyBudgetUsd}).`}
                  </span>
                </div>
              )}

              <div className="admin-kpis">
                <div className="quota-card">
                  <small>{isEn ? "Total / Active Users" : "المستخدمون / النشطون"}</small>
                  <b>
                    {overview.analytics.totalUsers} / {overview.analytics.activeUsers7d}
                  </b>
                </div>
                <div className="quota-card">
                  <small>{isEn ? "Paid Subs / Cancelled" : "اشتراكات نشطة / ملغاة"}</small>
                  <b>
                    {overview.analytics.activePaidSubscriptions} / {overview.analytics.cancelledSubscriptions}
                  </b>
                </div>
                <div className="quota-card">
                  <small>{isEn ? "Revenue / Conversion" : "الإيرادات / التحويل"}</small>
                  <b>
                    ${overview.analytics.totalRevenueUsd} ({overview.analytics.conversionRate}%)
                  </b>
                </div>
                <div className="quota-card">
                  <small>{isEn ? "Monthly AI Tokens & Cost" : "رموز وتكلفة AI الشهري"}</small>
                  <b>
                    {(overview.aiCosts.monthlyTokens || 0).toLocaleString()} (${overview.aiCosts.monthlyCostUsd})
                  </b>
                </div>
                <div className="quota-card">
                  <small>{isEn ? "Avg Cost / Request" : "متوسط تكلفة الطلب"}</small>
                  <b>${overview.aiCosts.avgCostPerRequestUsd}</b>
                </div>
                <div className="quota-card">
                  <small>{isEn ? "Backend Health" : "حالة الخادم"}</small>
                  <b>
                    {overview.system.dbConnected ? "DB OK" : "DB ERR"} • {overview.system.memoryRssMb} MB
                  </b>
                </div>
              </div>

              {overview.aiCosts?.topUsers?.length > 0 && (
                <div className="admin-subcard">
                  <h4>{isEn ? "Top AI Consumers (This Month)" : "أعلى المستخدمين استهلاكاً للـ AI هذا الشهر"}</h4>
                  <div className="payment-history">
                    {overview.aiCosts.topUsers.map((u) => (
                      <div key={u.userId} className="payment-row">
                        <div>
                          <b>{u.name}</b>
                          <small>
                            {u.email} • {u.plan} • {u.requests} req
                          </small>
                        </div>
                        <span className="payment-amount">
                          {u.tokens.toLocaleString()} tok (${u.costUsd})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "users" && (
            <div className="admin-section">
              <form
                className="inline-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  loadTab("users");
                }}
              >
                <input
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  placeholder={isEn ? "Search name or email..." : "ابحث بالاسم أو البريد..."}
                />
                <button type="submit" className="primary">
                  {isEn ? "Search" : "بحث"}
                </button>
              </form>

              <div className="admin-list">
                {users.map((u) => (
                  <div key={u._id} className="admin-row-card">
                    <div>
                      <b>
                        {u.name} ({u.role})
                      </b>
                      <small>
                        {u.email} • {u.plan} • {u.status}
                      </small>
                    </div>
                    <div className="admin-row-actions">
                      {u.role === "owner" ? (
                        <span className="pay-status-badge paid">
                          {isEn ? "Primary owner — protected" : "المالك الأساسي — محمي"}
                        </span>
                      ) : (
                        <>
                          <select
                            className="select-input compact"
                            value={u.plan}
                            disabled={busy}
                            onChange={(e) => updateUser(u._id, { plan: e.target.value })}
                          >
                            <option value="free">Free</option>
                            <option value="pro">Pro</option>
                            <option value="business">Business</option>
                          </select>
                          <select
                            className="select-input compact"
                            value={u.role || "user"}
                            disabled={busy}
                            onChange={(e) => updateUser(u._id, { role: e.target.value })}
                          >
                            <option value="user">{isEn ? "User" : "مستخدم (User)"}</option>
                            <option value="premium">{isEn ? "Premium" : "عضو مميز (Premium)"}</option>
                            <option value="support">{isEn ? "Support" : "الدعم الفني (Support)"}</option>
                            <option value="moderator">{isEn ? "Moderator" : "المشرف (Moderator)"}</option>
                            <option value="admin">{isEn ? "Admin" : "المدير (Admin)"}</option>
                            <option value="super_admin">{isEn ? "Super Admin" : "المدير العام (Super Admin)"}</option>
                          </select>
                          <button
                            type="button"
                            className="toolbar-btn"
                            disabled={busy}
                            onClick={() =>
                              updateUser(u._id, {
                                status: u.status === "suspended" ? "active" : "suspended"
                              })
                            }
                          >
                            {u.status === "suspended" ? (isEn ? "Activate" : "تفعيل") : isEn ? "Suspend" : "تعليق"}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "plans" && (
            <div className="admin-plans-grid">
              {plans.map((p) => (
                <div key={p.slug} className="admin-subcard">
                  <h4>
                    {p.slug.toUpperCase()} — {isEn ? p.nameEn : p.nameAr}
                  </h4>
                  <div className="plan-edit-grid">
                    <label>
                      {isEn ? "Price ($/mo)" : "السعر ($/شهر)"}
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={p.priceMonthly}
                        onChange={(e) => editPlanField(p.slug, "priceMonthly", e.target.value)}
                      />
                    </label>
                    <label>
                      {isEn ? "Max Docs" : "عدد المستندات"}
                      <input
                        type="number"
                        min="1"
                        value={p.maxDocs}
                        onChange={(e) => editPlanField(p.slug, "maxDocs", e.target.value)}
                      />
                    </label>
                    <label>
                      {isEn ? "Max File (MB)" : "حجم الملف (MB)"}
                      <input
                        type="number"
                        min="1"
                        max="15"
                        value={p.maxFileSizeMb}
                        onChange={(e) => editPlanField(p.slug, "maxFileSizeMb", e.target.value)}
                      />
                    </label>
                    <label>
                      {isEn ? "Storage (MB)" : "التخزين (MB)"}
                      <input
                        type="number"
                        min="1"
                        value={p.maxStorageMb}
                        onChange={(e) => editPlanField(p.slug, "maxStorageMb", e.target.value)}
                      />
                    </label>
                    <label>
                      {isEn ? "Daily AI Limit" : "حد AI اليومي"}
                      <input
                        type="number"
                        min="1"
                        value={p.dailyAiLimit}
                        onChange={(e) => editPlanField(p.slug, "dailyAiLimit", e.target.value)}
                      />
                    </label>
                    <label>
                      {isEn ? "Monthly AI Limit" : "حد AI الشهري"}
                      <input
                        type="number"
                        min="1"
                        value={p.monthlyAiLimit}
                        onChange={(e) => editPlanField(p.slug, "monthlyAiLimit", e.target.value)}
                      />
                    </label>
                    <label>
                      {isEn ? "Monthly Tokens" : "حد Tokens الشهري"}
                      <input
                        type="number"
                        min="1000"
                        value={p.monthlyTokenLimit}
                        onChange={(e) => editPlanField(p.slug, "monthlyTokenLimit", e.target.value)}
                      />
                    </label>
                    <label>
                      {isEn ? "Team Seats" : "أعضاء الفريق"}
                      <input
                        type="number"
                        min="1"
                        value={p.maxTeamMembers}
                        onChange={(e) => editPlanField(p.slug, "maxTeamMembers", e.target.value)}
                      />
                    </label>
                  </div>
                  <button type="button" className="primary" disabled={busy} onClick={() => savePlan(p)}>
                    {isEn ? "Save Plan" : "حفظ التغييرات"}
                  </button>
                </div>
              ))}
            </div>
          )}

          {tab === "payments" && (
            <div className="admin-list">
              {payments.map((pay) => (
                <div key={pay._id} className="admin-row-card">
                  <div>
                    <b>
                      {pay.owner?.email || "User"} • {pay.provider} ({pay.plan})
                    </b>
                    <small>
                      ${pay.amount} {pay.currency} • {pay.status} •{" "}
                      {new Date(pay.createdAt).toLocaleDateString()}
                    </small>
                  </div>
                  {(pay.status === "paid" || pay.status === "completed") && (
                    <button
                      type="button"
                      className="toolbar-btn"
                      disabled={busy}
                      onClick={() => refundPayment(pay._id)}
                    >
                      {isEn ? "Mark Refunded" : "تسجيل استرداد"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {tab === "logs" && (
            <div className="admin-list">
              {logs.map((l) => (
                <div key={l._id} className="admin-row-card">
                  <div>
                    <b>
                      [{l.level}] {l.category}: {l.action}
                    </b>
                    <small>
                      {l.actor?.email || l.target || "-"} • {new Date(l.createdAt).toLocaleString()}
                    </small>
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === "support" && (
            <div className="admin-list">
              {tickets.map((t) => (
                <div key={t._id} className="ticket-card">
                  <div className="ticket-top">
                    <b>
                      {t.subject} ({t.email})
                    </b>
                    <span className={`pay-status-badge ${t.status === "resolved" ? "paid" : "pending"}`}>
                      {t.status}
                    </span>
                  </div>
                  <p>{t.message}</p>
                  <div className="inline-form">
                    <input
                      value={replyMap[t._id] ?? t.adminReply ?? ""}
                      onChange={(e) => setReplyMap((m) => ({ ...m, [t._id]: e.target.value }))}
                      placeholder={isEn ? "Write reply..." : "اكتب رد الإدارة..."}
                    />
                    <button
                      type="button"
                      className="primary"
                      disabled={busy}
                      onClick={() => updateTicket(t._id, "resolved")}
                    >
                      {isEn ? "Reply & Resolve" : "رد وإغلاق"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
