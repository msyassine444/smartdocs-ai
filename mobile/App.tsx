import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View, Alert
} from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { StatusBar } from "expo-status-bar";
import {
  API_BASE, api, askDocument, clearToken, getToken, saveToken,
  type ChatMessage, type SmartDocument
} from "./src/api";

type User = {
  id?: string;
  name: string;
  email: string;
  emailVerified?: boolean;
  role?: string;
  plan?: string;
  quota?: { maxDocsPerUser?: number; dailyAiUsed?: number; dailyAiLimit?: number; maxStorageMb?: number };
};

type Tab = "documents" | "chat" | "account";

function extractEmailToken(value: string, key: "verify_token" | "reset_token") {
  const input = value.trim();
  if (!input) return "";
  try {
    const parsed = new URL(input);
    return parsed.searchParams.get(key) || input;
  } catch {
    const match = input.match(new RegExp(`(?:[?&])${key}=([^&#\\s]+)`));
    return match ? decodeURIComponent(match[1]) : input;
  }
}

const copy = {
  brand: "SmartDocs",
  tagline: "مستنداتك… مفهومة بذكاء",
  email: "البريد الإلكتروني",
  password: "كلمة المرور",
  login: "تسجيل الدخول",
  register: "إنشاء حساب",
  documents: "مستنداتي",
  chat: "المحادثة",
  account: "حسابي",
  upload: "رفع مستند",
  summarize: "لخّص المستند",
  ask: "إرسال السؤال",
  placeholder: "اسأل أي شيء عن هذا المستند…",
  empty: "لا توجد مستندات بعد",
  emptyHint: "ارفع ملف PDF أو Word أو صورة للبدء.",
  loading: "جارٍ التحميل…",
  logout: "تسجيل الخروج"
};

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [profileName, setProfileName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [changedPassword, setChangedPassword] = useState("");
  const [verificationToken, setVerificationToken] = useState("");
  const [accountNotice, setAccountNotice] = useState("");
  const [registerMode, setRegisterMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [docs, setDocs] = useState<SmartDocument[]>([]);
  const [selected, setSelected] = useState<SmartDocument | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [tab, setTab] = useState<Tab>("documents");
  const [previewVisible, setPreviewVisible] = useState(false);
  const [previewText, setPreviewText] = useState("");
  const [renameVisible, setRenameVisible] = useState(false);
  const [renameName, setRenameName] = useState("");

  const selectedId = selected?._id;

  const loadDocs = useCallback(async () => {
    const result = await api<{ documents?: SmartDocument[] }>("/documents");
    const list = result.documents || [];
    setDocs(list);
    setSelected((current) => list.find((doc) => doc._id === current?._id) || list[0] || null);
  }, []);

  const loadMessages = useCallback(async (id: string) => {
    const result = await api<{ messages?: ChatMessage[] }>(`/documents/${id}/messages`);
    setMessages(result.messages || []);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const saved = await getToken();
        if (!saved || !active) return;
        setToken(saved);
        const result = await api<{ user: User }>("/auth/me");
        if (!active) return;
        setUser(result.user);
        await loadDocs();
      } catch {
        await clearToken();
        if (active) setToken(null);
      }
    })();
    return () => { active = false; };
  }, [loadDocs]);

  useEffect(() => {
    if (!selectedId || !token) {
      setMessages([]);
      return;
    }
    loadMessages(selectedId).catch((e) => setError(e.message));
  }, [selectedId, token, loadMessages]);

  const stats = useMemo(() => ({
    documents: docs.length,
    daily: user?.quota?.dailyAiUsed ?? 0,
    limit: user?.quota?.dailyAiLimit ?? 50
  }), [docs.length, user]);

  async function authenticate() {
    if (!email.trim() || !password || (registerMode && !name.trim())) {
      setError(registerMode ? "أدخل الاسم والبريد الإلكتروني وكلمة المرور." : "أدخل البريد الإلكتروني وكلمة المرور.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const endpoint = registerMode ? "/auth/register" : "/auth/login";
      const result = await api<{ token?: string; user?: User; verificationRequired?: boolean; message?: string }>(
        endpoint,
        { method: "POST", body: JSON.stringify({ email: email.trim(), password, ...(registerMode ? { name: name.trim() } : {}) }) }
      );
      if (result.verificationRequired || !result.token) {
        setError(result.message || "تحقق من بريدك الإلكتروني ثم سجّل الدخول.");
        return;
      }
      await saveToken(result.token);
      setToken(result.token);
      setUser(result.user || null);
      const me = result.user ? null : await api<{ user: User }>("/auth/me");
      if (me) setUser(me.user);
      await loadDocs();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر تسجيل الدخول.");
    } finally {
      setBusy(false);
    }
  }

  async function requestPasswordReset() {
    if (!recoveryEmail.trim()) { setError("أدخل بريدك الإلكتروني."); return; }
    setBusy(true); setError("");
    try {
      const result = await api<{ message: string }>("/auth/forgot-password", {
        method: "POST", body: JSON.stringify({ email: recoveryEmail.trim() })
      });
      setAccountNotice(result.message);
      setResetMode(true);
    } catch (e) { setError(e instanceof Error ? e.message : "تعذّر إرسال طلب الاستعادة."); }
    finally { setBusy(false); }
  }

  async function completePasswordReset() {
    const tokenValue = extractEmailToken(resetToken, "reset_token");
    if (!tokenValue || newPassword.length < 8) { setError("ألصق رابط الاستعادة من البريد وأدخل كلمة مرور من 8 أحرف على الأقل."); return; }
    setBusy(true); setError("");
    try {
      const result = await api<{ message: string }>("/auth/reset-password", {
        method: "POST", body: JSON.stringify({ token: tokenValue, newPassword })
      });
      setAccountNotice(result.message);
      setResetMode(false); setRecoveryMode(false); setPassword(""); setResetToken(""); setNewPassword("");
    } catch (e) { setError(e instanceof Error ? e.message : "تعذّرت إعادة تعيين كلمة المرور."); }
    finally { setBusy(false); }
  }

  async function saveProfile() {
    const nextName = (profileName || user?.name || "").trim();
    if (!nextName) { setError("الاسم مطلوب."); return; }
    setBusy(true); setError(""); setAccountNotice("");
    try {
      const result = await api<{ user: User; message: string }>("/auth/profile", {
        method: "PATCH", body: JSON.stringify({ name: nextName })
      });
      setUser(result.user); setProfileName(result.user.name); setAccountNotice(result.message);
    } catch (e) { setError(e instanceof Error ? e.message : "تعذّر تحديث الاسم."); }
    finally { setBusy(false); }
  }

  async function updatePassword() {
    if (!currentPassword || changedPassword.length < 8) { setError("أدخل كلمة المرور الحالية والجديدة (8 أحرف على الأقل)."); return; }
    setBusy(true); setError(""); setAccountNotice("");
    try {
      const result = await api<{ token: string; message: string }>("/auth/change-password", {
        method: "POST", body: JSON.stringify({ currentPassword, newPassword: changedPassword })
      });
      await saveToken(result.token); setToken(result.token);
      setCurrentPassword(""); setChangedPassword(""); setAccountNotice(result.message);
    } catch (e) { setError(e instanceof Error ? e.message : "تعذّر تغيير كلمة المرور."); }
    finally { setBusy(false); }
  }

  async function resendVerification() {
    setBusy(true); setError(""); setAccountNotice("");
    try {
      const result = await api<{ message: string }>("/auth/resend-verification", { method: "POST" });
      setAccountNotice(result.message);
    } catch (e) { setError(e instanceof Error ? e.message : "تعذّر إعادة إرسال رابط التفعيل."); }
    finally { setBusy(false); }
  }

  async function verifyEmail() {
    const tokenValue = extractEmailToken(verificationToken, "verify_token");
    if (!tokenValue) { setError("ألصق رابط التفعيل من البريد الإلكتروني."); return; }
    setBusy(true); setError(""); setAccountNotice("");
    try {
      const result = await api<{ token: string; user: User; message: string }>("/auth/verify-email", {
        method: "POST", body: JSON.stringify({ token: tokenValue })
      });
      await saveToken(result.token); setToken(result.token); setUser(result.user);
      setVerificationToken(""); setAccountNotice(result.message);
    } catch (e) { setError(e instanceof Error ? e.message : "تعذّر تفعيل البريد."); }
    finally { setBusy(false); }
  }

  async function uploadDocument() {
    setError("");
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/plain", "text/markdown", "text/csv", "image/*"],
        copyToCacheDirectory: true,
        multiple: false
      });
      if (picked.canceled || !picked.assets?.[0]) return;
      const file = picked.assets[0];
      const body = new FormData();
      body.append("file", {
        uri: file.uri,
        name: file.name || "document",
        type: file.mimeType || "application/octet-stream"
      } as unknown as Blob);
      setBusy(true);
      await api<{ document: SmartDocument }>("/documents/upload", { method: "POST", body });
      await loadDocs();
      setTab("documents");
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر رفع الملف.");
    } finally {
      setBusy(false);
    }
  }

  async function sendQuestion(mode: "ask" | "summarize" = "ask") {
    if (!selected) {
      setError("اختر مستنداً أولاً.");
      return;
    }
    const prompt = mode === "summarize" ? "لخّص هذا المستند باللغة العربية مع أهم الأفكار والنقاط الرئيسية." : question.trim();
    if (!prompt) return;
    setBusy(true);
    setError("");
    setMessages((current) => [...current, { _id: `local-${Date.now()}`, role: "user", content: prompt }]);
    setQuestion("");
    try {
      const answer = await askDocument(selected._id, prompt, mode);
      setMessages((current) => [...current, {
        _id: `answer-${Date.now()}`, role: "assistant", content: answer.content, citations: answer.citations
      }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر الحصول على إجابة.");
    } finally {
      setBusy(false);
    }
  }


  async function clearChatHistory() {
    if (!selected) return;
    Alert.alert("مسح المحادثة", "سيتم حذف سجل الأسئلة والإجابات لهذا المستند.", [
      { text: "إلغاء", style: "cancel" },
      { text: "مسح", style: "destructive", onPress: async () => {
        setBusy(true); setError("");
        try {
          await api(`/documents/${selected._id}/messages`, { method: "DELETE" });
          setMessages([]);
          setAccountNotice("تم مسح سجل المحادثة.");
        } catch (e) { setError(e instanceof Error ? e.message : "تعذّر مسح المحادثة."); }
        finally { setBusy(false); }
      } }
    ]);
  }

  async function openPreview() {
    if (!selected) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ document: SmartDocument & { text?: string } }>(`/documents/${selected._id}`);
      setPreviewText(result.document.text || "لا يوجد نص مستخرج لهذا المستند.");
      setPreviewVisible(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّرت معاينة المستند.");
    } finally {
      setBusy(false);
    }
  }

  async function renameDocument() {
    if (!selected || !renameName.trim()) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ document: SmartDocument }>(`/documents/${selected._id}`, {
        method: "PATCH",
        body: JSON.stringify({ originalName: renameName.trim() })
      });
      setDocs((current) => current.map((doc) => doc._id === selected._id ? result.document : doc));
      setSelected(result.document);
      setRenameVisible(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر تغيير اسم المستند.");
    } finally {
      setBusy(false);
    }
  }

  function confirmDeleteDocument() {
    if (!selected) return;
    Alert.alert("حذف المستند", `هل تريد حذف "${selected.originalName}" وجميع محادثاته؟`, [
      { text: "إلغاء", style: "cancel" },
      { text: "حذف", style: "destructive", onPress: async () => {
        setBusy(true);
        try {
          await api(`/documents/${selected._id}`, { method: "DELETE" });
          const remaining = docs.filter((doc) => doc._id !== selected._id);
          setDocs(remaining);
          setSelected(remaining[0] || null);
          setMessages([]);
          setTab("documents");
        } catch (e) {
          setError(e instanceof Error ? e.message : "تعذّر حذف المستند.");
        } finally {
          setBusy(false);
        }
      } }
    ]);
  }

  async function signOut() {
    await clearToken();
    setToken(null);
    setUser(null);
    setDocs([]);
    setSelected(null);
    setMessages([]);
    setTab("documents");
  }

  if (!token) {
    return (
      <View style={styles.authPage}>
        <StatusBar style="dark" />
        <View style={styles.brandMark}><View style={styles.brandDot} /><Text style={styles.brand}>{copy.brand}</Text></View>
        <Text style={styles.tagline}>{copy.tagline}</Text>
        <View style={styles.authCard}>
          <Text style={styles.heading}>{recoveryMode ? (resetMode ? "تعيين كلمة مرور جديدة" : "استعادة كلمة المرور") : registerMode ? copy.register : copy.login}</Text>
          <Text style={styles.muted}>ادخل إلى مساحة مستنداتك الآمنة.</Text>
          {recoveryMode ? (resetMode ? <>
            <Text style={styles.label}>رمز الاستعادة من البريد</Text>
            <TextInput value={resetToken} onChangeText={setResetToken} autoCapitalize="none" style={styles.input} placeholder="ألصق رابط الاستعادة أو الرمز" textAlign="left" />
            <Text style={styles.label}>كلمة المرور الجديدة</Text>
            <TextInput value={newPassword} onChangeText={setNewPassword} secureTextEntry style={styles.input} placeholder="8 أحرف على الأقل" textAlign="left" />
            <Pressable style={styles.primaryButton} onPress={completePasswordReset} disabled={busy}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>حفظ كلمة المرور</Text>}</Pressable>
          </> : <>
            <Text style={styles.label}>{copy.email}</Text>
            <TextInput value={recoveryEmail} onChangeText={setRecoveryEmail} autoCapitalize="none" keyboardType="email-address" style={styles.input} placeholder="name@example.com" textAlign="left" />
            <Pressable style={styles.primaryButton} onPress={requestPasswordReset} disabled={busy}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>إرسال رابط الاستعادة</Text>}</Pressable>
          </>) : <>
            {registerMode ? <>
              <Text style={styles.label}>الاسم</Text>
              <TextInput value={name} onChangeText={setName} style={styles.input} placeholder="اسمك الكامل" />
            </> : null}
            <Text style={styles.label}>{copy.email}</Text>
            <TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" style={styles.input} placeholder="name@example.com" textAlign="left" />
            <Text style={styles.label}>{copy.password}</Text>
            <TextInput value={password} onChangeText={setPassword} secureTextEntry style={styles.input} placeholder="••••••••" textAlign="left" />
            <Pressable style={styles.primaryButton} onPress={authenticate} disabled={busy}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>{registerMode ? copy.register : copy.login}</Text>}
            </Pressable>
            {!registerMode ? <Pressable onPress={() => { setRecoveryMode(true); setRecoveryEmail(email); setError(""); }}><Text style={styles.switchText}>نسيت كلمة المرور؟</Text></Pressable> : null}
            <Pressable onPress={() => { setRegisterMode(!registerMode); setError(""); }}>
              <Text style={styles.switchText}>{registerMode ? "لديك حساب؟ تسجيل الدخول" : "ليس لديك حساب؟ أنشئ حساباً"}</Text>
            </Pressable>
          </>}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {recoveryMode ? <Pressable onPress={() => { setRecoveryMode(false); setResetMode(false); setError(""); }}><Text style={styles.switchText}>العودة إلى تسجيل الدخول</Text></Pressable> : null}
          {accountNotice ? <Text style={styles.successText}>{accountNotice}</Text> : null}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.page}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View style={styles.brandMark}><View style={styles.brandDot} /><Text style={styles.brand}>{copy.brand}</Text></View>
        <View style={styles.headerUser}><Text style={styles.userName}>{user?.name || "مرحباً"}</Text><Text style={styles.userPlan}>{user?.plan || "Free"}</Text></View>
      </View>

      {error ? <Pressable style={styles.errorBanner} onPress={() => setError("")}><Text style={styles.error}>{error}  ×</Text></Pressable> : null}

      <View style={styles.body}>
        {tab === "documents" && (
          <View style={styles.fill}>
            <View style={styles.sectionHead}>
              <View><Text style={styles.heading}>مكتبة المستندات</Text><Text style={styles.muted}>{stats.documents} مستندات محفوظة</Text></View>
              <Pressable style={styles.primaryButtonSmall} onPress={uploadDocument} disabled={busy}><Text style={styles.primaryText}>＋ رفع ملف</Text></Pressable>
            </View>
            <View style={styles.statRow}>
              <View style={styles.statCard}><Text style={styles.statValue}>{stats.documents}</Text><Text style={styles.statLabel}>المستندات</Text></View>
              <View style={styles.statCard}><Text style={styles.statValue}>{stats.daily}/{stats.limit}</Text><Text style={styles.statLabel}>استخدام AI اليوم</Text></View>
            </View>
            {docs.length === 0 ? (
              <View style={styles.emptyCard}><Text style={styles.emptyIcon}>▤</Text><Text style={styles.cardTitle}>{copy.empty}</Text><Text style={styles.muted}>{copy.emptyHint}</Text><Pressable style={styles.primaryButton} onPress={uploadDocument}><Text style={styles.primaryText}>{copy.upload}</Text></Pressable></View>
            ) : (
              <FlatList data={docs} keyExtractor={(item) => item._id} contentContainerStyle={styles.listContent}
                renderItem={({ item }) => (
                  <Pressable style={[styles.documentCard, selected?._id === item._id && styles.documentActive]} onPress={() => { setSelected(item); setTab("chat"); }}>
                    <View style={styles.fileIcon}><Text style={styles.fileIconText}>PDF</Text></View>
                    <View style={styles.documentInfo}><Text numberOfLines={1} style={styles.cardTitle}>{item.originalName}</Text><Text style={styles.muted}>{item.pageCount || 1} صفحات · {Math.max(1, Math.round((item.fileSize || 0) / 1024))} KB</Text></View>
                    <Text style={styles.chevron}>‹</Text>
                  </Pressable>
                )}
              />
            )}
          </View>
        )}

        {tab === "chat" && (
          <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
            {selected ? (
              <>
                <View style={styles.chatHead}>
                  <Pressable onPress={() => setTab("documents")}><Text style={styles.backLink}>› المستندات</Text></Pressable>
                  <Text numberOfLines={1} style={styles.cardTitle}>{selected.originalName}</Text>
                  <View style={styles.chatActions}><Pressable style={styles.secondaryButton} onPress={() => sendQuestion("summarize")} disabled={busy}><Text style={styles.secondaryText}>{copy.summarize}</Text></Pressable><Pressable style={styles.secondaryButton} onPress={openPreview} disabled={busy}><Text style={styles.secondaryText}>معاينة النص</Text></Pressable><Pressable style={styles.secondaryButton} onPress={clearChatHistory} disabled={busy}><Text style={styles.secondaryText}>مسح المحادثة</Text></Pressable><Pressable style={styles.secondaryButton} onPress={() => { setRenameName(selected.originalName); setRenameVisible(true); }} disabled={busy}><Text style={styles.secondaryText}>إعادة تسمية</Text></Pressable><Pressable style={styles.deleteChip} onPress={confirmDeleteDocument} disabled={busy}><Text style={styles.deleteChipText}>حذف</Text></Pressable></View>
                </View>
                <ScrollView style={styles.messageScroll} contentContainerStyle={styles.messageList}>
                  {messages.length === 0 && <View style={styles.emptyChat}><Text style={styles.emptyIcon}>✦</Text><Text style={styles.cardTitle}>ابدأ بسؤال عن المستند</Text><Text style={styles.muted}>الإجابات تستند إلى محتوى الملف مع مصادر الصفحات.</Text></View>}
                  {messages.map((message) => (
                    <View key={message._id} style={[styles.message, message.role === "user" ? styles.userMessage : styles.assistantMessage]}>
                      <Text style={styles.messageRole}>{message.role === "user" ? "أنت" : "SmartDocs AI"}</Text>
                      <Text style={styles.messageText}>{message.content}</Text>
                      {message.citations?.map((citation, index) => (
                        <View key={index} style={styles.citation}><Text style={styles.citationTitle}>المصدر · صفحة {citation.pageStart}{citation.pageEnd && citation.pageEnd !== citation.pageStart ? `–${citation.pageEnd}` : ""}</Text><Text style={styles.citationText}>{citation.excerpt}</Text></View>
                      ))}
                    </View>
                  ))}
                  {busy && <ActivityIndicator color="#2A8C6F" style={{ margin: 14 }} />}
                </ScrollView>
                <View style={styles.composer}>
                  <TextInput value={question} onChangeText={setQuestion} placeholder={copy.placeholder} multiline style={styles.composerInput} />
                  <Pressable style={styles.sendButton} onPress={() => sendQuestion("ask")} disabled={busy || !question.trim()}><Text style={styles.sendText}>↑</Text></Pressable>
                </View>
              </>
            ) : <View style={styles.emptyCard}><Text style={styles.cardTitle}>اختر مستنداً أولاً</Text><Pressable style={styles.primaryButton} onPress={() => setTab("documents")}><Text style={styles.primaryText}>عرض المستندات</Text></Pressable></View>}
          </KeyboardAvoidingView>
        )}

        {tab === "account" && (
          <ScrollView style={styles.fill} contentContainerStyle={{ paddingBottom: 24 }}>
        <View style={styles.accountCard}>
            <Text style={styles.heading}>حسابك</Text>
            <Text style={styles.muted}>إدارة جلسة SmartDocs AI</Text>
            <Text style={styles.accountName}>{user?.name || "مستخدم SmartDocs"}</Text>
            <Text style={styles.muted}>{user?.email}</Text>
            <View style={styles.divider} />
            {accountNotice ? <Text style={styles.successText}>{accountNotice}</Text> : null}
            <Text style={styles.label}>الاسم الظاهر</Text>
            <TextInput value={profileName || user?.name || ""} onChangeText={setProfileName} style={styles.input} placeholder="اسمك" />
            <Pressable style={styles.secondaryButton} onPress={saveProfile} disabled={busy}><Text style={styles.secondaryText}>حفظ الاسم</Text></Pressable>
            <View style={styles.divider} />
            <Text style={styles.label}>حالة البريد الإلكتروني</Text>
            <Text style={styles.cardTitle}>{user?.emailVerified ? "تم التفعيل ✓" : "لم يتم التفعيل بعد"}</Text>
            {!user?.emailVerified ? <>
              <Pressable style={styles.secondaryButton} onPress={resendVerification} disabled={busy}><Text style={styles.secondaryText}>إعادة إرسال رابط التفعيل</Text></Pressable>
              <TextInput value={verificationToken} onChangeText={setVerificationToken} autoCapitalize="none" style={styles.input} placeholder="ألصق رابط التفعيل أو الرمز" textAlign="left" />
              <Pressable style={styles.secondaryButton} onPress={verifyEmail} disabled={busy}><Text style={styles.secondaryText}>تفعيل البريد بالرمز</Text></Pressable>
            </> : null}
            <View style={styles.divider} />
            <Text style={styles.label}>تغيير كلمة المرور</Text>
            <TextInput value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry style={styles.input} placeholder="كلمة المرور الحالية" />
            <TextInput value={changedPassword} onChangeText={setChangedPassword} secureTextEntry style={styles.input} placeholder="كلمة المرور الجديدة (8 أحرف)" />
            <Pressable style={styles.secondaryButton} onPress={updatePassword} disabled={busy}><Text style={styles.secondaryText}>تحديث كلمة المرور</Text></Pressable>
            <View style={styles.divider} />
            <Text style={styles.label}>الباقة الحالية</Text><Text style={styles.cardTitle}>{user?.plan || "Free"}</Text>
            <Text style={styles.label}>مساحة التخزين</Text>
            <Text style={styles.cardTitle}>{((user as User & { storageBytesUsed?: number })?.storageBytesUsed || 0) / (1024 * 1024) < 0.01 ? "أقل من 0.01" : (((user as User & { storageBytesUsed?: number })?.storageBytesUsed || 0) / (1024 * 1024)).toFixed(2)} MB مستخدمة من {user?.quota?.maxStorageMb || 100} MB</Text>
            <Text style={styles.label}>مستندات الحساب</Text><Text style={styles.cardTitle}>{stats.documents} / {user?.quota?.maxDocsPerUser || "—"}</Text>
            <Pressable style={styles.dangerButton} onPress={() => Alert.alert("تسجيل الخروج", "هل تريد تسجيل الخروج من هذا الجهاز؟", [{ text: "إلغاء", style: "cancel" }, { text: copy.logout, style: "destructive", onPress: signOut }])}><Text style={styles.dangerText}>{copy.logout}</Text></Pressable>
            <Text style={styles.apiNote}>تتم حماية رمز الدخول في التخزين الآمن للجهاز.</Text>
          </View>
          </ScrollView>
        )}
      </View>

      {previewVisible ? <View style={styles.modalBackdrop}><View style={styles.previewCard}><View style={styles.previewHeader}><Text style={styles.cardTitle}>معاينة المستند</Text><Pressable onPress={() => setPreviewVisible(false)}><Text style={styles.backLink}>إغلاق ×</Text></Pressable></View><ScrollView style={styles.previewScroll}><Text selectable style={styles.previewText}>{previewText}</Text></ScrollView></View></View> : null}
      {renameVisible ? <View style={styles.modalBackdrop}><View style={styles.renameCard}><Text style={styles.cardTitle}>إعادة تسمية المستند</Text><TextInput value={renameName} onChangeText={setRenameName} style={styles.input} placeholder="اسم المستند" /><View style={styles.renameActions}><Pressable style={styles.secondaryButton} onPress={() => setRenameVisible(false)}><Text style={styles.secondaryText}>إلغاء</Text></Pressable><Pressable style={styles.primaryButtonSmall} onPress={renameDocument} disabled={busy}><Text style={styles.primaryText}>حفظ الاسم</Text></Pressable></View></View></View> : null}

      <View style={styles.tabBar}>
        <TabButton label={copy.documents} icon="▤" active={tab === "documents"} onPress={() => setTab("documents")} />
        <TabButton label={copy.chat} icon="✧" active={tab === "chat"} onPress={() => setTab("chat")} />
        <TabButton label={copy.account} icon="○" active={tab === "account"} onPress={() => setTab("account")} />
      </View>
    </View>
  );
}

function TabButton({ label, icon, active, onPress }: { label: string; icon: string; active: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} style={styles.tabItem}><Text style={[styles.tabIcon, active && styles.tabActive]}>{icon}</Text><Text style={[styles.tabLabel, active && styles.tabActive]}>{label}</Text></Pressable>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#F4F5F3" },
  authPage: { flex: 1, backgroundColor: "#F4F5F3", justifyContent: "center", padding: 22 },
  brandMark: { flexDirection: "row", alignItems: "center", gap: 9 },
  brandDot: { width: 10, height: 10, borderRadius: 8, backgroundColor: "#2A8C6F" },
  brand: { color: "#171B1E", fontSize: 20, fontWeight: "700" },
  tagline: { color: "#69727A", marginTop: 8, marginBottom: 28, fontSize: 14 },
  authCard: { backgroundColor: "#fff", borderRadius: 22, borderWidth: 1, borderColor: "#E2E5E1", padding: 22, gap: 10 },
  heading: { color: "#171B1E", fontSize: 23, fontWeight: "700" },
  muted: { color: "#69727A", fontSize: 13, lineHeight: 21 },
  label: { color: "#2B3135", fontSize: 13, fontWeight: "600", marginTop: 8 },
  input: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: "#CDD2CD", backgroundColor: "#fff", paddingHorizontal: 13, color: "#171B1E" },
  primaryButton: { minHeight: 48, borderRadius: 12, backgroundColor: "#171B1E", alignItems: "center", justifyContent: "center", paddingHorizontal: 18, marginTop: 8 },
  primaryButtonSmall: { minHeight: 42, borderRadius: 12, backgroundColor: "#171B1E", alignItems: "center", justifyContent: "center", paddingHorizontal: 14 },
  primaryText: { color: "#fff", fontSize: 13, fontWeight: "700" },
  switchText: { color: "#2A8C6F", textAlign: "center", padding: 12, fontSize: 13, fontWeight: "600" },
  apiNote: { color: "#9AA19B", fontSize: 10, marginTop: 18 },
  header: { paddingTop: Platform.OS === "android" ? 42 : 58, paddingHorizontal: 20, paddingBottom: 15, backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#E2E5E1", flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  headerUser: { alignItems: "flex-end", gap: 2 },
  userName: { color: "#171B1E", fontSize: 12, fontWeight: "600" },
  userPlan: { color: "#2A8C6F", fontSize: 11 },
  body: { flex: 1, paddingHorizontal: 16, paddingTop: 18 },
  fill: { flex: 1, minHeight: 0 },
  sectionHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 16 },
  statRow: { flexDirection: "row", gap: 10, marginBottom: 16 },
  statCard: { flex: 1, backgroundColor: "#fff", borderColor: "#E2E5E1", borderWidth: 1, borderRadius: 14, padding: 14 },
  statValue: { fontSize: 22, fontWeight: "700", color: "#171B1E" },
  statLabel: { fontSize: 11, color: "#69727A", marginTop: 4 },
  emptyCard: { flex: 1, minHeight: 250, backgroundColor: "#fff", borderWidth: 1, borderColor: "#E2E5E1", borderRadius: 18, alignItems: "center", justifyContent: "center", padding: 24, gap: 10 },
  emptyIcon: { color: "#2A8C6F", fontSize: 30, marginBottom: 6 },
  cardTitle: { color: "#171B1E", fontSize: 14, fontWeight: "700" },
  listContent: { gap: 9, paddingBottom: 18 },
  documentCard: { minHeight: 76, flexDirection: "row", alignItems: "center", gap: 12, padding: 13, backgroundColor: "#fff", borderRadius: 14, borderWidth: 1, borderColor: "#E2E5E1" },
  documentActive: { borderColor: "#2A8C6F", backgroundColor: "#E3F1EC" },
  fileIcon: { width: 42, height: 46, borderRadius: 10, backgroundColor: "#E3F1EC", alignItems: "center", justifyContent: "center" },
  fileIconText: { color: "#2A8C6F", fontSize: 10, fontWeight: "800" },
  documentInfo: { flex: 1, gap: 5, minWidth: 0 },
  chevron: { fontSize: 25, color: "#9AA19B" },
  chatHead: { gap: 9, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: "#E2E5E1" },
  chatActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 7 },
  deleteChip: { paddingHorizontal: 12, paddingVertical: 8, backgroundColor: "#F8E8E4", borderRadius: 9 },
  deleteChipText: { color: "#B3402F", fontSize: 12, fontWeight: "700" },
  modalBackdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 10, backgroundColor: "rgba(20,25,23,.48)", justifyContent: "center", padding: 16 },
  previewCard: { maxHeight: "86%", backgroundColor: "#fff", borderRadius: 18, padding: 18, gap: 12 },
  previewHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  previewScroll: { maxHeight: 520 },
  previewText: { color: "#252B2E", fontSize: 14, lineHeight: 25, textAlign: "left" },
  renameCard: { backgroundColor: "#fff", borderRadius: 18, padding: 20, gap: 14 },
  renameActions: { flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 10 },
  backLink: { color: "#2A8C6F", fontSize: 12, fontWeight: "600" },
  secondaryButton: { alignSelf: "flex-start", paddingHorizontal: 12, paddingVertical: 8, backgroundColor: "#E3F1EC", borderRadius: 9 },
  secondaryText: { color: "#1E6B55", fontSize: 12, fontWeight: "600" },
  messageScroll: { flex: 1 },
  messageList: { gap: 12, paddingVertical: 16 },
  emptyChat: { alignItems: "center", paddingVertical: 50, gap: 8 },
  message: { borderRadius: 14, padding: 13, gap: 7, maxWidth: "96%" },
  userMessage: { alignSelf: "flex-start", backgroundColor: "#E8EBE7" },
  assistantMessage: { alignSelf: "stretch", backgroundColor: "#fff", borderWidth: 1, borderColor: "#E2E5E1" },
  messageRole: { color: "#2A8C6F", fontSize: 10, fontWeight: "700" },
  messageText: { color: "#252B2E", fontSize: 14, lineHeight: 24 },
  citation: { borderTopWidth: 1, borderTopColor: "#E2E5E1", paddingTop: 8, marginTop: 4, gap: 4 },
  citationTitle: { color: "#2A8C6F", fontSize: 11, fontWeight: "700" },
  citationText: { color: "#69727A", fontSize: 11, lineHeight: 18 },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 8, backgroundColor: "#fff", borderWidth: 1, borderColor: "#CDD2CD", borderRadius: 15, padding: 7, marginBottom: 8 },
  composerInput: { flex: 1, maxHeight: 110, minHeight: 42, color: "#171B1E", paddingHorizontal: 8, paddingVertical: 9, fontSize: 14, textAlignVertical: "center" },
  sendButton: { width: 42, height: 42, borderRadius: 12, backgroundColor: "#171B1E", alignItems: "center", justifyContent: "center" },
  sendText: { color: "#fff", fontSize: 22, fontWeight: "700" },
  accountCard: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#E2E5E1", borderRadius: 18, padding: 20, gap: 10, alignSelf: "stretch" },
  accountName: { color: "#171B1E", fontSize: 18, fontWeight: "700", marginTop: 14 },
  divider: { height: 1, backgroundColor: "#E2E5E1", marginVertical: 12 },
  dangerButton: { minHeight: 46, borderRadius: 12, backgroundColor: "#F8E8E4", alignItems: "center", justifyContent: "center", marginTop: 18 },
  dangerText: { color: "#B3402F", fontWeight: "700", fontSize: 13 },
  successText: { color: "#1E6B55", fontSize: 12, lineHeight: 20, backgroundColor: "#E3F1EC", borderRadius: 9, padding: 10 },
  tabBar: { flexDirection: "row", justifyContent: "space-around", backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: "#E2E5E1", paddingTop: 8, paddingBottom: Platform.OS === "ios" ? 24 : 10 },
  tabItem: { minWidth: 82, minHeight: 48, alignItems: "center", justifyContent: "center", gap: 3 },
  tabIcon: { color: "#89918A", fontSize: 18 },
  tabLabel: { color: "#89918A", fontSize: 10 },
  tabActive: { color: "#2A8C6F", fontWeight: "700" },
  error: { color: "#B3402F", fontSize: 12, lineHeight: 19 },
  errorBanner: { backgroundColor: "#F8E8E4", padding: 10, marginHorizontal: 14, marginTop: 8, borderRadius: 10 }
});
