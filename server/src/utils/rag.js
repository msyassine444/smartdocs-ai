import { cosineSimilarity } from "./embeddings.js";

const ARABIC_DIACRITICS_RE = /[\u064B-\u065F\u0670\u0640]/g;
const ARABIC_INDIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const EASTERN_INDIC_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_LETTER_RE = /^[\u0621-\u064A]+$/;

const STOP_WORDS = new Set([
  "من", "في", "على", "إلى", "الى", "عن", "مع", "هذا", "هذه", "ذلك", "تلك",
  "التي", "الذي", "الذين", "ما", "ماذا", "كيف", "لماذا", "أين", "اين", "متى",
  "هل", "هو", "هي", "هم", "كان", "كانت", "يكون", "أن", "ان", "إن", "او", "أو",
  "ثم", "كل", "بين", "عند", "بعد", "قبل", "حول", "خلال", "ضد", "نحو",
  "ايش", "وش", "شو", "ليش", "فين", "وين", "كم", "قد", "لقد", "تم", "يتم",
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
  "what", "when", "where", "which", "who", "how", "why", "into", "about"
]);

export function normalizeDigits(text) {
  if (typeof text !== "string") return "";
  return text.replace(/[٠-٩۰-۹]/g, (ch) => {
    const idxA = ARABIC_INDIC_DIGITS.indexOf(ch);
    if (idxA >= 0) return String(idxA);
    const idxE = EASTERN_INDIC_DIGITS.indexOf(ch);
    return idxE >= 0 ? String(idxE) : ch;
  });
}

/**
 * Normalize Arabic and English text into searchable base tokens.
 */
