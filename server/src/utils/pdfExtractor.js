import { getDocument, VerbosityLevel } from "pdfjs-dist/legacy/build/pdf.mjs";
import { PDFDocument } from "pdf-lib";
import mammoth from "mammoth";
import { isConfiguredValue } from "./env.js";

const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const ARABIC_WORD_RE = /[\u0621-\u064A]{2,}/g;
const BIDI_CONTROL_RE = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const BROKEN_CHAR_RE = /[\uFFFD\uE000-\uF8FF]/;
const SPACED_ARABIC_RE = /(?:^|\s)[\u0621-\u064A](?:\s+[\u0621-\u064A]){3,}(?=\s|$)/;

const BRACKET_MIRROR = {
  "(": ")",
  ")": "(",
  "[": "]",
  "]": "[",
  "{": "}",
  "}": "{",
  "<": ">",
  ">": "<",
  "«": "»",
  "»": "«"
};

const REVERSED_COMMON_WORDS = new Set([
  "يف", "نم", "ىلع", "ىلإ", "ىلا", "نع", "عم", "اذه", "يتلا", "يذلا",
  "نيذلا", "نأ", "نإ", "وأ", "لك", "نيب", "دعب", "لبق", "دنع", "دقع",
  "فرط", "مقر", "خيرات", "كلام", "رجؤم", "يرتك", "رارق", "ةلود", "ةمكحم"
]);

const LOGICAL_COMMON_WORDS = new Set([
  "في", "من", "على", "إلى", "الى", "عن", "مع", "هذا", "هذه", "التي",
  "الذي", "الذين", "أن", "إن", "أو", "كل", "بين", "بعد", "قبل", "عند",
  "عقد", "طرف", "رقم", "تاريخ", "مالك", "مؤجر", "مكتري", "قرار", "دولة",
  "محكمة", "الطرف", "الأول", "الثاني", "بموجب", "حسب", "وفق", "للسيد", "السيد",
  "كراء", "إيجار", "ايجار", "الشقة", "المحل", "العنوان", "البطاقة", "الوطنية"
]);

const LEGITIMATE_LA_ENDINGS = new Set([
  "مثلا", "أهلا", "سهلا", "كلا", "حالا", "أولا", "بدلا", "فعلا", "أصلا",
  "قليلا", "طويلا", "كاملا", "مستقبلا", "ليلا", "فضلا", "عاجلا", "آجلا",
  "إلا", "هلا", "ألا", "لئلا", "كيلا", "أعلاه", "محلا", "عملا", "أملا",
  "فصلا", "أجلا", "دخولا", "وصولا", "قبولا", "طولا", "شغلا", "بديلا",
  "دليلا", "تفصيلا", "تعديلا", "تسجيلا", "تحويلا", "تمويلا", "معدلا"
]);

