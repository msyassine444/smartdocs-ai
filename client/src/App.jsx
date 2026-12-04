import { useEffect, useMemo, useRef, useState } from "react";
import {
  FileText,
  UploadCloud,
  Trash2,
  Send,
  Square,
  X,
  ShieldCheck,
  ScrollText,
  Copy,
  Check,
  Eye,
  Pencil,
  Download,
  Eraser,
  PanelLeftOpen,
  PanelLeftClose,
  RefreshCw,
  Languages,
  FileDown,
  Sun,
  Moon,
  ChevronDown,
  Star,
  Mic,
  MicOff,
  AudioLines,
  Sparkles,
  Clock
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
import Navbar from "./components/Navbar.jsx";
import DocumentsLibrary from "./components/DocumentsLibrary.jsx";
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

function estimateReadingMinutes(text = "") {
  const words = String(text).trim().split(/\s+/).filter(Boolean).length;
  if (words < 120) return 0;
  return Math.max(1, Math.round(words / 180));
}

export default function App() {
  const [lang, setLang] = useState(() => (localStorage.getItem("sd_lang") === "en" ? "en" : "ar"));
  const [theme, setTheme] = useState(() => (localStorage.getItem("sd_theme") === "light" ? "light" : "dark"));
  const t = TRANSLATIONS[lang] || TRANSLATIONS.ar;

  const [token, setTokenState] = useState(() => localStorage.getItem("sd_token"));
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(() => Boolean(localStorage.getItem("sd_token")));
  const [authMode, setAuthMode] = useState("login"); // login | register | forgot | reset
  const [resetToken, setResetToken] = useState("");
  const [auth, setAuth] = useState({ name: "", email: "", password: "" });

  const [viewMode, setViewMode] = useState("chat"); // chat | docs | dashboard
  const [dashActivity, setDashActivity] = useState(null);
  const [docs, setDocs] = useState([]);
  const [docQuery, setDocQuery] = useState("");
  const [sortBy, setSortBy] = useState("newest"); // newest | pinned | name | size | pages
  const [pinnedIds, setPinnedIds] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("sd_pinned_docs") || "[]");
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });
  const [selected, setSelected] = useState(null);
  const [docSwitchOpen, setDocSwitchOpen] = useState(false);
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
  const [globalDrag, setGlobalDrag] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [ocrMode, setOcrMode] = useState(false);
  const [reExtracting, setReExtracting] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceChatActive, setVoiceChatActive] = useState(false);
  const [voiceChatListening, setVoiceChatListening] = useState(false);
  const [voiceChatSpeaking, setVoiceChatSpeaking] = useState(false);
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
  const searchInputRef = useRef(null);
  const docSwitchRef = useRef(null);
  const recognitionRef = useRef(null);
  const voiceChatRecognitionRef = useRef(null);
  const voiceChatActiveRef = useRef(false);
  const voiceChatProcessingRef = useRef(false);
  const dragDepthRef = useRef(0);
  const abortRef = useRef(null);
  const uploadAbortRef = useRef(null);

  const selectedId = getDocId(selected);
  const selectedIdRef = useRef("");
  selectedIdRef.current = selectedId;

  const isAskingThisDoc = Boolean(asking && asking === selectedId);
  const isAskingAny = Boolean(asking);

  const orderedDocs = useMemo(() => {
    const list = [...docs];
    list.sort((a, b) => {
      const aPin = pinnedIds.includes(getDocId(a)) ? 1 : 0;
      const bPin = pinnedIds.includes(getDocId(b)) ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });
    return list;
  }, [docs, pinnedIds]);

  const speechSupported =
    typeof window !== "undefined" &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  function togglePin(id) {
    if (!id) return;
    setPinnedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev];
      localStorage.setItem("sd_pinned_docs", JSON.stringify(next));
      return next;
    });
  }

  function toggleTheme() {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  }

  function toggleVoiceInput() {
    if (!speechSupported) {
      showNotice(
        lang === "en"
          ? "Voice input is not supported in this browser. Try Chrome or Edge."
          : "الإملاء الصوتي غير مدعوم في هذا المتصفح. جرّب Chrome أو Edge.",
        "error"
      );
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SpeechRec();
    const baseText = question.trim();
    rec.lang = lang === "en" ? "en-US" : "ar-SA";
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onstart = () => setListening(true);
    rec.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };
    rec.onerror = (event) => {
      setListening(false);
      recognitionRef.current = null;
      const err = event?.error;
      if (err === "not-allowed" || err === "service-not-allowed") {
        showNotice(
          lang === "en"
            ? "Microphone permission denied. Please allow mic access."
            : "تم رفض صلاحية الميكروفون. يرجى السماح بالوصول للميكروفون.",
          "error"
        );
      } else if (err === "no-speech") {
        showNotice(
          lang === "en" ? "No speech detected. Try again." : "لم يتم التقاط صوت. حاول مرة أخرى.",
          "error"
        );
      } else if (err !== "aborted") {
        showNotice(
          lang === "en" ? "Voice input failed. Try again." : "تعذّر الإملاء الصوتي. حاول مرة أخرى.",
          "error"
        );
      }
    };
    rec.onresult = (event) => {
      let transcript = "";
      for (let i = 0; i < event.results.length; i += 1) {
        transcript += event.results[i][0]?.transcript || "";
      }
      const clean = transcript.trim();
      if (clean) {
        setQuestion(baseText ? `${baseText} ${clean}` : clean);
      }
    };
    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      setListening(false);
      recognitionRef.current = null;
    }
  }


  function stopVoiceChat() {
    voiceChatActiveRef.current = false;
    voiceChatProcessingRef.current = false;
    setVoiceChatActive(false);
    setVoiceChatListening(false);
    setVoiceChatSpeaking(false);
    try {
      voiceChatRecognitionRef.current?.stop();
    } catch {
      // Recognition may already have stopped.
    }
    voiceChatRecognitionRef.current = null;
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }

  function startVoiceRecognition() {
    if (
      !voiceChatActiveRef.current ||
      voiceChatProcessingRef.current ||
      voiceChatRecognitionRef.current ||
      asking !== null
    ) return;

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return;

    const rec = new SpeechRec();
    let transcript = "";
    rec.lang = lang === "en" ? "en-US" : "ar-SA";
    rec.continuous = false;
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onstart = () => setVoiceChatListening(true);
    rec.onresult = (event) => {
      for (let i = event.resultIndex || 0; i < event.results.length; i += 1) {
        if (event.results[i].isFinal) {
          transcript += event.results[i][0]?.transcript || "";
        }
      }
    };
    rec.onerror = (event) => {
      setVoiceChatListening(false);
      if (event?.error === "not-allowed" || event?.error === "service-not-allowed") {
        showNotice(
          lang === "en"
            ? "Speech recognition was blocked by the browser or its speech service. Check microphone access and browser support, then try again."
            : "تم حظر التعرّف على الكلام من المتصفح أو خدمة التعرّف الصوتي. تحقق من دعم المتصفح والميكروفون ثم حاول مجدداً.",
          "error"
        );
        stopVoiceChat();
      } else if (event?.error !== "no-speech" && event?.error !== "aborted") {
        showNotice(
          lang === "en" ? "Voice chat microphone error. Please try again." : "حدث خطأ في ميكروفون المحادثة الصوتية. حاول مجدداً.",
          "error"
        );
      }
    };
    rec.onend = async () => {
      setVoiceChatListening(false);
      if (voiceChatRecognitionRef.current === rec) voiceChatRecognitionRef.current = null;
      const cleanTranscript = transcript.trim();
      if (!cleanTranscript || !voiceChatActiveRef.current) return;

      voiceChatProcessingRef.current = true;
      try {
        const answer = await ask("ask", cleanTranscript);
        if (!voiceChatActiveRef.current) return;
        if (!answer) {
          voiceChatProcessingRef.current = false;
          startVoiceRecognition();
          return;
        }

        const spokenAnswer = answer
          .replace(/```[\s\S]*?```/g, " ")
          .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
          .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
          .replace(/https?:\/\/\S+/g, " ")
          .replace(/[#*_>`~]/g, "")
          .replace(/\s+/g, " ")
          .trim();
        if (!spokenAnswer) {
          voiceChatProcessingRef.current = false;
          startVoiceRecognition();
          return;
        }
        const utterance = new SpeechSynthesisUtterance(spokenAnswer);
        const speechLanguage = lang === "en" ? "en-US" : "ar-SA";
        utterance.lang = speechLanguage;

        // Prefer a voice that actually supports the selected UI language.
        const availableVoices = window.speechSynthesis.getVoices();
        const languagePrefix = lang === "en" ? "en" : "ar";
        const matchingVoices = availableVoices.filter((voice) =>
          String(voice.lang || "").toLowerCase().startsWith(languagePrefix)
        );
        const preferredVoice =
          (lang === "ar"
            ? matchingVoices.find((voice) => /^ar-(ma|ma-|sa|eg)/i.test(voice.lang || ""))
            : matchingVoices.find((voice) => /^en-(us|gb)/i.test(voice.lang || ""))) ||
          matchingVoices[0];
        if (preferredVoice) utterance.voice = preferredVoice;

        utterance.rate = 1;
        utterance.pitch = 1;
        utterance.onstart = () => setVoiceChatSpeaking(true);
        utterance.onend = () => {
          setVoiceChatSpeaking(false);
          voiceChatProcessingRef.current = false;
          if (voiceChatActiveRef.current) startVoiceRecognition();
        };
        utterance.onerror = () => {
          setVoiceChatSpeaking(false);
          voiceChatProcessingRef.current = false;
          if (voiceChatActiveRef.current) startVoiceRecognition();
        };
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utterance);
      } catch {
        voiceChatProcessingRef.current = false;
        if (voiceChatActiveRef.current) startVoiceRecognition();
      }
    };

    voiceChatRecognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      voiceChatRecognitionRef.current = null;
      setVoiceChatListening(false);
      voiceChatProcessingRef.current = false;
      showNotice(
        lang === "en" ? "Could not start the microphone. Try again." : "تعذّر تشغيل الميكروفون. حاول مرة أخرى.",
        "error"
      );
    }
  }

  async function toggleVoiceChat() {
    if (voiceChatActiveRef.current) {
      stopVoiceChat();
      return;
    }
    if (!speechSupported || !window.speechSynthesis) {
      showNotice(
        lang === "en"
          ? "Voice chat requires speech recognition and speech synthesis. Use the latest Chrome or Edge."
          : "المحادثة الصوتية تحتاج إلى دعم التعرّف على الكلام والنطق الصوتي. استخدم أحدث إصدار من Chrome أو Edge.",
        "error"
      );
      return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      showNotice(
        lang === "en"
          ? "Microphone access requires HTTPS and a browser that supports microphone capture."
          : "الوصول إلى الميكروفون يتطلب اتصال HTTPS ومتصفحاً يدعم التقاط الصوت.",
        "error"
      );
      return;
    }
    if (!selected) {
      showNotice(lang === "en" ? "Upload or select a document first." : "ارفع مستنداً أو اختر مستنداً أولاً.", "error");
      return;
    }

    let permissionStream;
    try {
      permissionStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      permissionStream.getTracks().forEach((track) => track.stop());
    } catch (error) {
      const errorName = error?.name;
      const message =
        errorName === "NotFoundError" || errorName === "DevicesNotFoundError"
          ? (lang === "en" ? "No microphone was found. Connect or enable a microphone, then try again." : "لم يتم العثور على ميكروفون. وصّل الميكروفون أو فعّله ثم حاول مجدداً.")
          : errorName === "NotReadableError" || errorName === "TrackStartError"
            ? (lang === "en" ? "The microphone is busy or unavailable. Close other apps using it, then try again." : "الميكروفون مشغول أو غير متاح. أغلق التطبيقات الأخرى التي تستخدمه ثم حاول مجدداً.")
            : errorName === "NotAllowedError" || errorName === "SecurityError"
              ? (lang === "en" ? "The browser denied microphone access. Check this site's microphone permission and your operating-system privacy settings." : "رفض المتصفح الوصول إلى الميكروفون. تحقق من صلاحية الموقع وإعدادات الخصوصية في النظام.")
              : (lang === "en" ? "Could not access the microphone. Check your device and browser settings." : "تعذّر الوصول إلى الميكروفون. تحقق من الجهاز وإعدادات المتصفح.");
      showNotice(message, "error");
      return;
    }

    voiceChatActiveRef.current = true;
    voiceChatProcessingRef.current = false;
    setVoiceChatActive(true);
    showNotice(lang === "en" ? "Voice chat started. You can speak now." : "بدأت المحادثة الصوتية. يمكنك التحدث الآن.", "success");
    startVoiceRecognition();
  }

  useEffect(() => {
    return () => {
      voiceChatActiveRef.current = false;
      try {
        voiceChatRecognitionRef.current?.stop();
      } catch {
        // Ignore teardown errors.
      }
      if (typeof window !== "undefined" && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (voiceChatActiveRef.current) stopVoiceChat();
  }, [selectedId]);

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
    recognitionRef.current?.stop();
    stopVoiceChat();
    localStorage.removeItem("sd_token");
    setTokenState(null);
    setAuthToken(null);
    setUser(null);
    setDocs([]);
    setDashActivity(null);
    setDocQuery("");
    setSelected(null);
    setDocSwitchOpen(false);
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

  useEffect(() => {
    localStorage.setItem("sd_theme", theme);
    document.documentElement.dataset.theme = theme;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute("content", theme === "dark" ? "#0B0E0F" : "#F4F5F3");
  }, [theme]);

  useEffect(() => {
    function onKeyDown(e) {
      if (!user) return;
      const tag = document.activeElement?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || document.activeElement?.isContentEditable;
      if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !inInput)) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    function onClickOutside(e) {
      if (docSwitchRef.current && !docSwitchRef.current.contains(e.target)) {
        setDocSwitchOpen(false);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onClickOutside);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onClickOutside);
    };
  }, [user]);

  function toggleLang() {
    setLang((prev) => (prev === "ar" ? "en" : "ar"));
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
    if (!file) return;

    if (!isSupportedFile(file)) {
      showNotice(
        lang === "en"
          ? "Unsupported file type. Supported: PDF, DOCX, TXT, MD, CSV, PNG, JPG, WEBP."
          : "نوع الملف غير مدعوم. الصيغ المدعومة: PDF، Word (.docx)، نصوص (.txt/.md/.csv)، وصور (PNG/JPG/WEBP).",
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
      const createdId = getDocId(created);
      const list = await loadDocs(createdId);
      setSelected(list.find((d) => getDocId(d) === createdId) || created);
      setViewMode("chat");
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
    let answerText = "";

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
          answerText += data.content;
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
          const finalAssistant = [...(data.messages || [])].reverse().find((m) => m.role === "assistant");
          if (finalAssistant?.content) answerText = finalAssistant.content;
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
          if (last?.content) answerText = last.content;
        } else {
          throw new Error("انقطع الاتصال قبل اكتمال الإجابة. حاول مرة أخرى.");
        }
      }
      return answerText.trim();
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
        return null;
      }

      if (selectedIdRef.current === docId) {
        setMessages((prev) =>
          prev.filter((m) => m._id !== tempIds.user && m._id !== tempIds.assistant)
        );
        showNotice(extractErrorMessage(e), "error");
        if (restoreQuestionOnFail) setQuestion(restoreQuestionOnFail);
      }
      return null;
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

    return await streamAnswer({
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
            <div className="kick-brand-btn static">
              <span className="kick-logo-badge" aria-hidden="true">
                <span className="kick-logo-core" />
              </span>
              <span className="kick-brand-text">
                SmartDocs
                <span className="kick-ai-pill">AI</span>
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <button
                type="button"
                className="kick-icon-pill"
                onClick={toggleTheme}
                title={theme === "dark" ? t.lightMode : t.darkMode}
                aria-label={theme === "dark" ? t.lightMode : t.darkMode}
              >
                {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
              </button>
              <button type="button" className="lang-pill" onClick={toggleLang}>
                <Languages size={14} />
                {t.langName}
              </button>
            </div>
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
    <div
      className="app-shell"
      onDragEnter={(e) => {
        if (e.dataTransfer?.types?.includes("Files")) {
          e.preventDefault();
          dragDepthRef.current += 1;
          setGlobalDrag(true);
        }
      }}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes("Files")) {
          e.preventDefault();
        }
      }}
      onDragLeave={(e) => {
        if (e.dataTransfer?.types?.includes("Files")) {
          e.preventDefault();
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) setGlobalDrag(false);
        }
      }}
      onDrop={(e) => {
        if (e.dataTransfer?.files?.length) {
          e.preventDefault();
          dragDepthRef.current = 0;
          setGlobalDrag(false);
          handleFile(e.dataTransfer.files[0]);
        }
      }}
    >
      {globalDrag && (
        <div className="global-drop-overlay">
          <div className="global-drop-box">
            <UploadCloud size={40} />
            <h3>{t.dropAnywhere}</h3>
            <p>{t.dropAnywhereSub}</p>
          </div>
        </div>
      )}

      <Navbar
        lang={lang}
        t={t}
        onToggleLang={toggleLang}
        theme={theme}
        onToggleTheme={toggleTheme}
        user={user}
        viewMode={viewMode}
        onChangeView={(mode) => {
          setViewMode(mode);
          if (mode === "dashboard") loadDashboardSummary();
        }}
        docs={docs}
        selectedDoc={selected}
        onSelectDoc={(doc) => {
          setSelected(doc);
          setViewMode("chat");
          setNotice(null);
        }}
        pinnedIds={pinnedIds}
        onTogglePin={togglePin}
        docQuery={docQuery}
        onChangeDocQuery={setDocQuery}
        busy={busy}
        onUploadClick={() => fileRef.current?.click()}
        ocrMode={ocrMode}
        onToggleOcr={() => setOcrMode((v) => !v)}
        onOpenPricing={() => setPricingOpen(true)}
        onOpenAccount={() => setAccountOpen(true)}
        onOpenSupport={() => setSupportOpen(true)}
        onOpenAdmin={() => setAdminOpen(true)}
        onOpenPrivacy={() => setPrivacyOpen(true)}
        onLogout={() => logout("", "success")}
        searchInputRef={searchInputRef}
      />

      <main className="main-area">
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
            <div className="upload-progress-card">
              <div className="upload-progress-top">
                <span>
                  <b>
                    {uploadState.phase === "processing"
                      ? t.processingDoc
                      : `${t.uploadingProgress} (${uploadState.progress}%)`}
                  </b>
                  {" — "}
                  <small>{uploadState.filename}</small>
                </span>
                <button type="button" className="toolbar-btn" onClick={cancelActiveUpload}>
                  <X size={13} />
                  {t.cancelUpload}
                </button>
              </div>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{ width: `${uploadState.phase === "processing" ? 100 : uploadState.progress}%` }}
                />
              </div>
            </div>
          )}

          {duplicatePrompt && (
            <div className="notice" style={{ margin: "12px 20px 0", justifyContent: "space-between", flexWrap: "wrap" }}>
              <span>{duplicatePrompt.message}</span>
              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  className="toolbar-btn accent"
                  onClick={() => handleFile(duplicatePrompt.file, true)}
                >
                  {lang === "en" ? "Upload copy anyway" : "رفع نسخة رغم التكرار"}
                </button>
                <button
                  type="button"
                  className="toolbar-btn"
                  onClick={() => setDuplicatePrompt(null)}
                >
                  {lang === "en" ? "Cancel" : "إلغاء"}
                </button>
              </div>
            </div>
          )}

          {viewMode === "dashboard" ? (
            <Dashboard
              lang={lang}
              user={user}
              docs={docs}
              activity={dashActivity}
              onUploadClick={() => fileRef.current?.click()}
              onOpenPricing={() => setPricingOpen(true)}
              onOpenSupport={() => setSupportOpen(true)}
              onSelectDoc={(doc) => {
                const match = docs.find((d) => getDocId(d) === getDocId(doc)) || doc;
                setSelected(match);
                setViewMode("chat");
              }}
            />
          ) : viewMode === "docs" ? (
            <DocumentsLibrary
              lang={lang}
              t={t}
              docs={docs}
              selectedId={selectedId}
              pinnedIds={pinnedIds}
              onTogglePin={togglePin}
              docQuery={docQuery}
              onChangeDocQuery={setDocQuery}
              sortBy={sortBy}
              onChangeSortBy={setSortBy}
              onSelectDoc={(doc) => {
                setSelected(doc);
                setViewMode("chat");
                setNotice(null);
              }}
              onPreviewDoc={openPreview}
              onRenameDoc={setDocToRename}
              onDeleteDoc={setDocToDelete}
              onUploadClick={() => fileRef.current?.click()}
              busy={busy}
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
                    <div className="doc-title-row">
                      <h3>{selected.originalName}</h3>
                      <div className="doc-switch-wrap" ref={docSwitchRef}>
                        <button
                          type="button"
                          className="doc-switch-pill"
                          onClick={() => setDocSwitchOpen((v) => !v)}
                          title={t.quickSwitchDoc}
                        >
                          <span>{t.quickSwitchDoc}</span>
                          <ChevronDown size={13} />
                        </button>
                        {docSwitchOpen && (
                          <div className="doc-switch-menu">
                            {orderedDocs.map((d) => {
                              const id = getDocId(d);
                              const isPin = pinnedIds.includes(id);
                              return (
                                <button
                                  key={id}
                                  type="button"
                                  className={`doc-switch-item ${id === selectedId ? "active" : ""}`}
                                  onClick={() => {
                                    setSelected(d);
                                    setDocSwitchOpen(false);
                                    setNotice(null);
                                  }}
                                >
                                  {isPin && <Star size={12} className="pin-accent" fill="currentColor" />}
                                  <span>{d.originalName}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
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
                      className={`toolbar-btn ${pinnedIds.includes(selectedId) ? "accent" : ""}`}
                      title={pinnedIds.includes(selectedId) ? t.unpinDoc : t.pinDoc}
                      onClick={() => togglePin(selectedId)}
                    >
                      <Star
                        size={15}
                        fill={pinnedIds.includes(selectedId) ? "currentColor" : "none"}
                      />
                    </button>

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

                    <button
                      type="button"
                      className="toolbar-btn danger-hover"
                      title={lang === "en" ? "Delete" : "حذف المستند"}
                      onClick={() => setDocToDelete(selected)}
                    >
                      <Trash2 size={15} />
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

                  <div className="msg-list">
                    {messages.map((m) =>
                      m.role === "user" ? (
                        <div key={m._id} className="user-msg">
                          {m.content}
                        </div>
                      ) : m.content ? (
                        <article key={m._id} className="answer">
                          <Markdown text={m.content} />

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

                              {estimateReadingMinutes(m.content) > 0 && (
                                <span className="read-time-badge">
                                  <Clock size={12} />
                                  ~{formatNumber(estimateReadingMinutes(m.content), lang)}{" "}
                                  {t.readingTimeUnit}
                                </span>
                              )}
                            </div>
                          )}
                        </article>
                      ) : null
                    )}
                  </div>

                  {isAskingThisDoc && (
                    <div className="loading" role="status">
                      <span className="spinner" />
                      {t.readingWriting}
                    </div>
                  )}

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
                  <div className="quick-prompts-bar">
                    <span className="quick-prompts-label">
                      <Sparkles size={12} />
                      {t.quickPromptsTitle}
                    </span>
                    <button
                      type="button"
                      disabled={isAskingAny}
                      onClick={() => ask("ask", t.promptBulletsQ)}
                    >
                      {t.promptBullets}
                    </button>
                    <button
                      type="button"
                      disabled={isAskingAny}
                      onClick={() => ask("ask", t.promptQAQ)}
                    >
                      {t.promptQA}
                    </button>
                    <button
                      type="button"
                      disabled={isAskingAny}
                      onClick={() => ask("ask", t.promptTableQ)}
                    >
                      {t.promptTable}
                    </button>
                    <button
                      type="button"
                      disabled={isAskingAny}
                      onClick={() => ask("ask", t.promptTranslateQ)}
                    >
                      {t.promptTranslate}
                    </button>
                  </div>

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
                        listening
                          ? t.voiceListening
                          : isAskingAny && !isAskingThisDoc
                            ? t.askBusyOther
                            : t.askPlaceholder
                      }
                      disabled={isAskingAny}
                    />

                    {speechSupported && !isAskingThisDoc && (
                      <button
                        type="button"
                        className={`mic-btn ${listening ? "active" : ""}`}
                        onClick={toggleVoiceInput}
                        disabled={isAskingAny || voiceChatActive}
                        title={listening ? t.voiceStop : t.voiceStart}
                        aria-label={listening ? t.voiceStop : t.voiceStart}
                      >
                        {listening ? <MicOff size={17} /> : <Mic size={17} />}
                      </button>
                    )}

                    {speechSupported && !isAskingThisDoc && (
                      <button
                        type="button"
                        className={`voice-chat-btn ${voiceChatActive ? "active" : ""} ${voiceChatSpeaking ? "speaking" : ""} ${voiceChatListening ? "listening" : ""}`}
                        onClick={toggleVoiceChat}
                        disabled={!voiceChatActive && isAskingAny}
                        title={
                          voiceChatActive
                            ? voiceChatSpeaking
                              ? (lang === "en" ? "Speaking — click to end" : "أتحدث الآن — اضغط للإنهاء")
                              : voiceChatListening
                                ? (lang === "en" ? "Listening — click to end" : "أستمع الآن — اضغط للإنهاء")
                                : (lang === "en" ? "End voice chat" : "إنهاء المحادثة الصوتية")
                            : (lang === "en" ? "Start voice chat" : "بدء محادثة صوتية")
                        }
                        aria-label={
                          voiceChatActive
                            ? (lang === "en" ? "End voice chat" : "إنهاء المحادثة الصوتية")
                            : (lang === "en" ? "Start voice chat" : "بدء محادثة صوتية")
                        }
                      >
                        <AudioLines size={18} />
                      </button>
                    )}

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