export function normalizeTokens(text) {
  if (typeof text !== "string" || !text.trim()) return [];
  const normalized = normalizeDigits(text)
    .toLowerCase()
    .replace(ARABIC_DIACRITICS_RE, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[^\p{L}\p{N}\s]/gu, " ");

  return normalized
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

function stripLightArabicPrefixes(token) {
  const variants = new Set([token]);
  if (!ARABIC_LETTER_RE.test(token)) return variants;

  const prefixes = ["وال", "بال", "كال", "فال", "لل", "ال"];
  for (const p of prefixes) {
    if (token.startsWith(p) && token.length - p.length >= 3) {
      variants.add(token.slice(p.length));
    }
  }

  for (const ch of ["و", "ف", "ب", "ل", "ك"]) {
    if (token.startsWith(ch) && token.length >= 4) {
      const rest = token.slice(1);
      variants.add(rest);
      if (rest.startsWith("ال") && rest.length >= 5) {
        variants.add(rest.slice(2));
      }
    }
  }

  return variants;
}

/**
 * Expanded tokens for hybrid BM25 matching across Arabic dialects, prefixes, and digits.
 */
export function expandSearchTokens(text) {
  const base = normalizeTokens(text);
  const expanded = [];
  for (const tok of base) {
    for (const v of stripLightArabicPrefixes(tok)) {
      if (!STOP_WORDS.has(v)) expanded.push(v);
    }
  }
  return expanded;
}

/**
 * Split document text into overlapping chunks along natural boundaries.
 */
export function splitIntoChunks(text, chunkSize = 1800, overlap = 250) {
  const clean = (text || "").trim();
  if (!clean) return [];
  if (clean.length <= chunkSize) {
    return [{ index: 0, start: 0, end: clean.length, text: clean }];
  }

  const chunks = [];
  let start = 0;
  let index = 0;

  while (start < clean.length) {
    let end = Math.min(start + chunkSize, clean.length);

    if (end < clean.length) {
      const windowStart = Math.max(start + Math.floor(chunkSize * 0.6), start);
      const slice = clean.slice(windowStart, end);
      const breakOffset = Math.max(
        slice.lastIndexOf("\n\n"),
        slice.lastIndexOf("\n"),
        slice.lastIndexOf(". "),
        slice.lastIndexOf("؟ "),
        slice.lastIndexOf(" ")
      );
      if (breakOffset > 0) {
        end = windowStart + breakOffset + 1;
      }
    }

    const chunkText = clean.slice(start, end).trim();
    if (chunkText) {
      chunks.push({ index, start, end, text: chunkText });
      index += 1;
    }

    if (end >= clean.length) break;
    const nextStart = Math.max(end - overlap, start + 1);
    start = nextStart;
  }

  return chunks;
}

/**
 * Build page-aware chunks (`pageStart`, `pageEnd`) so citations always reference verified pages.
 */
export function buildDocumentChunks({ pages, text, chunkSize = 1400, overlap = 200 }) {
  if (Array.isArray(pages) && pages.length > 0) {
    const validPages = pages
      .filter((p) => p && typeof p.text === "string" && p.text.trim())
      .map((p) => ({ pageNumber: Number(p.pageNumber) || 1, text: p.text.trim() }));

    if (validPages.length > 0) {
      const chunks = [];
      let index = 0;

      for (const page of validPages) {
        const parts = splitIntoChunks(page.text, chunkSize, overlap);
        for (const part of parts) {
          chunks.push({
            index,
            pageStart: page.pageNumber,
            pageEnd: page.pageNumber,
            text: part.text
          });
          index += 1;
        }
      }
      if (chunks.length > 0) return chunks;
    }
  }

  return splitIntoChunks(text, chunkSize, overlap).map((c) => ({
    index: c.index,
    pageStart: null,
    pageEnd: null,
    text: c.text
  }));
}

export function formatChunkWithPageLabel(chunk) {
  if (chunk.pageStart && chunk.pageEnd) {
    const label =
      chunk.pageStart === chunk.pageEnd
        ? `[صفحة ${chunk.pageStart} | Page ${chunk.pageStart}]`
        : `[صفحات ${chunk.pageStart}-${chunk.pageEnd} | Pages ${chunk.pageStart}-${chunk.pageEnd}]`;
    return `${label}\n${chunk.text}`;
  }
  return chunk.text;
}

function buildExcerpt(text, maxLen = 220) {
  const compact = String(text || "").replace(/\s+/g, " ").trim();
  if (compact.length <= maxLen) return compact;
  return `${compact.slice(0, maxLen).trim()}…`;
}

function scoreChunksBm25(chunks, question) {
  const queryTokens = expandSearchTokens(question);
  const uniqueQueryTokens = Array.from(new Set(queryTokens));
  const cleanQuery = normalizeTokens(question).join(" ");
  const numericTokens = Array.from(
    new Set((normalizeDigits(question).match(/\d{2,}/g) || []))
  );

  if (!uniqueQueryTokens.length && !numericTokens.length) {
    return chunks.map((c, i) => ({ chunk: c, score: i === 0 ? 0.15 : 0 }));
  }

  const chunkTokenLists = chunks.map((c) => expandSearchTokens(c.text));
  const avgLen =
    chunkTokenLists.reduce((sum, list) => sum + list.length, 0) / Math.max(1, chunkTokenLists.length) || 1;

  const docFreq = new Map();
  for (const token of uniqueQueryTokens) {
    let df = 0;
    for (const tokens of chunkTokenLists) {
      if (tokens.includes(token)) df += 1;
    }
    docFreq.set(token, df);
  }

  const totalChunks = chunks.length;
  const k1 = 1.5;
  const b = 0.75;

  return chunks.map((chunk, i) => {
    const tokens = chunkTokenLists[i];
    const docLen = tokens.length || 1;
    const counts = new Map();
    for (const t of tokens) {
      counts.set(t, (counts.get(t) || 0) + 1);
    }

    let score = 0;
    for (const qToken of uniqueQueryTokens) {
      const tf = counts.get(qToken) || 0;
      if (tf > 0) {
        const df = docFreq.get(qToken) || 1;
        const idf = Math.log(1 + (totalChunks - df + 0.5) / (df + 0.5));
        const bm25Tf = (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (docLen / avgLen)));
        score += bm25Tf * idf;
      }
    }

    // Boost exact number/year/ID matches after normalizing Arabic-Indic digits.
    const normalizedChunk = normalizeDigits(chunk.text);
    for (const num of numericTokens) {
      if (normalizedChunk.includes(num)) score += 2.5;
    }

    if (cleanQuery && tokens.join(" ").includes(cleanQuery)) {
      score += 3;
    }

    if (i === 0) score += 0.15;
    return { chunk, score };
  });
}