export function normalizeExtractedText(text) {
  if (typeof text !== "string") return "";
  return text
    .replace(/\u0000/g, "")
    .normalize("NFKC")
    .replace(BIDI_CONTROL_RE, "")
    .replace(/\u0640+/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function reverseVisualArabicLine(line) {
  if (!line || !ARABIC_CHAR_RE.test(line)) return line;

  const reversed = [...line]
    .reverse()
    .map((ch) => BRACKET_MIRROR[ch] || ch)
    .join("");

  return reversed.replace(/[A-Za-z0-9]+(?:[.,:/_-][A-Za-z0-9]+)*/g, (token) =>
    [...token].reverse().join("")
  );
}

function stripDiacritics(word) {
  return word.replace(/[\u064B-\u065F\u0670]/g, "");
}

function scoreArabicOrder(words) {
  let revScore = 0;
  let logScore = 0;
  let invalidStart = 0;
  let reversedLa = 0;
  let logicalAl = 0;
  let knownHits = 0;

  for (const raw of words) {
    const w = stripDiacritics(raw);
    if (w.length < 2) continue;

    if (w.startsWith("ة") || w.startsWith("ى")) {
      invalidStart += 1;
      revScore += 3;
    }
    if (w.startsWith("ال") && w.length >= 4) {
      logicalAl += 1;
      logScore += 2;
    }
    if (w.endsWith("لا") && w.length >= 4 && !LEGITIMATE_LA_ENDINGS.has(w)) {
      reversedLa += 1;
      revScore += 2;
    }
    if (REVERSED_COMMON_WORDS.has(w)) {
      revScore += 2;
    }
    if (LOGICAL_COMMON_WORDS.has(w)) {
      knownHits += 1;
      logScore += 2;
    }
  }

  return { revScore, logScore, invalidStart, reversedLa, logicalAl, knownHits };
}

export function isVisualOrderArabic(text) {
  const words = (text || "").match(ARABIC_WORD_RE) || [];
  if (words.length < 2) return false;
  const { revScore, logScore } = scoreArabicOrder(words);
  return revScore > logScore && revScore >= 2;
}

export function fixVisualOrderArabic(text) {
  const clean = normalizeExtractedText(text);
  if (!clean || !isVisualOrderArabic(clean)) return clean;

  return clean
    .split("\n")
    .map((line) => (ARABIC_CHAR_RE.test(line) ? reverseVisualArabicLine(line) : line))
    .join("\n");
}

export function assessTextQuality(text) {
  const clean = (text || "").trim();
  if (clean.length < 20) {
    return { isCorrupted: true, reason: "too_short" };
  }
  if (BROKEN_CHAR_RE.test(clean)) {
    return { isCorrupted: true, reason: "broken_unicode" };
  }
  if (SPACED_ARABIC_RE.test(clean)) {
    return { isCorrupted: true, reason: "spaced_glyphs" };
  }

  const arabicWords = clean.match(ARABIC_WORD_RE) || [];
  if (arabicWords.length >= 3) {
    const docStats = scoreArabicOrder(arabicWords);

    if (
      docStats.invalidStart >= 1 ||
      (docStats.reversedLa > docStats.logicalAl && docStats.reversedLa >= 2)
    ) {
      return { isCorrupted: true, reason: "reversed_or_garbled_arabic" };
    }

    if (arabicWords.length >= 25 && docStats.knownHits / arabicWords.length < 0.03) {
      return { isCorrupted: true, reason: "garbled_cmap" };
    }

    for (const line of clean.split("\n")) {
      const lineWords = line.match(ARABIC_WORD_RE) || [];
      if (lineWords.length < 2) continue;
      const lineStats = scoreArabicOrder(lineWords);
      if (lineStats.revScore > lineStats.logScore && lineStats.revScore >= 3) {
        return { isCorrupted: true, reason: "mixed_reversed_line" };
      }
    }
  }

  return { isCorrupted: false, reason: "ok" };
}

function groupPageItemsIntoLines(items) {
  if (!Array.isArray(items) || !items.length) return [];

  const lines = [];
  const yTolerance = 3;

  for (const item of items) {
    const str = typeof item.str === "string" ? item.str : "";
    if (!str) continue;

    const tx = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
    const x = Number(tx[4]) || 0;
    const y = Number(tx[5]) || 0;
    const width = Number(item.width) || 0;

    let line = lines.find((l) => Math.abs(l.y - y) <= yTolerance);
    if (!line) {
      line = { y, items: [] };
      lines.push(line);
    }

    line.items.push({ x, width, str });
  }

  lines.sort((a, b) => b.y - a.y);
  return lines;
}

function joinLineItems(items, rtlOrder) {
  if (!items.length) return "";
  const sorted = [...items].sort((a, b) => (rtlOrder ? b.x - a.x : a.x - b.x));

  let out = "";
  let prev = null;
  for (const cur of sorted) {
    if (prev && out && !out.endsWith(" ") && !cur.str.startsWith(" ")) {
      const gap = rtlOrder
        ? prev.x - (cur.x + cur.width)
        : cur.x - (prev.x + prev.width);
      if (gap > 2.5) {
        out += " ";
      }
    }
    out += cur.str;
    prev = cur;
  }
  return out.trim();
}

export async function extractTextLocally(buffer, timeoutMs = 20000) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("PDF parse timeout")), timeoutMs);
  });

  const parsePromise = (async () => {
    const loadingTask = getDocument({
      data: new Uint8Array(buffer),
      verbosity: VerbosityLevel.ERRORS,
      useSystemFonts: true,
      disableFontFace: true
    });

    const doc = await loadingTask.promise;
    try {
      const pageCount = doc.numPages || 1;
      const pageLinesList = [];

      for (let i = 1; i <= pageCount; i += 1) {
        const page = await doc.getPage(i);
        const textContent = await page.getTextContent();
        pageLinesList.push(groupPageItemsIntoLines(textContent.items));
      }

      const visualPages = pageLinesList.map((lines, idx) => ({
        pageNumber: idx + 1,
        text: normalizeExtractedText(
          lines.map((line) => joinLineItems(line.items, false)).filter(Boolean).join("\n")
        )
      }));

      const visualRaw = visualPages.map((p) => p.text).filter(Boolean).join("\n\n");
      if (isVisualOrderArabic(visualRaw)) {
        const fixedPages = visualPages
          .map((p) => ({
            pageNumber: p.pageNumber,
            text: p.text
              .split("\n")
              .map((line) => (ARABIC_CHAR_RE.test(line) ? reverseVisualArabicLine(line) : line))
              .join("\n")
              .trim()
          }))
          .filter((p) => p.text);
        return {
          text: fixedPages.map((p) => p.text).join("\n\n"),
          pageCount,
          pages: fixedPages
        };
      }

      const logicalPages = pageLinesList
        .map((lines, idx) => ({
          pageNumber: idx + 1,
          text: normalizeExtractedText(
            lines
              .map((line) => {
                const sample = line.items.map((it) => it.str).join("");
                const isRtl = ARABIC_CHAR_RE.test(sample);
                return joinLineItems(line.items, isRtl);
              })
              .filter(Boolean)
              .join("\n")
          )
        }))
        .filter((p) => p.text);

      return {
        text: logicalPages.map((p) => p.text).join("\n\n"),
        pageCount,
        pages: logicalPages
      };
    } finally {
      if (typeof doc.destroy === "function") {
        await doc.destroy();
      } else {
        if (typeof doc.cleanup === "function") await doc.cleanup();
        if (typeof loadingTask.destroy === "function") await loadingTask.destroy();
      }
    }
  })();

  return Promise.race([parsePromise, timeoutPromise]).finally(() => clearTimeout(timer));
}

