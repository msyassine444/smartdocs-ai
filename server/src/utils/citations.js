import { expandSearchTokens } from "./rag.js";

const PAGE_CITE_RE = /(?:\[|\b)(?:صفحة|صفحات|page|pages|p\.?)\s*(\d+)(?:\s*[-–]\s*(\d+))?\]?/gi;
const INSUFFICIENT_RE =
  /(لا يحتوي المستند|لا يوفر المستند|لا توفر المستندات|غير مذكور|لا توجد معلومات كافية|لم يُذكر|not provide|does not contain|not mentioned in the document|insufficient information)/i;

/**
 * Extract verified citations ONLY from page ranges present in `retrievedChunks`.
 * Never returns unverified or hallucinated page numbers.
 */
export function extractVerifiedCitations({ answer, retrievedChunks }) {
  if (!Array.isArray(retrievedChunks) || retrievedChunks.length === 0) {
    return [];
  }

  const answerText = String(answer || "").trim();
  if (INSUFFICIENT_RE.test(answerText) && answerText.length < 180) {
    return [];
  }

  const verifiedChunks = retrievedChunks.filter(
    (c) => Number.isInteger(c?.pageStart) && c.pageStart >= 1 && c.excerpt
  );
  if (!verifiedChunks.length) return [];

  const citedPageNumbers = new Set();
  for (const match of String(answer || "").matchAll(PAGE_CITE_RE)) {
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    if (!Number.isInteger(start) || start < 1) continue;
    const boundedEnd = Number.isInteger(end) && end >= start && end - start <= 10 ? end : start;
    for (let p = start; p <= boundedEnd; p += 1) {
      citedPageNumbers.add(p);
    }
  }

  const chosen = [];
  const seenKeys = new Set();

  const pushChunk = (chunk) => {
    const key = `${chunk.pageStart}-${chunk.pageEnd || chunk.pageStart}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    chosen.push({
      pageStart: chunk.pageStart,
      pageEnd: chunk.pageEnd || chunk.pageStart,
      excerpt: chunk.excerpt
    });
  };

  if (citedPageNumbers.size > 0) {
    for (const pageNum of citedPageNumbers) {
      const matching = verifiedChunks.find(
        (c) => pageNum >= c.pageStart && pageNum <= (c.pageEnd || c.pageStart)
      );
      if (matching) {
        pushChunk(matching);
      }
      if (chosen.length >= 6) break;
    }
  }

  // If answer gave grounded info without explicit [Page X] tags, match best overlapping verified chunk(s).
  if (chosen.length === 0 && !INSUFFICIENT_RE.test(String(answer || ""))) {
    const answerTokens = new Set(expandSearchTokens(answer));
    if (answerTokens.size > 0) {
      const ranked = verifiedChunks
        .map((chunk) => {
          const chunkTokens = expandSearchTokens(chunk.excerpt);
          let overlap = 0;
          for (const t of chunkTokens) {
            if (answerTokens.has(t)) overlap += 1;
          }
          return { chunk, overlap };
        })
        .filter((x) => x.overlap > 0)
        .sort((a, b) => b.overlap - a.overlap);

      for (const item of ranked.slice(0, 2)) {
        pushChunk(item.chunk);
      }
    }
  }

  return chosen.sort((a, b) => a.pageStart - b.pageStart);
}

export function estimateAiCostUsd({ promptTokens = 0, completionTokens = 0 }) {
  const inputRate = Number(process.env.AI_INPUT_COST_PER_1M) || 0.1;
  const outputRate = Number(process.env.AI_OUTPUT_COST_PER_1M) || 0.4;
  const cost = (promptTokens * inputRate + completionTokens * outputRate) / 1_000_000;
  return Number(cost.toFixed(6));
}