function sampleChunksForSummary(chunks, maxChars) {
  if (!chunks.length) return { chosen: [], context: "", coverage: 100 };

  const separator = "\n\n[...]\n\n";
  const maxSlots = Math.max(1, Math.floor(maxChars / 1450));
  const priorityIndices = [0];

  if (chunks.length > 1 && maxSlots >= 2) {
    priorityIndices.push(chunks.length - 1);
  }

  if (chunks.length > 2 && maxSlots > 2) {
    const middleSlots = maxSlots - 2;
    for (let s = 1; s <= middleSlots; s += 1) {
      const idx = Math.round((s * (chunks.length - 1)) / (middleSlots + 1));
      if (!priorityIndices.includes(idx)) {
        priorityIndices.push(idx);
      }
    }
  }

  const chosen = [];
  let usedChars = 0;
  for (const idx of priorityIndices) {
    const chunk = chunks[idx];
    const formatted = formatChunkWithPageLabel(chunk);
    const addition = formatted.length + (chosen.length ? separator.length : 0);
    if (usedChars + addition > maxChars) {
      if (!chosen.length) {
        chosen.push({ ...chunk, formatted: formatted.slice(0, maxChars) });
      }
      continue;
    }
    chosen.push({ ...chunk, formatted });
    usedChars += addition;
  }

  chosen.sort((a, b) => a.index - b.index);
  const totalRawLen = chunks.reduce((sum, c) => sum + c.text.length, 0) || 1;
  const selectedRawLen = chosen.reduce((sum, c) => sum + c.text.length, 0);
  const coverage = Math.max(1, Math.min(99, Math.round((selectedRawLen / totalRawLen) * 100)));

  return {
    chosen,
    context: chosen.map((c) => c.formatted).join(separator),
    coverage
  };
}

/**
 * Legacy helper preserved for backward compatibility with existing callers/tests.
 */
export function selectRelevantContext(docText, question, mode = "ask", maxChars = 12000) {
  const clean = (docText || "").trim();
  const budget = Math.max(1000, Number(maxChars) || 12000);

  if (!clean) {
    return { context: "", coverage: 100, truncated: false };
  }

  if (clean.length <= budget) {
    return { context: clean, coverage: 100, truncated: false };
  }

  const chunks = buildDocumentChunks({ pages: null, text: clean, chunkSize: 1600, overlap: 200 });
  const res = selectRelevantContextHybrid({
    doc: { text: clean, chunks },
    question,
    mode,
    maxChars: budget
  });

  return {
    context: res.context,
    coverage: res.coverage,
    truncated: res.truncated
  };
}

/**
 * Hybrid Vector (gemini-embedding-001) + BM25 Arabic-aware context selector with verified page citations.
 */