export function isGeminiNativeConfigured() {
  const key = process.env.OPENAI_API_KEY || "";
  const base = process.env.OPENAI_BASE_URL || "";
  return isConfiguredValue(key) && base.includes("generativelanguage.googleapis.com");
}

async function callGeminiInlineOcr(buffer, mimeType, prompt) {
  const apiKey = process.env.OPENAI_API_KEY;
  const model = process.env.OPENAI_MODEL || "gemini-3.5-flash-lite";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 55000);

  try {
    const response = await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType,
                  data: buffer.toString("base64")
                }
              }
            ]
          }
        ],
        generationConfig: {
          temperature: 0
        }
      })
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      throw new Error(`Gemini OCR failed (${response.status}): ${errText.slice(0, 200)}`);
    }

    const data = await response.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const extracted = parts.map((p) => p.text || "").join("\n").trim();
    return normalizeExtractedText(extracted);
  } finally {
    clearTimeout(timer);
  }
}

function parseTaggedPages(rawText, pageOffset = 0, expectedPages = 1) {
  const clean = normalizeExtractedText(rawText);
  if (!clean) return { text: "", pages: [] };

  const markerRe = /^\s*\[\[PAGE\s+(\d+)\]\]\s*$/gim;
  const matches = [...clean.matchAll(markerRe)];
  if (!matches.length) {
    return {
      text: clean,
      pages: expectedPages === 1 ? [{ pageNumber: pageOffset + 1, text: clean }] : []
    };
  }

  const pages = [];
  for (let i = 0; i < matches.length; i += 1) {
    const startIdx = matches[i].index + matches[i][0].length;
    const endIdx = i + 1 < matches.length ? matches[i + 1].index : clean.length;
    const localNum = Number(matches[i][1]);
    const body = clean.slice(startIdx, endIdx).trim();
    if (!body) continue;
    const pageNumber =
      Number.isFinite(localNum) && localNum >= 1 && localNum <= Math.max(1, expectedPages)
        ? pageOffset + localNum
        : pageOffset + i + 1;
    pages.push({ pageNumber, text: body });
  }

  const combined = pages.map((p) => p.text).join("\n\n").trim();
  return {
    text: combined || clean.replace(markerRe, "").trim(),
    pages
  };
}

