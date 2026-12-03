import { useEffect, useMemo, useRef, useState } from "react";
import {
  FileText,
  UploadCloud,
  Trash2,
  LogOut,
  Send,
  Square,
  Menu,
  X,
  Plus,
  ShieldCheck,
  ScrollText,
  Copy,
  Check,
  Search,
  Eye,
  Pencil,
  Download,
  Eraser,
  Settings,
  PanelLeftOpen,
  PanelLeftClose,
  RefreshCw,
  Sparkles,
  LayoutDashboard,
  LifeBuoy,
  ShieldAlert,
  Languages,
  FileDown,
  House,
  FolderOpen,
  MessageCircle,
  UserRound,
  ArrowUpRight
} from "lucide-react";
import {
  API_BASE,
  apiClient,
  extractErrorMessage,
  readSSEStream,
  setApiLanguage,
  setAuthToken
} from "./api.js";
import { TRANSLATIONS } from "./i18n/translations.js";
import Markdown from "./components/Markdown.jsx";
import DocumentViewer from "./components/DocumentViewer.jsx";
import Dashboard from "./components/Dashboard.jsx";
import SupportModal from "./components/SupportModal.jsx";
import AdminPanel from "./components/AdminPanel.jsx";
import {
  AccountModal,
  DeleteDocumentModal,
  PaymentStatusModal,
  PreviewDocumentModal,
  PricingModal,
  PrivacyModal,
  RenameDocumentModal
} from "./components/Modals.jsx";

const MAX_UPLOAD_MB_CEILING = 15;
const ACCEPTED_FILES = ".pdf,.docx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp";
const ALLOWED_EXT_RE = /\.(pdf|docx|txt|md|csv|png|jpe?g|webp)$/i;

function getDocId(doc) {
  return doc ? String(doc._id || doc.id || "") : "";
}

function isSupportedFile(file) {
  return Boolean(file && ALLOWED_EXT_RE.test(file.name || ""));
}

function mergeMessages(base, incoming) {
  const seen = new Set(base.map((m) => String(m._id)));
  return [...base, ...incoming.filter((m) => !seen.has(String(m._id)))];
}

function formatNumber(n, lang = "ar") {
  return new Intl.NumberFormat(lang === "en" ? "en-US" : "ar-EG").format(n || 0);
}