export function selectRelevantContextHybrid({
  doc,
  question,
  mode = "ask",
  maxChars = 24000,
  queryEmbedding = null
}) {
  const clean = (doc?.text || "").trim();
  const budget = Math.max(1000, Number(maxChars) || 24000);

  if (!clean) {
    return {
      context: "",
      coverage: 100,
      truncated: false,
      retrievedChunks: [],
      retrievalMethod: "empty"
    };
  }

  const chunks =
    Array.isArray(doc?.chunks) && doc.chunks.length > 0
      ? doc.chunks
      : buildDocumentChunks({ pages: doc?.pages, text: clean, chunkSize: 1400, overlap: 200 });

  const totalFormatted = chunks.map(formatChunkWithPageLabel).join("\n\n");
  const bm25Scored = scoreChunksBm25(chunks, question);

  const hasEmbeddings =
    Array.isArray(queryEmbedding) &&
    queryEmbedding.length > 0 &&
    chunks.some((c) => Array.isArray(c.embedding) && c.embedding.length === queryEmbedding.length);

  const maxBm25 = Math.max(...bm25Scored.map((s) => s.score), 0.0001);
  const scored = bm25Scored.map((item) => {
    const vecScore =
      hasEmbeddings && Array.isArray(item.chunk.embedding)
        ? Math.max(0, cosineSimilarity(queryEmbedding, item.chunk.embedding))
        : 0;
    const normBm25 = item.score / maxBm25;
    const combined = hasEmbeddings ? 0.6 * vecScore + 0.4 * normBm25 : item.score;
    return { chunk: item.chunk, score: combined, bm25: item.score, vec: vecScore };
  });

  // Entire document fits within context budget: still rank chunks to surface accurate top citations.
  if (totalFormatted.length <= budget) {
    const topForCitations = [...scored]
      .sort((a, b) => b.score - a.score || a.chunk.index - b.chunk.index)
      .slice(0, 5)
      .map(({ chunk }) => ({
        index: chunk.index,
        pageStart: chunk.pageStart ?? null,
        pageEnd: chunk.pageEnd ?? null,
        excerpt: buildExcerpt(chunk.text)
      }));

    return {
      context: totalFormatted,
      coverage: 100,
      truncated: false,
      retrievedChunks: topForCitations,
      retrievalMethod: hasEmbeddings ? "hybrid-full" : "full"
    };
  }

  if (mode === "summarize") {
    const sampled = sampleChunksForSummary(chunks, budget);
    return {
      context: sampled.context,
      coverage: sampled.coverage,
      truncated: true,
      retrievedChunks: sampled.chosen.map((c) => ({
        index: c.index,
        pageStart: c.pageStart ?? null,
        pageEnd: c.pageEnd ?? null,
        excerpt: buildExcerpt(c.text)
      })),
      retrievalMethod: "summary-sample"
    };
  }

  const ranked = [...scored].sort((a, b) => b.score - a.score || a.chunk.index - b.chunk.index);
  if (!hasEmbeddings && ranked[0]?.bm25 <= 0.15) {
    const sampled = sampleChunksForSummary(chunks, budget);
    return {
      context: sampled.context,
      coverage: sampled.coverage,
      truncated: true,
      retrievedChunks: sampled.chosen.map((c) => ({
        index: c.index,
        pageStart: c.pageStart ?? null,
        pageEnd: c.pageEnd ?? null,
        excerpt: buildExcerpt(c.text)
      })),
      retrievalMethod: "bm25-fallback-sample"
    };
  }

  const separator = "\n\n[...]\n\n";
  const selected = [];
  let usedChars = 0;

  for (const item of ranked) {
    const formatted = formatChunkWithPageLabel(item.chunk);
    const addition = formatted.length + (selected.length ? separator.length : 0);
    if (usedChars + addition <= budget) {
      selected.push({ ...item, formatted });
      usedChars += addition;
    }
  }

  if (!selected.length) {
    const first = formatChunkWithPageLabel(ranked[0].chunk).slice(0, budget);
    const coverage = Math.max(1, Math.min(99, Math.round((first.length / clean.length) * 100)));
    return {
      context: first,
      coverage,
      truncated: true,
      retrievedChunks: [
        {
          index: ranked[0].chunk.index,
          pageStart: ranked[0].chunk.pageStart ?? null,
          pageEnd: ranked[0].chunk.pageEnd ?? null,
          excerpt: buildExcerpt(ranked[0].chunk.text)
        }
      ],
      retrievalMethod: hasEmbeddings ? "hybrid" : "bm25"
    };
  }

  selected.sort((a, b) => a.chunk.index - b.chunk.index);
  const rawSelectedLen = selected.reduce((sum, s) => sum + s.chunk.text.length, 0);
  const coverage = Math.max(1, Math.min(99, Math.round((rawSelectedLen / clean.length) * 100)));

  return {
    context: selected.map((s) => s.formatted).join(separator),
    coverage,
    truncated: true,
    retrievedChunks: selected.map((s) => ({
      index: s.chunk.index,
      pageStart: s.chunk.pageStart ?? null,
      pageEnd: s.chunk.pageEnd ?? null,
      excerpt: buildExcerpt(s.chunk.text)
    })),
    retrievalMethod: hasEmbeddings ? "hybrid" : "bm25"
  };
}