export async function extractTextWithGemini(buffer, { pageOffset = 0, expectedPages = 1 } = {}) {
  const prompt = [
    "Extract and transcribe ALL text from this PDF document verbatim in exact natural reading order.",
    "Preserve headings, numbers, dates, full personal names, ID numbers, clauses, and tables accurately.",
    "Prefix the start of each page with a standalone line exactly like [[PAGE 1]], [[PAGE 2]], etc.",
    "If the document is in Arabic, write every Arabic word and name in proper logical right-to-left spelling.",
    "Do NOT summarize, translate, comment, or invent any missing text. Output only the extracted document text."
  ].join(" ");

  const raw = await callGeminiInlineOcr(buffer, "application/pdf", prompt);
  return parseTaggedPages(raw, pageOffset, expectedPages);
}

/**
 * Split large PDFs into page batches (6 pages each) so Gemini OCR handles long scanned documents cleanly.
 */
async function extractBatchedPdfWithGemini(buffer, batchSize = 6) {
  const srcDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();

  if (totalPages <= batchSize) {
    const parsed = await extractTextWithGemini(buffer, { pageOffset: 0, expectedPages: totalPages });
    return { text: parsed.text, pages: parsed.pages, pageCount: totalPages };
  }

  const maxBatchCount = 12; // cap at 72 pages per upload to stay within request latency limits
  const batchTexts = [];
  const allPages = [];
  const limitPages = Math.min(totalPages, batchSize * maxBatchCount);

  for (let start = 0; start < limitPages; start += batchSize) {
    const end = Math.min(start + batchSize, limitPages);
    const subDoc = await PDFDocument.create();
    const indices = Array.from({ length: end - start }, (_, idx) => start + idx);
    const copiedPages = await subDoc.copyPages(srcDoc, indices);
    for (const p of copiedPages) subDoc.addPage(p);

    const subBytes = await subDoc.save();
    const parsed = await extractTextWithGemini(Buffer.from(subBytes), {
      pageOffset: start,
      expectedPages: end - start
    });
    if (parsed.text) batchTexts.push(parsed.text);
    if (parsed.pages.length) allPages.push(...parsed.pages);
  }

  return {
    text: batchTexts.join("\n\n"),
    pages: allPages,
    pageCount: totalPages
  };
}