export default function App() {
  const [lang, setLang] = useState(() => (localStorage.getItem("sd_lang") === "en" ? "en" : "ar"));
  const t = TRANSLATIONS[lang] || TRANSLATIONS.ar;

  const [token, setTokenState] = useState(() => localStorage.getItem("sd_token"));
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(() => Boolean(localStorage.getItem("sd_token")));
  const [authMode, setAuthMode] = useState("login"); // login | register | forgot | reset
  const [resetToken, setResetToken] = useState("");
  const [auth, setAuth] = useState({ name: "", email: "", password: "" });

  const [viewMode, setViewMode] = useState("dashboard"); // dashboard | library | chat
  const [dashActivity, setDashActivity] = useState(null);
  const [docs, setDocs] = useState([]);
  const [docQuery, setDocQuery] = useState("");
  const [sortBy, setSortBy] = useState("newest"); // newest | name | size | pages
  const [selected, setSelected] = useState(null);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState([]);
  const [asking, setAsking] = useState(null);
  const [busy, setBusy] = useState(false);
  const [uploadState, setUploadState] = useState({
    active: false,
    progress: 0,
    phase: "uploading",
    filename: ""
  });
  const [duplicatePrompt, setDuplicatePrompt] = useState(null);
  const [notice, setNotice] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [ocrMode, setOcrMode] = useState(false);
  const [reExtracting, setReExtracting] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [plans, setPlans] = useState([]);
  const [gateways, setGateways] = useState({ blokbay: false, blokbayAssets: [], paypal: false, stripe: false });
  const [payments, setPayments] = useState([]);
  const [billingConfigured, setBillingConfigured] = useState(false);
  const [pricingOpen, setPricingOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [paymentStatusModal, setPaymentStatusModal] = useState({
    open: false,
    payment: null,
    loading: false,
    error: "",
    cancelledRedirect: false
  });

  // Modals state
  const [docToDelete, setDocToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [docToRename, setDocToRename] = useState(null);
  const [renaming, setRenaming] = useState(false);
  const [previewState, setPreviewState] = useState({
    doc: null,
    text: "",
    loading: false,
    error: ""
  });
  const [accountOpen, setAccountOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  const fileRef = useRef(null);
  const reExtractRef = useRef(null);
  const endRef = useRef(null);
  const textareaRef = useRef(null);
  const abortRef = useRef(null);
  const uploadAbortRef = useRef(null);

  const selectedId = getDocId(selected);
  const selectedIdRef = useRef("");
  selectedIdRef.current = selectedId;

  const isAskingThisDoc = Boolean(asking && asking === selectedId);
  const isAskingAny = Boolean(asking);

  const filteredDocs = useMemo(() => {
    const q = docQuery.trim().toLowerCase();
    const matched = q
      ? docs.filter((d) => (d.originalName || "").toLowerCase().includes(q))
      : [...docs];

    matched.sort((a, b) => {
      if (sortBy === "name") {
        return (a.originalName || "").localeCompare(b.originalName || "", lang === "en" ? "en" : "ar");
      }
      if (sortBy === "size") {
        return (Number(b.fileSize) || 0) - (Number(a.fileSize) || 0);
      }
      if (sortBy === "pages") {
        return (Number(b.pageCount) || 0) - (Number(a.pageCount) || 0);
      }
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });
    return matched;
  }, [docs, docQuery, sortBy, lang]);

  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === "assistant" && !messages[i].streaming) {
        return String(messages[i]._id);
      }
    }
    return null;
  }, [messages]);

  function showNotice(text, type = "success") {
    setNotice(text ? { text, type } : null);
  }

  function logout(reason = "", reasonType = "error") {
    abortRef.current?.abort();
    abortRef.current = null;
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    localStorage.removeItem("sd_token");
    setTokenState(null);
    setAuthToken(null);
    setUser(null);
    setDocs([]);
    setDashActivity(null);
    setDocQuery("");
    setSelected(null);
    setMessages([]);
    setAsking(null);
    setUploadState({ active: false, progress: 0, phase: "uploading", filename: "" });
    setDuplicatePrompt(null);
    setViewerOpen(false);
    setDocToDelete(null);
    setDocToRename(null);
    setAccountOpen(false);
    setPricingOpen(false);
    setSupportOpen(false);
    setAdminOpen(false);
    setPaymentStatusModal({
      open: false,
      payment: null,
      loading: false,
      error: "",
      cancelledRedirect: false
    });
    setPreviewState({ doc: null, text: "", loading: false, error: "" });
    if (reason) showNotice(reason, reasonType);
  }

  useEffect(() => {
    localStorage.setItem("sd_lang", lang);
    document.documentElement.lang = lang === "en" ? "en" : "ar";
    document.documentElement.dir = lang === "en" ? "ltr" : "rtl";
    setApiLanguage(lang);
  }, [lang]);

  function toggleLang() {
    setLang((prev) => (prev === "ar" ? "en" : "ar"));
  }

  function navigateToView(nextView) {
    if (!["dashboard", "library", "chat"].includes(nextView)) return;
    setViewMode(nextView);
    if (nextView !== "chat") setViewerOpen(false);
    if (nextView === "dashboard") loadDashboardSummary();
  }

  useEffect(() => {
    setAuthToken(token);
  }, [token]);

  useEffect(() => {
    const interceptorId = apiClient.interceptors.response.use(
      (response) => response,
      (error) => {
        const url = error?.config?.url || "";
        const isAuthPublic =
          url.includes("/auth/login") ||
          url.includes("/auth/register") ||
          url.includes("/auth/verify-email") ||
          url.includes("/auth/forgot-password") ||
          url.includes("/auth/reset-password") ||
          url.includes("/auth/change-password") ||
          url.includes("/auth/account");
        if (error?.response?.status === 401 && !isAuthPublic) {
          logout("انتهت جلستك. يرجى تسجيل الدخول مجدداً.");
        }
        return Promise.reject(error);
      }
    );
    return () => apiClient.interceptors.response.eject(interceptorId);
  }, []);

  async function refreshBlokbayPaymentStatus(reference, cancelledRedirect = false) {
    if (!reference) return;
    setPaymentStatusModal((prev) => ({
      ...prev,
      open: true,
      loading: true,
      error: "",
      cancelledRedirect: prev.cancelledRedirect || cancelledRedirect
    }));

    try {
      const r = await apiClient.get(`/billing/blokbay/status/${encodeURIComponent(reference)}`);
      const pay = r.data?.payment || null;
      if (r.data?.user) {
        setUser(r.data.user);
      }
      setPaymentStatusModal((prev) => ({
        ...prev,
        open: true,
        payment: pay,
        loading: false,
        error: "",
        cancelledRedirect:
          pay?.status === "paid" || pay?.status === "expired"
            ? false
            : prev.cancelledRedirect || cancelledRedirect
      }));
    } catch (e) {
      setPaymentStatusModal((prev) => ({
        ...prev,
        open: true,
        loading: false,
        error: extractErrorMessage(e)
      }));
    }
  }

  // Handle ?verify_token / ?reset_token / ?blokbay / ?paypal / ?billing links and verify stored JWT on startup.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const vToken = params.get("verify_token");
    const rToken = params.get("reset_token");
    const billingStatus = params.get("billing");
    const paypalStatus = params.get("paypal");
    const paypalOrderId = params.get("token");
    const blokbayStatus = params.get("blokbay");
    const blokbayRef = params.get("ref");

    if (vToken || rToken || billingStatus || paypalStatus || blokbayStatus) {
      window.history.replaceState({}, "", window.location.pathname);
    }

    if (billingStatus === "success") {
      showNotice("تمت عملية الاشتراك بنجاح! قد يستغرق تفعيل الباقة لحظات.", "success");
    } else if (billingStatus === "cancel" || paypalStatus === "cancel") {
      showNotice("تم إلغاء عملية الدفع.", "error");
    }

    if (rToken) {
      setResetToken(rToken);
      setAuthMode("reset");
      setAuthChecking(false);
      return;
    }

    if (vToken) {
      setBusy(true);
      apiClient
        .post("/auth/verify-email", { token: vToken })
        .then((r) => {
          localStorage.setItem("sd_token", r.data.token);
          setAuthToken(r.data.token);
          setTokenState(r.data.token);
          setUser(r.data.user);
          showNotice(r.data.message || "تم تفعيل البريد الإلكتروني بنجاح.", "success");
        })
        .catch((e) => showNotice(extractErrorMessage(e), "error"))
        .finally(() => {
          setBusy(false);
          setAuthChecking(false);
        });
      return;
    }

    if (!token) {
      setAuthChecking(false);
      return;
    }

    setAuthToken(token);
    if (paypalStatus === "success" && paypalOrderId) {
      setBusy(true);
      apiClient
        .post("/billing/paypal/capture-order", { orderId: paypalOrderId })
        .then((r) => {
          setUser(r.data.user);
          showNotice(r.data.message || "تم تفعيل الباقة الاحترافية بنجاح!", "success");
        })
        .catch((e) => {
          showNotice(extractErrorMessage(e), "error");
          return apiClient.get("/auth/me").then((r) => setUser(r.data.user));
        })
        .catch(() => logout())
        .finally(() => {
          setBusy(false);
          setAuthChecking(false);
        });
      return;
    }

    apiClient
      .get("/auth/me")
      .then((r) => {
        setUser(r.data.user);
        if (blokbayStatus && blokbayRef) {
          refreshBlokbayPaymentStatus(blokbayRef, blokbayStatus === "cancel");
        }
      })
      .catch(() => logout())
      .finally(() => setAuthChecking(false));
  }, []);

  useEffect(() => {
    const ref = paymentStatusModal.payment?.reference;
    const status = paymentStatusModal.payment?.status;
    if (
      !paymentStatusModal.open ||
      !ref ||
      status !== "pending" ||
      paymentStatusModal.cancelledRedirect
    ) {
      return;
    }

    const timer = setInterval(() => {
      refreshBlokbayPaymentStatus(ref, false);
    }, 5000);
    return () => clearInterval(timer);
  }, [
    paymentStatusModal.open,
    paymentStatusModal.payment?.reference,
    paymentStatusModal.payment?.status,
    paymentStatusModal.cancelledRedirect
  ]);

  function loadPlans() {
    return apiClient
      .get("/billing/plans")
      .then((r) => {
        setPlans(r.data.plans || []);
        setGateways(
          r.data.gateways || { blokbay: false, blokbayAssets: [], paypal: false, stripe: false }
        );
        setBillingConfigured(Boolean(r.data.billingConfigured));
      })
      .catch(() => {});
  }

  function loadDashboardSummary() {
    return apiClient
      .get("/documents/dashboard/summary")
      .then((r) => setDashActivity(r.data || null))
      .catch(() => {});
  }

  useEffect(() => {
    if (user) {
      loadDocs();
      loadPlans();
      loadDashboardSummary();
    }
  }, [user?.id]);

  useEffect(() => {
    if (accountOpen && user) {
      apiClient
        .get("/billing/history")
        .then((r) => setPayments(r.data.payments || []))
        .catch(() => {});
    }
  }, [accountOpen, user?.plan, paymentStatusModal.payment?.status]);

  // Load saved messages whenever the selected document changes.
  useEffect(() => {
    setMessages([]);
    if (!selectedId) return;

    let cancelled = false;
    apiClient
      .get(`/documents/${selectedId}/messages`)
      .then((r) => {
        if (!cancelled) {
          setMessages((prev) => mergeMessages(r.data.messages, prev));
        }
      })
      .catch((e) => {
        if (!cancelled) showNotice(extractErrorMessage(e), "error");
      });

    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, asking]);

  useEffect(() => {
    if (!notice || notice.type !== "success") return;
    const timer = setTimeout(() => setNotice(null), 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, [question]);

  async function loadDocs(preferId = null) {
    try {
      const r = await apiClient.get("/documents");
      const list = r.data.documents || [];
      setDocs(list);

      setSelected((current) => {
        const targetId = preferId || getDocId(current);
        if (targetId) {
          const match = list.find((d) => getDocId(d) === targetId);
          if (match) return match;
        }
        return list[0] || null;
      });

      return list;
    } catch (e) {
      showNotice(extractErrorMessage(e), "error");
      return [];
    }
  }

  async function submitAuth(e) {
    e.preventDefault();
    setBusy(true);
    setNotice(null);

    try {
      if (authMode === "forgot") {
        const r = await apiClient.post("/auth/forgot-password", { email: auth.email });
        showNotice(r.data.message, "success");
        return;
      }

      if (authMode === "reset") {
        const r = await apiClient.post("/auth/reset-password", {
          token: resetToken,
          newPassword: auth.password
        });
        setAuth({ name: "", email: "", password: "" });
        setResetToken("");
        setAuthMode("login");
        showNotice(r.data.message, "success");
        return;
      }

      const path = authMode === "login" ? "/auth/login" : "/auth/register";
      const r = await apiClient.post(path, auth);
      if (r.data.verificationRequired) {
        setAuthMode("login");
        showNotice(r.data.message, "success");
        return;
      }

      localStorage.setItem("sd_token", r.data.token);
      setAuthToken(r.data.token);
      setTokenState(r.data.token);
      setUser(r.data.user);
      setAuth({ name: "", email: "", password: "" });
    } catch (e) {
      showNotice(extractErrorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  function uploadFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    handleFile(file);
  }

  function cancelActiveUpload() {
    uploadAbortRef.current?.abort();
  }

  async function handleFile(file, allowDuplicate = false) {
    if (!file || uploadAbortRef.current) return;

    if (!isSupportedFile(file)) {
      showNotice(
        lang === "en"
          ? "Unsupported file type. Supported: PDF, DOCX, TXT, MD, CSV, PNG, JPG, WEBP."
          : "نوع الملف غير مدعوم. الصيغ المدعومة: PDF، Word (.docx)، نصوص (.txt/.md/.csv)، وصور (PNG/JPG/WEBP).",
        "error"
      );
      return;
    }

    if (!Number.isFinite(file.size) || file.size <= 0) {
      showNotice(
        lang === "en" ? "This file is empty or cannot be read. Choose another file." : "الملف فارغ أو تعذرت قراءته. اختر ملفاً آخر.",
        "error"
      );
      return;
    }

    const maxFileMb = Math.min(MAX_UPLOAD_MB_CEILING, Number(user?.quota?.maxFileSizeMb) || 10);
    if (file.size > maxFileMb * 1024 * 1024) {
      showNotice(
        lang === "en"
          ? `File exceeds your plan limit (${maxFileMb} MB).`
          : `حجم الملف أكبر من الحد المسموح في باقتك (${maxFileMb} ميغابايت).`,
        "error"
      );
      return;
    }

    const form = new FormData();
    form.append("file", file);

    const controller = new AbortController();
    uploadAbortRef.current = controller;

    setBusy(true);
    setNotice(null);
    setDuplicatePrompt(null);
    setUploadState({ active: true, progress: 0, phase: "uploading", filename: file.name });

    try {
      const params = new URLSearchParams();
      if (ocrMode) params.set("ocr", "true");
      if (allowDuplicate) params.set("allowDuplicate", "true");
      const query = params.toString() ? `?${params.toString()}` : "";

      const r = await apiClient.post(`/documents/upload${query}`, form, {
        headers: { "Content-Type": "multipart/form-data" },
        signal: controller.signal,
        onUploadProgress: (evt) => {
          const total = evt.total || file.size || 1;
          const pct = Math.min(100, Math.round((evt.loaded / total) * 100));
          setUploadState((prev) => ({
            ...prev,
            progress: pct,
            phase: pct >= 100 ? "processing" : "uploading"
          }));
        }
      });

      const created = r.data.document;
      setUploadState((prev) => ({ ...prev, phase: "processing", progress: 100 }));
      const createdId = getDocId(created);
      const list = await loadDocs(createdId);
      setSelected(list.find((d) => getDocId(d) === createdId) || created);
      navigateToView("chat");
      loadDashboardSummary();
      if (r.data?.quota) {
        setUser((u) => (u ? { ...u, quota: r.data.quota } : u));
      }
      showNotice(
        created.extractionMethod === "gemini-ocr" || created.extractionMethod === "image-ocr"
          ? lang === "en"
            ? "Uploaded and read with high-accuracy AI OCR."
            : "تم رفع الملف وقراءته بدقة عبر الذكاء الاصطناعي (OCR)."
          : lang === "en"
            ? "Document uploaded and indexed successfully."
            : "تم رفع الملف واستخراج النص بنجاح.",
        "success"
      );
    } catch (e) {
      if (e?.name === "CanceledError" || e?.name === "AbortError" || e?.code === "ERR_CANCELED") {
        showNotice(lang === "en" ? "Upload cancelled." : "تم إلغاء رفع الملف.", "error");
        return;
      }
      if (e?.response?.status === 409 && e?.response?.data?.duplicateOf) {
        setDuplicatePrompt({
          file,
          existing: e.response.data.duplicateOf,
          message: e.response.data.message
        });
        return;
      }
      showNotice(extractErrorMessage(e), "error");
    } finally {
      if (uploadAbortRef.current === controller) uploadAbortRef.current = null;
      setBusy(false);
      setUploadState({ active: false, progress: 0, phase: "uploading", filename: "" });
    }
  }

  async function runReExtract(targetDoc, file = null) {
    const targetId = getDocId(targetDoc);
    if (!targetId) return;

    const form = new FormData();
    if (file) form.append("file", file);

    setReExtracting(true);
    setNotice(null);

    try {
      const r = await apiClient.post(
        `/documents/${targetId}/re-extract`,
        file ? form : undefined,
        file ? { headers: { "Content-Type": "multipart/form-data" } } : undefined
      );
      const updated = r.data.document;
      setDocs((prev) => prev.map((d) => (getDocId(d) === targetId ? updated : d)));
      if (selectedId === targetId) setSelected(updated);
      setPreviewState({ doc: updated, text: updated.text || "", loading: false, error: "" });
      showNotice("تمت إعادة قراءة المستند بدقة عالية وتحديث النص.", "success");
    } catch (err) {
      setPreviewState((prev) => ({ ...prev, error: extractErrorMessage(err) }));
    } finally {
      setReExtracting(false);
    }
  }

  async function handleReExtractFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    const targetDoc = previewState.doc || selected;
    if (!file || !targetDoc) return;

    if (!isSupportedFile(file)) {
      showNotice(lang === "en" ? "Please choose a supported file." : "يرجى اختيار ملف مدعوم.", "error");
      return;
    }
    if (file.size > MAX_UPLOAD_MB_CEILING * 1024 * 1024) {
      showNotice(
        lang === "en"
          ? `File exceeds ${MAX_UPLOAD_MB_CEILING} MB.`
          : `حجم الملف أكبر من ${MAX_UPLOAD_MB_CEILING} ميغابايت.`,
        "error"
      );
      return;
    }

    await runReExtract(targetDoc, file);
  }

  async function copyText(id, text) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1500);
    } catch {
      showNotice("تعذّر النسخ.", "error");
    }
  }

  function stopStreaming() {
    abortRef.current?.abort();
  }

  /**
   * Shared SSE runner for both /ask and /regenerate.
   */
  async function streamAnswer({ endpoint, body, docId, tempIds, expectedUserText, restoreQuestionOnFail }) {
    const controller = new AbortController();
    abortRef.current = controller;
    let receivedDone = false;

    try {
      const response = await fetch(`${API_BASE}${endpoint}`, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "Accept-Language": lang === "en" ? "en" : "ar"
        },
        body: JSON.stringify(body || {})
      });

      if (response.status === 401) {
        logout(lang === "en" ? "Your session expired. Please sign in again." : "انتهت جلستك. يرجى تسجيل الدخول مجدداً.");
        return;
      }

      if (!response.ok) {
        let errorData = {};
        try {
          errorData = await response.json();
        } catch {
          // Ignore non-JSON error body.
        }
        throw new Error(errorData.message || "حدث خطأ أثناء إرسال الطلب.");
      }

      await readSSEStream(response, (event, data) => {
        if (event === "token") {
          if (typeof data.content !== "string") return;
          if (selectedIdRef.current === docId) {
            setMessages((prev) =>
              prev.map((m) =>
                m._id === tempIds.assistant ? { ...m, content: m.content + data.content } : m
              )
            );
          }
        } else if (event === "done") {
          receivedDone = true;
          if (data.quota) {
            setUser((u) =>
              u
                ? {
                    ...u,
                    quota: {
                      ...(u.quota || {}),
                      dailyAiUsed: data.quota.used,
                      dailyAiLimit: data.quota.limit
                    }
                  }
                : u
            );
          }
          if (selectedIdRef.current === docId) {
            setMessages((prev) =>
              mergeMessages(
                prev.filter((m) => m._id !== tempIds.user && m._id !== tempIds.assistant),
                data.messages || []
              )
            );
          }
        } else if (event === "error") {
          throw new Error(data.message || "حدث خطأ أثناء توليد الإجابة.");
        }
      });

      if (!receivedDone) {
        const r = await apiClient.get(`/documents/${docId}/messages`);
        const saved = r.data.messages || [];
        const last = saved[saved.length - 1];
        const beforeLast = saved[saved.length - 2];

        if (
          last?.role === "assistant" &&
          beforeLast?.role === "user" &&
          (!expectedUserText || beforeLast.content === expectedUserText)
        ) {
          if (selectedIdRef.current === docId) setMessages(saved);
        } else {
          throw new Error("انقطع الاتصال قبل اكتمال الإجابة. حاول مرة أخرى.");
        }
      }
    } catch (e) {
      if (e?.name === "AbortError") {
        if (selectedIdRef.current === docId) {
          setMessages((prev) =>
            prev
              .map((m) => (m._id === tempIds.assistant ? { ...m, streaming: false } : m))
              .filter((m) => !(m._id === tempIds.assistant && !m.content.trim()))
          );
          showNotice("تم إيقاف التوليد.", "success");
        }
        return;
      }

      if (selectedIdRef.current === docId) {
        setMessages((prev) =>
          prev.filter((m) => m._id !== tempIds.user && m._id !== tempIds.assistant)
        );
        showNotice(extractErrorMessage(e), "error");
        if (restoreQuestionOnFail) setQuestion(restoreQuestionOnFail);
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setAsking((current) => (current === docId ? null : current));
    }
  }

  async function ask(mode = "ask", overrideQuestion = null) {
    if (!selected) {
      showNotice("ارفع مستنداً أولاً.", "error");
      return;
    }
    if (asking !== null) return;

    const rawQ =
      mode === "summarize"
        ? lang === "en"
          ? "Summarize this document with its main ideas and key takeaways."
          : "لخّص هذا المستند باللغة العربية مع أهم الأفكار والنقاط الرئيسية."
        : overrideQuestion ?? question;

    const cleanQ = rawQ.trim();
    if (!cleanQ) return;

    const docId = selectedId;
    const tempUserId = `tmp-user-${Date.now()}`;
    const tempAssistantId = `tmp-assistant-${Date.now()}`;

    setNotice(null);
    setAsking(docId);
    setMessages((prev) => [
      ...prev,
      { _id: tempUserId, role: "user", content: cleanQ },
      { _id: tempAssistantId, role: "assistant", content: "", streaming: true }
    ]);

    if (mode === "ask" && overrideQuestion === null) setQuestion("");

    await streamAnswer({
      endpoint: `/documents/${docId}/ask`,
      body: { question: cleanQ, mode },
      docId,
      tempIds: { user: tempUserId, assistant: tempAssistantId },
      expectedUserText: cleanQ,
      restoreQuestionOnFail: mode === "ask" && overrideQuestion === null ? cleanQ : null
    });
  }

  async function regenerateLast() {
    if (!selected || asking !== null || !lastAssistantId) return;

    const docId = selectedId;
    const tempAssistantId = `tmp-assistant-${Date.now()}`;
    setNotice(null);
    setAsking(docId);

    setMessages((prev) => [
      ...prev.filter((m) => String(m._id) !== lastAssistantId),
      { _id: tempAssistantId, role: "assistant", content: "", streaming: true }
    ]);

    await streamAnswer({
      endpoint: `/documents/${docId}/regenerate`,
      body: {},
      docId,
      tempIds: { user: null, assistant: tempAssistantId }
    });
  }

  async function confirmDelete() {
    if (!docToDelete || deleting) return;
    const targetId = getDocId(docToDelete);

    setDeleting(true);
    setNotice(null);

    try {
      await apiClient.delete(`/documents/${targetId}`);
      const remaining = docs.filter((d) => getDocId(d) !== targetId);
      setDocs(remaining);
      if (selectedId === targetId) setSelected(remaining[0] || null);
      setDocToDelete(null);
      showNotice("تم حذف المستند.", "success");
    } catch (e) {
      showNotice(extractErrorMessage(e), "error");
      setDocToDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  async function saveRename(newName) {
    if (!docToRename || renaming) return;
    const targetId = getDocId(docToRename);
    setRenaming(true);
    setNotice(null);

    try {
      const r = await apiClient.patch(`/documents/${targetId}`, { originalName: newName });
      const updated = r.data.document;
      setDocs((prev) => prev.map((d) => (getDocId(d) === targetId ? updated : d)));
      if (selectedId === targetId) setSelected(updated);
      setDocToRename(null);
      showNotice("تم تحديث اسم المستند.", "success");
    } catch (e) {
      showNotice(extractErrorMessage(e), "error");
    } finally {
      setRenaming(false);
    }
  }

  async function openPreview(doc) {
    const id = getDocId(doc);
    if (!id) return;
    setPreviewState({ doc, text: "", loading: true, error: "" });
    try {
      const r = await apiClient.get(`/documents/${id}`);
      setPreviewState({ doc: r.data.document || doc, text: r.data.document?.text || "", loading: false, error: "" });
    } catch (e) {
      setPreviewState({ doc, text: "", loading: false, error: extractErrorMessage(e) });
    }
  }

  async function clearHistory() {
    if (!selectedId || isAskingThisDoc || !messages.length) return;
    setNotice(null);
    try {
      await apiClient.delete(`/documents/${selectedId}/messages`);
      setMessages([]);
      showNotice("تم مسح سجل المحادثة.", "success");
    } catch (e) {
      showNotice(extractErrorMessage(e), "error");
    }
  }

  function exportChat() {
    if (!selected || !messages.length) return;
    const lines = [`# ${selected.originalName}\n`];
    for (const m of messages) {
      if (!m.content?.trim()) continue;
      lines.push(
        m.role === "user"
          ? `## ${lang === "en" ? "Question" : "السؤال"}\n${m.content}\n`
          : `## ${lang === "en" ? "Answer" : "الإجابة"}\n${m.content}\n`
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${selected.originalName.replace(/\.[^.]+$/, "")}-chat.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportSingleAnswer(m) {
    if (!m?.content) return;
    const title = selected?.originalName || "SmartDocs";
    const lines = [`# ${title}\n`, m.content];
    if (Array.isArray(m.citations) && m.citations.length > 0) {
      lines.push(`\n## ${t.verifiedSources}\n`);
      for (const c of m.citations) {
        lines.push(`- **${t.pageWord} ${c.pageStart}**: ${c.excerpt}`);
      }
    }
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.replace(/\.[^.]+$/, "")}-answer.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCancelSubscription() {
    try {
      const r = await apiClient.post("/billing/cancel");
      if (r.data?.user) setUser(r.data.user);
      showNotice(r.data?.message || (lang === "en" ? "Auto-renewal cancelled." : "تم إلغاء التجديد التلقائي."), "success");
      return r.data?.message;
    } catch (err) {
      throw new Error(extractErrorMessage(err));
    }
  }

  async function handleDowngradeFree() {
    try {
      const r = await apiClient.post("/billing/downgrade");
      if (r.data?.user) setUser(r.data.user);
      showNotice(r.data?.message || (lang === "en" ? "Switched to Free plan." : "تم التبديل للباقة المجانية."), "success");
      return r.data?.message;
    } catch (err) {
      throw new Error(extractErrorMessage(err));
    }
  }

  if (authChecking) {
    return (
      <main className="auth-page">
        <div className="loading">
          <span className="spinner" />
          {t.checkingSession}
        </div>
      </main>
    );
  }

  if (!token || !user) {
    const authTitles = {
      login: [t.loginTitle, t.loginSub],
      register: [t.registerTitle, t.registerSub],
      forgot: [t.forgotTitle, t.forgotSub],
      reset: [t.resetTitle, t.resetSub]
    };
    const [heading, subtitle] = authTitles[authMode];

    return (
      <main className="auth-page">
        <div className="auth-card">
          <div className="auth-card-top">
            <div className="wordmark">
              <i className="dot" aria-hidden="true" />
              SmartDocs
            </div>
            <button type="button" className="lang-pill" onClick={toggleLang}>
              <Languages size={14} />
              {t.langName}
            </button>
          </div>

          <h1>{heading}</h1>
          <p className="muted">{subtitle}</p>

          <form onSubmit={submitAuth} className="auth-form">
            {authMode === "register" && (
              <label>
                {t.name}
                <input
                  required
                  value={auth.name}
                  onChange={(e) => setAuth({ ...auth, name: e.target.value })}
                  placeholder={t.namePlaceholder}
                />
              </label>
            )}

            {authMode !== "reset" && (
              <label>
                {t.email}
                <input
                  type="email"
                  required
                  value={auth.email}
                  onChange={(e) => setAuth({ ...auth, email: e.target.value })}
                  placeholder="name@example.com"
                  dir="ltr"
                />
              </label>
            )}

            {authMode !== "forgot" && (
              <label>
                {authMode === "reset" ? t.newPassword : t.password}
                <input
                  type="password"
                  required
                  minLength="8"
                  value={auth.password}
                  onChange={(e) => setAuth({ ...auth, password: e.target.value })}
                  placeholder={t.passwordPlaceholder}
                  dir="ltr"
                />
              </label>
            )}

            {authMode === "login" && (
              <div className="forgot-row">
                <button
                  type="button"
                  className="foot-link"
                  onClick={() => {
                    setAuthMode("forgot");
                    setNotice(null);
                  }}
                >
                  {t.forgotLink}
                </button>
              </div>
            )}

            {notice && <div className={`notice ${notice.type === "error" ? "error" : ""}`}>{notice.text}</div>}

            <button className="primary full" disabled={busy}>
              {busy
                ? t.pleaseWait
                : authMode === "login"
                  ? t.loginBtn
                  : authMode === "register"
                    ? t.registerBtn
                    : authMode === "forgot"
                      ? t.forgotBtn
                      : t.resetBtn}
            </button>
          </form>

          <p className="switch-auth">
            {authMode === "login"
              ? t.noAccount
              : authMode === "forgot" || authMode === "reset"
                ? t.remembered
                : t.haveAccount}{" "}
            <button
              type="button"
              onClick={() => {
                setAuthMode(authMode === "login" ? "register" : "login");
                setResetToken("");
                setNotice(null);
              }}
            >
              {authMode === "login" ? t.createAccountLink : t.loginLink}
            </button>
          </p>
        </div>

        <div className="auth-foot">
          <ShieldCheck size={14} aria-hidden="true" />
          <span>{t.privateFilesNote}</span>
          <span>•</span>
          <button type="button" className="foot-link" onClick={() => setPrivacyOpen(true)}>
            {t.privacyTerms}
          </button>
        </div>

        <PrivacyModal open={privacyOpen} lang={lang} onClose={() => setPrivacyOpen(false)} />
      </main>
    );
  }

  return (
    <div className="app-shell">



      <main className="main-area">
        <header className="topbar">
          <div className="topbar-brand">
            <div className="wordmark"><i className="dot" aria-hidden="true" />SmartDocs</div>
          </div>

          <nav className="topbar-nav" aria-label={lang === "en" ? "Main navigation" : "التنقل الرئيسي"}>
            <button type="button" className={viewMode === "dashboard" ? "active" : ""} aria-current={viewMode === "dashboard" ? "page" : undefined} onClick={() => navigateToView("dashboard")}>
              <House size={17} />{lang === "en" ? "Home" : "الرئيسية"}
            </button>
            <button type="button" className={viewMode === "library" ? "active" : ""} aria-current={viewMode === "library" ? "page" : undefined} onClick={() => navigateToView("library")}>
              <FolderOpen size={17} />{lang === "en" ? "Library" : "مكتبتي"}
            </button>
            <button type="button" className={viewMode === "chat" ? "active" : ""} aria-current={viewMode === "chat" ? "page" : undefined} onClick={() => navigateToView("chat")}>
              <MessageCircle size={17} />{lang === "en" ? "AI Assistant" : "المساعد الذكي"}
            </button>
          </nav>

          <div className="topbar-actions">
            <button type="button" className="topbar-icon lang-action" onClick={toggleLang} title="AR / EN">
              <Languages size={17} /><span>{lang === "en" ? "EN" : "AR"}</span>
            </button>
            <button type="button" className="topbar-icon support-action" onClick={() => setSupportOpen(true)} title={t.supportBtn}>
              <LifeBuoy size={17} />
            </button>
            {["admin", "owner"].includes(user.role) && (
              <button type="button" className={`topbar-icon admin-action ${adminOpen ? "active" : ""}`} aria-pressed={adminOpen} onClick={() => setAdminOpen(true)} title={t.adminBtn}>
                <ShieldAlert size={17} />
              </button>
            )}
            <button type="button" className={`topbar-icon account-action ${accountOpen ? "active" : ""}`} aria-pressed={accountOpen} onClick={() => setAccountOpen(true)} title={lang === "en" ? "Account" : "الحساب"}>
              <UserRound size={17} /><span>{user.name?.split(" ")[0] || (lang === "en" ? "Account" : "حسابي")}</span>
            </button>
            <button type="button" className="upload-top" disabled={busy} onClick={() => fileRef.current?.click()}>
              <Plus size={17} /><span>{lang === "en" ? "New document" : "مستند جديد"}</span>
            </button>
            <button type="button" className="topbar-icon logout-action" onClick={() => logout("", "success")} title={t.logout}>
              <LogOut size={17} />
            </button>
          </div>
        </header>

        <input
          ref={fileRef}
          type="file"
          accept={ACCEPTED_FILES}
          hidden
          onChange={uploadFile}
        />

        <input
          ref={reExtractRef}
          type="file"
          accept={ACCEPTED_FILES}
          hidden
          onChange={handleReExtractFile}
        />

        <section className={`workspace ${viewMode === "chat" && selected && viewerOpen ? "split-active" : ""}`}>
          {uploadState.active && (
            <div className={`upload-progress-card ${uploadState.phase === "processing" ? "is-processing" : ""}`} role="status" aria-live="polite">
              <div className="upload-progress-top">
                <div className="upload-progress-copy">
                  <span className="upload-progress-icon"><UploadCloud size={17} /></span>
                  <div className="upload-progress-labels">
                    <b>
                      {uploadState.phase === "processing"
                        ? (lang === "en" ? "Processing document" : "جارٍ معالجة المستند")
                        : (lang === "en" ? "Uploading document" : "جارٍ رفع المستند")}
                    </b>
                    <small className="upload-progress-filename" title={uploadState.filename}>{uploadState.filename}</small>
                  </div>
                </div>
                <div className="upload-progress-actions">
                  {uploadState.phase === "processing" ? (
                    <small className="upload-processing-note">{lang === "en" ? "Extracting text and indexing…" : "استخراج النص وفهرسة الصفحات…"}</small>
                  ) : (
                    <bdi className="upload-progress-percent" dir="ltr">{uploadState.progress}%</bdi>
                  )}
                  <button type="button" className="toolbar-btn" onClick={cancelActiveUpload} aria-label={lang === "en" ? "Cancel upload" : "إلغاء الرفع"}>
                    <X size={13} /> {t.cancelUpload}
                  </button>
                </div>
              </div>
              <div
                className={`progress-track upload-progress-track ${uploadState.phase === "processing" ? "is-indeterminate" : ""}`}
                role="progressbar"
                aria-label={lang === "en" ? "File upload progress" : "تقدم رفع الملف"}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={uploadState.phase === "processing" ? undefined : uploadState.progress}
                aria-valuetext={uploadState.phase === "processing"
                  ? (lang === "en" ? "Processing document" : "جارٍ معالجة المستند")
                  : `${uploadState.progress}%`}
              >
                <div
                  className="progress-fill"
                  style={{ width: uploadState.phase === "processing" ? "38%" : `${uploadState.progress}%` }}
                />
              </div>
              <div className="upload-progress-foot">
                <span className={uploadState.phase === "uploading" ? "current" : "complete"}>{lang === "en" ? "1. Upload" : "1. الرفع"}</span>
                <span className={uploadState.phase === "processing" ? "current" : ""}>{lang === "en" ? "2. Extract & index" : "2. استخراج وفهرسة"}</span>
              </div>
            </div>
          )}

          {duplicatePrompt && (
            <div className="upload-duplicate-card" role="alert">
              <div className="upload-duplicate-copy">
                <b>{lang === "en" ? "This document may already exist" : "هذا المستند موجود بالفعل على الأرجح"}</b>
                <span>{duplicatePrompt.message}</span>
                {duplicatePrompt.existing?.originalName && (
                  <small>{lang === "en" ? "Existing file: " : "الملف الموجود: "}{duplicatePrompt.existing.originalName}</small>
                )}
              </div>
              <div className="upload-duplicate-actions">
                <button
                  type="button"
                  className="toolbar-btn accent"
                  disabled={busy}
                  onClick={() => handleFile(duplicatePrompt.file, true)}
                >
                  {lang === "en" ? "Upload another copy" : "رفع نسخة أخرى"}
                </button>
                <button
                  type="button"
                  className="toolbar-btn"
                  onClick={() => setDuplicatePrompt(null)}
                >
                  {lang === "en" ? "Keep existing" : "الاحتفاظ بالموجود"}
                </button>
              </div>
            </div>
          )}

          {viewMode === "library" ? (
            <div className="library-page">
              <div className="library-heading">
                <div>
                  <h1>{lang === "en" ? "Your documents" : "مستنداتك"}</h1>
                </div>
                <button className="library-add" disabled={busy} onClick={() => fileRef.current?.click()}>
                  <Plus size={17} /> {lang === "en" ? "Add document" : "إضافة مستند"}
                </button>
              </div>
              <div className="library-tools">
                <label className="library-search">
                  <Search size={17} aria-hidden="true" />
                  <input
                    type="search"
                    value={docQuery}
                    onChange={(e) => setDocQuery(e.target.value)}
                    placeholder={lang === "en" ? "Search by document name…" : "ابحث باسم المستند…"}
                    aria-label={lang === "en" ? "Search documents" : "البحث في المستندات"}
                  />
                  {docQuery && (
                    <button type="button" className="library-clear-search" onClick={() => setDocQuery("")} aria-label={lang === "en" ? "Clear search" : "مسح البحث"}>
                      <X size={15} />
                    </button>
                  )}
                </label>
                <div className="library-tool-meta">
                  <label className="library-sort">
                    <span>{lang === "en" ? "Sort" : "ترتيب"}</span>
                    <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label={lang === "en" ? "Sort documents" : "ترتيب المستندات"}>
                      <option value="newest">{lang === "en" ? "Newest first" : "الأحدث أولاً"}</option>
                      <option value="name">{lang === "en" ? "Name" : "الاسم"}</option>
                      <option value="size">{lang === "en" ? "Largest first" : "الأكبر حجماً"}</option>
                      <option value="pages">{lang === "en" ? "Most pages" : "الأكثر صفحات"}</option>
                    </select>
                  </label>
                  <span className="library-count" aria-live="polite">
                    {formatNumber(filteredDocs.length, lang)} / {formatNumber(docs.length, lang)} {lang === "en" ? "files" : "ملفات"}
                  </span>
                </div>
              </div>
              {filteredDocs.length ? (
                <div className="library-grid">
                  {filteredDocs.map((doc) => {
                    const id = getDocId(doc);
                    const ext = (doc.originalName || "FILE").split(".").pop().toUpperCase();
                    const meta = [
                      ext,
                      doc.pageCount ? formatNumber(doc.pageCount, lang) + " " + t.pageWord : null,
                      doc.fileSize ? formatNumber(Math.max(1, Math.round(Number(doc.fileSize) / 1024)), lang) + " KB" : null
                    ].filter(Boolean).join(" · ");
                    return (
                      <button key={id} type="button" className="library-card" onClick={() => { setSelected(doc); navigateToView("chat"); setNotice(null); }} aria-label={lang === "en" ? "Open " + doc.originalName : "فتح " + doc.originalName}>
                        <span className="library-file-icon"><FileText size={22} /></span>
                        <span className="library-card-copy">
                          <b title={doc.originalName}>{doc.originalName}</b>
                          <small>{meta}</small>
                        </span>
                        <span className="library-open" aria-hidden="true"><ArrowUpRight size={17} /></span>
                      </button>
                    );
                  })}
                </div>
              ) : docs.length ? (
                <div className="library-empty library-no-results">
                  <span className="library-empty-icon"><Search size={26} /></span>
                  <h3>{lang === "en" ? "No matching documents" : "لم نعثر على مستندات مطابقة"}</h3>
                  <p>{lang === "en" ? "Try another name or clear your search." : "جرّب اسماً آخر أو امسح عبارة البحث."}</p>
                  <button type="button" className="library-add library-reset-search" onClick={() => setDocQuery("")}>
                    <X size={16} /> {lang === "en" ? "Clear search" : "مسح البحث"}
                  </button>
                </div>
              ) : (
                <div className="library-empty">
                  <span className="library-empty-icon"><FolderOpen size={28} /></span>
                  <h3>{lang === "en" ? "Your library is empty" : "مكتبتك فارغة حالياً"}</h3>
                  <p>{lang === "en" ? "Upload a PDF, Word file, or image to get started." : "ارفع ملف PDF أو Word أو صورة لتبدأ."}</p>
                  <button type="button" className="library-add" disabled={busy} onClick={() => fileRef.current?.click()}>
                    <Plus size={17} /> {lang === "en" ? "Upload your first file" : "ارفع أول ملف"}
                  </button>
                </div>
              )}
            </div>
          ) : viewMode === "dashboard" ? (
            <Dashboard
              lang={lang}
              user={user}
              docs={docs}
              activity={dashActivity}
              onUploadClick={() => fileRef.current?.click()}
              onOpenLibrary={() => navigateToView("library")}
              onOpenPricing={() => setPricingOpen(true)}
              onSelectDoc={(doc) => {
                const match = docs.find((d) => getDocId(d) === getDocId(doc)) || doc;
                setSelected(match);
                navigateToView("chat");
              }}
            />
          ) : !selected ? (
            <div className="welcome">
              <h1>{t.startWithDoc}</h1>
              <p>{t.startSub}</p>

              <button
                type="button"
                className={`dropzone ${dragging ? "over" : ""}`}
                disabled={busy}
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  handleFile(e.dataTransfer.files?.[0]);
                }}
              >
                <UploadCloud size={28} aria-hidden="true" />
                <b>{busy ? t.dropzoneBusy : t.dropzoneText}</b>
                <small>
                  PDF, DOCX, TXT, MD, CSV, PNG, JPG —{" "}
                  {Math.min(MAX_UPLOAD_MB_CEILING, Number(user?.quota?.maxFileSizeMb) || 10)} MB
                </small>
              </button>

              {notice && (
                <div className={`notice ${notice.type === "error" ? "error" : ""}`}>
                  <span>{notice.text}</span>
                  <button
                    type="button"
                    className="notice-close"
                    aria-label="Close alert"
                    onClick={() => setNotice(null)}
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              <p className="fine">
                <ShieldCheck size={14} aria-hidden="true" />
                {t.privateFilesNote}
              </p>
            </div>
          ) : (
            <div className="workspace-split">
              <div className="chat-panel">
                <div className="document-heading">
                  <div className="doc-title-block">
                    <h3>{selected.originalName}</h3>
                    <div className="doc-meta">
                      {selected.pageCount > 0 && (
                        <span>
                          {formatNumber(selected.pageCount, lang)} {t.pageWord}
                        </span>
                      )}
                      {selected.wordCount > 0 && (
                        <span>
                          {formatNumber(selected.wordCount, lang)} {t.wordUnit}
                        </span>
                      )}
                      {selected.createdAt && (
                        <span>
                          {new Date(selected.createdAt).toLocaleDateString(
                            lang === "en" ? "en-US" : "ar-EG",
                            {
                              year: "numeric",
                              month: "short",
                              day: "numeric"
                            }
                          )}
                        </span>
                      )}
                      {(selected.extractionMethod === "gemini-ocr" ||
                        selected.extractionMethod === "image-ocr") && (
                        <span className="ocr-badge">OCR</span>
                      )}
                    </div>
                  </div>

                  <div className="doc-actions">
                    <button
                      type="button"
                      className={`toolbar-btn ${viewerOpen ? "accent" : ""}`}
                      title={t.viewFile}
                      onClick={() => setViewerOpen((v) => !v)}
                    >
                      {viewerOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
                      <span>{t.viewFile}</span>
                    </button>

                    <button
                      type="button"
                      className="toolbar-btn"
                      title={t.textBtn}
                      onClick={() => openPreview(selected)}
                    >
                      <Eye size={15} />
                      <span>{t.textBtn}</span>
                    </button>

                    <button
                      type="button"
                      className="toolbar-btn"
                      title={lang === "en" ? "Rename" : "إعادة تسمية المستند"}
                      onClick={() => setDocToRename(selected)}
                    >
                      <Pencil size={15} />
                    </button>

                    {messages.length > 0 && (
                      <>
                        <button
                          type="button"
                          className="toolbar-btn"
                          title={lang === "en" ? "Export chat" : "تصدير المحادثة"}
                          onClick={exportChat}
                        >
                          <Download size={15} />
                        </button>

                        <button
                          type="button"
                          className="toolbar-btn"
                          title={lang === "en" ? "Clear chat" : "مسح المحادثة"}
                          disabled={isAskingThisDoc}
                          onClick={clearHistory}
                        >
                          <Eraser size={15} />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      className="summarize-btn"
                      onClick={() => ask("summarize")}
                      disabled={isAskingAny}
                    >
                      <ScrollText size={16} />
                      {t.summarize}
                    </button>
                  </div>
                </div>

                <div className="chat-content">
                  {!messages.length && !isAskingThisDoc && (
                    <div className="empty-chat">
                      <h3>{t.whatToKnow}</h3>
                      <p>{t.askPromptSub}</p>

                      <div className="suggestions">
                        <button
                          type="button"
                          disabled={isAskingAny}
                          onClick={() => ask("ask", t.suggest1)}
                        >
                          {t.suggest1Label}
                        </button>

                        <button
                          type="button"
                          disabled={isAskingAny}
                          onClick={() => ask("ask", t.suggest2)}
                        >
                          {t.suggest2Label}
                        </button>

                        <button
                          type="button"
                          disabled={isAskingAny}
                          onClick={() => ask("ask", t.suggest3)}
                        >
                          {t.suggest3Label}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="msg-list" role="log" aria-live="polite" aria-relevant="additions text">
                    {messages.map((m) =>
                      m.role === "user" ? (
                        <div key={m._id} className="user-msg" dir="auto">
                          {m.content}
                        </div>
                      ) : m.content || m.streaming ? (
                        <article key={m._id} className={m.streaming ? "answer answer-streaming" : "answer"} aria-label={lang === "en" ? "Assistant response" : "إجابة المساعد"}>
                          {m.content ? (
                            <Markdown text={m.content} lang={lang} />
                          ) : (
                            <div className="answer-thinking" role="status">
                              <span className="thinking-dots" aria-hidden="true"><i /><i /><i /></span>
                              <span>{lang === "en" ? "Preparing an answer…" : "جارٍ إعداد الإجابة…"}</span>
                            </div>
                          )}

                          {Array.isArray(m.citations) && m.citations.length > 0 && (
                            <details className="citations-box">
                              <summary>
                                {t.verifiedSources} ({formatNumber(m.citations.length, lang)})
                              </summary>
                              <div className="citations-list">
                                {m.citations.map((c, idx) => (
                                  <div key={`${m._id}-cite-${idx}`} className="citation-item">
                                    <span className="citation-page">
                                      {c.pageEnd && c.pageEnd !== c.pageStart
                                        ? `${t.pagesWord} ${c.pageStart}-${c.pageEnd}`
                                        : `${t.pageWord} ${c.pageStart}`}
                                    </span>
                                    <p className="citation-excerpt">{c.excerpt}</p>
                                  </div>
                                ))}
                              </div>
                            </details>
                          )}

                          {typeof m.coverage === "number" && m.coverage < 100 && (
                            <small className="coverage-note">
                              {lang === "en"
                                ? `Based on the most relevant ${m.coverage}% of this document.`
                                : `اعتمد هذا الجواب على ${m.coverage}% من محتوى المستند (الأجزاء الأكثر صلة).`}
                            </small>
                          )}

                          {!m.streaming && (
                            <div className="answer-actions">
                              <button
                                type="button"
                                className="copy-btn"
                                onClick={() => copyText(m._id, m.content)}
                              >
                                {copiedId === m._id ? (
                                  <>
                                    <Check size={14} />
                                    {t.copied}
                                  </>
                                ) : (
                                  <>
                                    <Copy size={14} />
                                    {t.copy}
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                className="copy-btn"
                                onClick={() => exportSingleAnswer(m)}
                              >
                                <FileDown size={13} />
                                {t.exportAnswer}
                              </button>

                              {String(m._id) === lastAssistantId && (
                                <button
                                  type="button"
                                  className="copy-btn"
                                  disabled={isAskingAny}
                                  onClick={regenerateLast}
                                >
                                  <RefreshCw size={13} />
                                  {t.regenerate}
                                </button>
                              )}
                            </div>
                          )}
                        </article>
                      ) : null
                    )}
                  </div>

                  {notice && (
                    <div className={`notice ${notice.type === "error" ? "error" : ""}`}>
                      <span>{notice.text}</span>
                      <button
                        type="button"
                        className="notice-close"
                        aria-label="Close alert"
                        onClick={() => setNotice(null)}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}

                  <div ref={endRef} className="end-anchor" />
                </div>

                <form
                  className="composer"
                  onSubmit={(e) => {
                    e.preventDefault();
                    ask("ask");
                  }}
                >
                  <div className="composer-box">
                    <textarea
                      ref={textareaRef}
                      rows={1}
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          if (!isAskingAny && question.trim()) ask("ask");
                        }
                      }}
                      placeholder={
                        isAskingAny && !isAskingThisDoc ? t.askBusyOther : t.askPlaceholder
                      }
                      disabled={isAskingAny}
                    />

                    {isAskingThisDoc ? (
                      <button
                        type="button"
                        className="stop-btn"
                        onClick={stopStreaming}
                        aria-label="Stop"
                        title="Stop"
                      >
                        <Square size={16} />
                      </button>
                    ) : (
                      <button
                        type="submit"
                        className="send-btn"
                        disabled={isAskingAny || !question.trim()}
                        aria-label="Send"
                      >
                        <Send size={18} />
                      </button>
                    )}
                  </div>

                  <p className="disclaimer">{t.disclaimer}</p>
                </form>
              </div>

              {viewerOpen && (
                <DocumentViewer doc={selected} onClose={() => setViewerOpen(false)} />
              )}
            </div>
          )}
        </section>

        {(busy || asking) && <div className="busy-bar" />}
      </main>

      <nav className="mobile-dock" aria-label={lang === "en" ? "Main navigation" : "التنقل الرئيسي"}>
        <button type="button" className={viewMode === "dashboard" ? "active" : ""} aria-current={viewMode === "dashboard" ? "page" : undefined} onClick={() => navigateToView("dashboard")}><House size={20} /><span>{lang === "en" ? "Home" : "الرئيسية"}</span></button>
        <button type="button" className={viewMode === "library" ? "active" : ""} aria-current={viewMode === "library" ? "page" : undefined} onClick={() => navigateToView("library")}><FolderOpen size={20} /><span>{lang === "en" ? "Files" : "ملفاتي"}</span></button>
        <button type="button" className={viewMode === "chat" ? "active" : ""} aria-current={viewMode === "chat" ? "page" : undefined} onClick={() => navigateToView("chat")}><MessageCircle size={20} /><span>{lang === "en" ? "Assistant" : "المساعد"}</span></button>
        <button type="button" className={accountOpen ? "active" : ""} aria-current={accountOpen ? "page" : undefined} onClick={() => setAccountOpen(true)}><UserRound size={20} /><span>{lang === "en" ? "Account" : "حسابي"}</span></button>
      </nav>

      <DeleteDocumentModal
        doc={docToDelete}
        deleting={deleting}
        onCancel={() => setDocToDelete(null)}
        onConfirm={confirmDelete}
      />

      <RenameDocumentModal
        doc={docToRename}
        saving={renaming}
        onCancel={() => setDocToRename(null)}
        onSave={saveRename}
      />

      <PreviewDocumentModal
        doc={previewState.doc}
        text={previewState.text}
        loading={previewState.loading}
        error={previewState.error}
        reExtracting={reExtracting}
        onReExtract={() => {
          if (previewState.doc?.hasBinary) {
            runReExtract(previewState.doc);
          } else {
            reExtractRef.current?.click();
          }
        }}
        onClose={() => setPreviewState({ doc: null, text: "", loading: false, error: "" })}
      />

      <AccountModal
        open={accountOpen}
        lang={lang}
        user={user}
        docCount={docs.length}
        plans={plans}
        payments={payments}
        billingConfigured={billingConfigured}
        onClose={() => setAccountOpen(false)}
        onOpenPricing={() => {
          setAccountOpen(false);
          setPricingOpen(true);
        }}
        onCancelSubscription={handleCancelSubscription}
        onDowngradeFree={handleDowngradeFree}
        onInspectBlokbayPayment={(pay) => {
          setAccountOpen(false);
          setPaymentStatusModal({
            open: true,
            payment: pay,
            loading: false,
            error: "",
            cancelledRedirect: false
          });
          if (pay?.status === "pending" && pay?.reference) {
            refreshBlokbayPaymentStatus(pay.reference, false);
          }
        }}
        onUpdateProfile={async (name) => {
          try {
            const r = await apiClient.patch("/auth/profile", { name });
            setUser(r.data.user);
            return r.data.message;
          } catch (err) {
            throw new Error(extractErrorMessage(err));
          }
        }}
        onResendVerification={async () => {
          try {
            const r = await apiClient.post("/auth/resend-verification");
            return r.data.message;
          } catch (err) {
            throw new Error(extractErrorMessage(err));
          }
        }}
        onChangePassword={async (currentPassword, newPassword) => {
          try {
            const r = await apiClient.post("/auth/change-password", {
              currentPassword,
              newPassword
            });
            if (r.data?.token) {
              localStorage.setItem("sd_token", r.data.token);
              setAuthToken(r.data.token);
              setTokenState(r.data.token);
            }
            return r.data.message;
          } catch (err) {
            throw new Error(extractErrorMessage(err));
          }
        }}
        onDeleteAccount={async (password) => {
          try {
            await apiClient.delete("/auth/account", { data: { password } });
            setAccountOpen(false);
            logout(
              lang === "en"
                ? "Your account and all data have been permanently deleted."
                : "تم حذف حسابك وجميع بياناتك بنجاح.",
              "success"
            );
          } catch (err) {
            throw new Error(extractErrorMessage(err));
          }
        }}
      />

      <PricingModal
        open={pricingOpen}
        lang={lang}
        user={user}
        plans={plans}
        gateways={gateways}
        onClose={() => setPricingOpen(false)}
        onCancelSubscription={handleCancelSubscription}
        onDowngradeFree={handleDowngradeFree}
        onBlokbayCheckout={async (planId = "pro") => {
          try {
            const r = await apiClient.post("/billing/blokbay/create-payment", { planId });
            if (r.data?.paymentUrl) {
              window.location.href = r.data.paymentUrl;
            }
          } catch (err) {
            throw new Error(extractErrorMessage(err));
          }
        }}
        onPayPalCheckout={async (planId = "pro") => {
          try {
            const r = await apiClient.post("/billing/paypal/create-order", { planId });
            if (r.data?.approvalUrl) {
              window.location.href = r.data.approvalUrl;
            }
          } catch (err) {
            throw new Error(extractErrorMessage(err));
          }
        }}
        onStripeCheckout={async (planId = "pro") => {
          try {
            const r = await apiClient.post("/billing/checkout", { planId });
            if (r.data?.checkoutUrl) {
              window.location.href = r.data.checkoutUrl;
            }
          } catch (err) {
            throw new Error(extractErrorMessage(err));
          }
        }}
      />

      <PaymentStatusModal
        state={paymentStatusModal}
        lang={lang}
        onRefresh={(ref) => refreshBlokbayPaymentStatus(ref, false)}
        onRetry={() => {
          setPaymentStatusModal({
            open: false,
            payment: null,
            loading: false,
            error: "",
            cancelledRedirect: false
          });
          setPricingOpen(true);
        }}
        onClose={() =>
          setPaymentStatusModal({
            open: false,
            payment: null,
            loading: false,
            error: "",
            cancelledRedirect: false
          })
        }
      />

      <PrivacyModal open={privacyOpen} lang={lang} onClose={() => setPrivacyOpen(false)} />

      <SupportModal
        open={supportOpen}
        lang={lang}
        user={user}
        onClose={() => setSupportOpen(false)}
        onOpenPricing={() => {
          setSupportOpen(false);
          setPricingOpen(true);
        }}
      />

      <AdminPanel
        open={adminOpen}
        lang={lang}
        onClose={() => setAdminOpen(false)}
        onPlansUpdated={loadPlans}
      />
    </div>
  );
}
