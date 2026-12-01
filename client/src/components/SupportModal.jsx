import { useEffect, useState } from "react";
import { X, LifeBuoy, Users, Send, Trash2, UserPlus } from "lucide-react";
import { apiClient, extractErrorMessage } from "../api.js";

export default function SupportModal({ open, lang, user, onClose, onOpenPricing }) {
  const isEn = lang === "en";
  const [tab, setTab] = useState("support");
  const [tickets, setTickets] = useState([]);
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState("general");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [orgState, setOrgState] = useState({
    canManageTeam: false,
    maxTeamMembers: 1,
    organization: null,
    isOwner: false
  });
  const [orgName, setOrgName] = useState("");
  const [memberEmail, setMemberEmail] = useState("");

  async function loadSupport() {
    try {
      const r = await apiClient.get("/support");
      setTickets(r.data.tickets || []);
    } catch {
      // ignore cleanly
    }
  }

  async function loadOrg() {
    try {
      const r = await apiClient.get("/org");
      setOrgState(r.data);
      setOrgName(r.data.organization?.name || "");
    } catch {
      // ignore cleanly
    }
  }

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    loadSupport();
    loadOrg();
  }, [open, user?.plan]);

  if (!open || !user) return null;

  async function handleTicketSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const r = await apiClient.post("/support", { subject, category, message });
      setSubject("");
      setMessage("");
      setFeedback({ type: "success", text: r.data.message });
      loadSupport();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveOrg(e) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const r = await apiClient.post("/org", { name: orgName });
      setFeedback({ type: "success", text: r.data.message });
      loadOrg();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMember(e) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const r = await apiClient.post("/org/members", { email: memberEmail });
      setMemberEmail("");
      setFeedback({ type: "success", text: r.data.message });
      loadOrg();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveMember(memberId) {
    setBusy(true);
    setFeedback(null);
    try {
      const r = await apiClient.delete(`/org/members/${memberId}`);
      setFeedback({ type: "success", text: r.data.message });
      loadOrg();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="support-modal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h3>{isEn ? "Support & Team Workspace" : "الدعم الفني وإدارة الفريق"}</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <div className="tab-strip">
          <button
            type="button"
            className={`tab-pill ${tab === "support" ? "active" : ""}`}
            onClick={() => setTab("support")}
          >
            <LifeBuoy size={14} /> {isEn ? "Support Tickets" : "تذاكر الدعم"}
          </button>
          <button
            type="button"
            className={`tab-pill ${tab === "team" ? "active" : ""}`}
            onClick={() => setTab("team")}
          >
            <Users size={14} /> {isEn ? "Business Team" : "فريق الأعمال"}
          </button>
        </div>

        {tab === "support" ? (
          <>
            <form className="account-section" style={{ borderTop: 0, paddingTop: 0 }} onSubmit={handleTicketSubmit}>
              <input
                required
                maxLength={160}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={isEn ? "Ticket subject..." : "عنوان الطلب أو المشكلة..."}
              />
              <select
                className="select-input"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="general">{isEn ? "General" : "عام"}</option>
                <option value="billing">{isEn ? "Billing & Subscriptions" : "الفوترة والاشتراكات"}</option>
                <option value="technical">{isEn ? "Technical Issue" : "مشكلة تقنية"}</option>
                <option value="privacy">{isEn ? "Privacy & Data" : "الخصوصية والبيانات"}</option>
              </select>
              <textarea
                rows={3}
                required
                minLength={10}
                maxLength={3000}
                className="textarea-input"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={isEn ? "Describe your issue in detail..." : "اشرح تفاصيل مشكلتك هنا..."}
              />
              <button type="submit" className="primary" disabled={busy}>
                <Send size={15} /> {isEn ? "Submit Ticket" : "إرسال التذكرة"}
              </button>
            </form>

            {tickets.length > 0 && (
              <div className="ticket-list">
                {tickets.map((t) => (
                  <div key={t._id} className="ticket-card">
                    <div className="ticket-top">
                      <b>{t.subject}</b>
                      <span className={`pay-status-badge ${t.status === "resolved" ? "paid" : "pending"}`}>
                        {t.status}
                      </span>
                    </div>
                    <p>{t.message}</p>
                    {t.adminReply && (
                      <div className="ticket-reply">
                        <small>{isEn ? "Admin Reply:" : "رد الدعم:"}</small>
                        <p>{t.adminReply}</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="team-tab">
            {!orgState.canManageTeam && !orgState.organization ? (
              <div className="payment-result-hero">
                <Users size={30} />
                <h4>{isEn ? "Business Team Management" : "إدارة فريق العمل (Business)"}</h4>
                <p>
                  {isEn
                    ? "Upgrade to the Business plan to create a company workspace and invite team members."
                    : "قم بالترقية إلى باقة الأعمال (Business) لإنشاء مساحة شركة وإضافة أعضاء فريقك."}
                </p>
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    onClose();
                    onOpenPricing();
                  }}
                >
                  {isEn ? "View Business Plan" : "عرض باقة الأعمال"}
                </button>
              </div>
            ) : (
              <>
                {orgState.canManageTeam && (
                  <form className="account-section" style={{ borderTop: 0, paddingTop: 0 }} onSubmit={handleSaveOrg}>
                    <h4>{isEn ? "Workspace Name" : "اسم المؤسسة"}</h4>
                    <div className="inline-form">
                      <input
                        required
                        value={orgName}
                        onChange={(e) => setOrgName(e.target.value)}
                        placeholder={isEn ? "Company or team name" : "اسم الشركة أو الفريق"}
                      />
                      <button type="submit" className="primary" disabled={busy}>
                        {isEn ? "Save" : "حفظ"}
                      </button>
                    </div>
                  </form>
                )}

                {orgState.organization && (
                  <>
                    {orgState.isOwner && (
                      <form className="account-section" onSubmit={handleAddMember}>
                        <h4>
                          <UserPlus size={15} />{" "}
                          {isEn
                            ? `Add Member (${(orgState.organization.members?.length || 0) + 1}/${orgState.maxTeamMembers})`
                            : `إضافة عضو (${(orgState.organization.members?.length || 0) + 1}/${orgState.maxTeamMembers})`}
                        </h4>
                        <div className="inline-form">
                          <input
                            type="email"
                            required
                            value={memberEmail}
                            onChange={(e) => setMemberEmail(e.target.value)}
                            placeholder="teammate@company.com"
                            dir="ltr"
                          />
                          <button type="submit" className="primary" disabled={busy}>
                            {isEn ? "Add" : "إضافة"}
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="payment-history">
                      {(orgState.organization.members || []).map((m) => (
                        <div key={m.user} className="payment-row">
                          <div>
                            <b>{m.name || m.email}</b>
                            <small>{m.email}</small>
                          </div>
                          {orgState.isOwner && (
                            <button
                              type="button"
                              className="icon-btn"
                              onClick={() => handleRemoveMember(m.user)}
                              title={isEn ? "Remove member" : "إزالة العضو"}
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        )}

        {feedback && (
          <div className={`notice ${feedback.type === "error" ? "error" : ""}`}>
            <span>{feedback.text}</span>
          </div>
        )}
      </div>
    </div>
  );
}