export async function extractPdfDocument(buffer, { forceOcr = false } = {}) {
  if (forceOcr && !isGeminiNativeConfigured()) {
    const err = new Error("القراءة البصرية الدقيقة (OCR) تتطلب تفعيل Gemini API في إعدادات الخادم.");
    err.status = 503;
    err.expose = true;
    throw err;
  }

  let local = { text: "", pageCount: 1, pages: [] };
  let localFailed = false;

  try {
    local = await extractTextLocally(buffer);
  } catch (err) {
    localFailed = true;
    console.error("Local pdfjs extraction failed:", err.message);
  }

  const quality = assessTextQuality(local.text);
  const needsGeminiOcr = forceOcr || localFailed || quality.isCorrupted;

  if (needsGeminiOcr && isGeminiNativeConfigured()) {
    try {
      let ocrResult;
      if (local.pageCount > 8) {
        ocrResult = await extractBatchedPdfWithGemini(buffer, 6);
      } else {
        const parsed = await extractTextWithGemini(buffer, {
          pageOffset: 0,
          expectedPages: local.pageCount || 1
        });
        ocrResult = {
          text: parsed.text,
          pages: parsed.pages,
          pageCount: local.pageCount || 1
        };
      }

      if (ocrResult.text.length >= 20) {
        return {
          text: ocrResult.text,
          pages: ocrResult.pages || [],
          pageCount: ocrResult.pageCount || local.pageCount || 1,
          extractionMethod: "gemini-ocr",
          qualityReason: forceOcr ? "forced" : quality.reason
        };
      }
    } catch (err) {
      console.error("Gemini PDF OCR fallback failed:", err.message);
      if (localFailed) throw err;
    }
  }

  if (localFailed) {
    throw new Error("PDF parse failed");
  }

  return {
    text: local.text,
    pages: local.pages || [],
    pageCount: local.pageCount || 1,
    extractionMethod: "pdf-text",
    qualityReason: quality.reason
  };
}

export async function extractImageWithGemini(buffer, mimeType) {
  if (!isGeminiNativeConfigured()) {
    const err = new Error("قراءة الصور تتطلب تفعيل Gemini API في إعدادات الخادم.");
    err.status = 503;
    err.expose = true;
    throw err;
  }

  const prompt = [
    "Transcribe ALL visible text from this document image verbatim in natural reading order.",
    "Preserve names, numbers, dates, headings, and tables accurately without summarizing or inventing anything.",
    "Write Arabic words in proper logical right-to-left spelling."
  ].join(" ");

  return callGeminiInlineOcr(buffer, mimeType, prompt);
}

function splitTextIntoVirtualPages(text, pageChars = 2200) {
  const clean = normalizeExtractedText(text);
  if (!clean) return [];
  if (clean.length <= pageChars) return [{ pageNumber: 1, text: clean }];

  const pages = [];
  let start = 0;
  let pageNumber = 1;
  while (start < clean.length) {
    let end = Math.min(start + pageChars, clean.length);
    if (end < clean.length) {
      const slice = clean.slice(start + Math.floor(pageChars * 0.6), end);
      const breakIdx = Math.max(slice.lastIndexOf("\n\n"), slice.lastIndexOf("\n"), slice.lastIndexOf(". "));
      if (breakIdx > 0) {
        end = start + Math.floor(pageChars * 0.6) + breakIdx + 1;
      }
    }
    const part = clean.slice(start, end).trim();
    if (part) {
      pages.push({ pageNumber, text: part });
      pageNumber += 1;
    }
    start = end;
  }
  return pages;
}

/**
 * Unified text extractor supporting PDF, DOCX, plain text, and images.
 */
export async function extractDocumentContent(buffer, { fileType, mimeType, forceOcr = false }) {
  if (fileType === "pdf") {
    return extractPdfDocument(buffer, { forceOcr });
  }

  if (fileType === "docx") {
    const result = await mammoth.extractRawText({ buffer });
    const text = normalizeExtractedText(result.value || "");
    const pages = splitTextIntoVirtualPages(text);
    return { text, pages, pageCount: Math.max(1, pages.length), extractionMethod: "docx-text" };
  }

  if (fileType === "text") {
    const text = normalizeExtractedText(buffer.toString("utf8"));
    const pages = splitTextIntoVirtualPages(text);
    return { text, pages, pageCount: Math.max(1, pages.length), extractionMethod: "plain-text" };
  }

  if (fileType === "image") {
    const text = await extractImageWithGemini(buffer, mimeType);
    const pages = text ? [{ pageNumber: 1, text }] : [];
    return { text, pages, pageCount: 1, extractionMethod: "image-ocr" };
  }

  throw new Error("Unsupported file type");
}
