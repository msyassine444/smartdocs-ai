import axios from "axios";
import { localizeServerMessage } from "./i18n/translations";

export const API_BASE =
  import.meta.env.VITE_API_URL || "/api";

export const apiClient = axios.create({
  baseURL: API_BASE,
  withCredentials: true
});

export function getCsrfToken() {
  const prefix = "sd_csrf=";
  const item = document.cookie.split("; ").find((cookie) => cookie.startsWith(prefix));
  return item ? decodeURIComponent(item.slice(prefix.length)) : "";
}

apiClient.interceptors.request.use((config) => {
  const method = String(config.method || "get").toLowerCase();
  if (!["get", "head", "options"].includes(method)) {
    const csrfToken = getCsrfToken();
    if (csrfToken) {
      config.headers = config.headers || {};
      config.headers["X-CSRF-Token"] = csrfToken;
    }
  }
  return config;
});

let currentLang = "ar";

export function setApiLanguage(lang) {
  currentLang = lang === "en" ? "en" : "ar";
  apiClient.defaults.headers.common["Accept-Language"] = currentLang;
}

// Authentication is cookie-based. JWTs are never stored in browser-accessible storage.
export function setAuthToken() {
  delete apiClient.defaults.headers.common.Authorization;
}

export function extractErrorMessage(error, lang = currentLang) {
  if (error?.response?.data?.message) {
    return localizeServerMessage(lang, error.response.data.message);
  }
  const status = error?.response?.status;
  if (status >= 500) {
    return lang === "en"
      ? "Cannot reach backend server. Ensure the server is running and try again."
      : "تعذّر الاتصال بالخادم الخلفي. تأكد من تشغيل الخادم (Server) وأعد المحاولة.";
  }
  if (error?.code === "ERR_NETWORK") {
    return lang === "en"
      ? "Network or server connection failed."
      : "تعذّر الاتصال بالشبكة أو الخادم.";
  }
  return localizeServerMessage(lang, error?.message) || (lang === "en" ? "Unexpected error." : "حدث خطأ غير متوقع.");
}

/**
 * Read Server-Sent Events from a fetch Response stream.
 */
export async function readSSEStream(response, onEvent) {
  if (!response.body) {
    throw new Error("المتصفح لا يدعم قراءة البث المباشر.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  function processBlock(block) {
    if (!block.trim()) return;

    let event = "message";
    const dataLines = [];

    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) {
        event = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (!dataLines.length) return;

    const rawData = dataLines.join("\n");
    let data;
    try {
      data = JSON.parse(rawData);
    } catch {
      data = { content: rawData };
    }

    onEvent(event, data);
  }

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

      let boundary;
      while ((boundary = buffer.indexOf("\n\n")) !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        processBlock(block);
      }
    }

    buffer += decoder.decode().replace(/\r\n/g, "\n");
    if (buffer.trim()) {
      processBlock(buffer);
    }
  } finally {
    reader.releaseLock();
  }
}
