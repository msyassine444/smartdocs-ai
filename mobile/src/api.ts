import * as SecureStore from "expo-secure-store";

declare const process: { env?: { EXPO_PUBLIC_API_URL?: string } };

export const API_BASE =
  process.env?.EXPO_PUBLIC_API_URL?.replace(/\/$/, "") ||
  "https://smartdocs-ai-0e2ab.containers.snapdeploy.app/api";

const TOKEN_KEY = "smartdocs_session";

export async function getToken() {
  return SecureStore.getItemAsync(TOKEN_KEY);
}

export async function saveToken(token: string) {
  return SecureStore.setItemAsync(TOKEN_KEY, token);
}

export async function clearToken() {
  return SecureStore.deleteItemAsync(TOKEN_KEY);
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await getToken();
  const headers = new Headers(options.headers || {});
  headers.set("Accept-Language", "ar");
  headers.set("X-Client-Type", "native");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (options.body && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.message || `Request failed (${response.status})`);
  }
  return payload as T;
}

export type SmartDocument = {
  _id: string;
  originalName: string;
  fileSize?: number;
  pageCount?: number;
  wordCount?: number;
  fileType?: string;
  createdAt?: string;
};

export type ChatMessage = {
  _id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Array<{ pageStart: number; pageEnd?: number; excerpt: string }>;
};

export async function askDocument(documentId: string, question: string, mode: "ask" | "summarize" = "ask") {
  const token = await getToken();
  const response = await fetch(`${API_BASE}/documents/${documentId}/ask`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": token ? `Bearer ${token}` : "",
      "Accept-Language": "ar",
      "X-Client-Type": "native"
    },
    body: JSON.stringify({ question, mode })
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload?.message || "تعذّر تنفيذ الطلب.");
  }

  // The API streams Server-Sent Events. Read the completed stream and decode its
  // token events so this first native client works without a browser EventSource.
  const raw = await response.text();
  let answer = "";
  let citations: ChatMessage["citations"] = [];
  for (const block of raw.split(/\r?\n\r?\n/)) {
    const event = block.match(/^event:\s*(.+)$/m)?.[1]?.trim();
    const dataText = block.split(/\r?\n/).filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim()).join("\n");
    if (!dataText) continue;
    try {
      const data = JSON.parse(dataText);
      if (event === "token" && typeof data.content === "string") answer += data.content;
      if (event === "done") {
        const messages = data.messages || [];
        const finalMessage = [...messages].reverse().find((item: ChatMessage) => item.role === "assistant");
        if (finalMessage?.content) answer = finalMessage.content;
        citations = finalMessage?.citations || [];
      }
      if (event === "error") throw new Error(data.message || "حدث خطأ أثناء التوليد.");
    } catch (error) {
      if (error instanceof Error && error.message !== "Unexpected end of JSON input") throw error;
    }
  }
  if (!answer.trim()) throw new Error("لم تصل إجابة من الخادم. حاول مرة أخرى.");
  return { content: answer, citations };
}
