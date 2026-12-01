import { getConfiguredEnv } from "./env.js";
import { isGeminiNativeConfigured } from "./pdfExtractor.js";
import { logEvent } from "./logger.js";

const EMBEDDING_MODEL = "gemini-embedding-001";
const EMBEDDING_DIMS = 768;
const MAX_BATCH_SIZE = 40;
const MAX_CHUNKS_TO_EMBED = 160;

export function isEmbeddingsConfigured() {
  return isGeminiNativeConfigured();
}

export function cosineSimilarity(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i += 1) {
    const a = vecA[i];
    const b = vecB[i];
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (!denom) return 0;
  return dot / denom;
}

/**
 * Generate 768-dim embeddings via Gemini `gemini-embedding-001` (`batchEmbedContents`).
 * Returns null gracefully when unconfigured or on transient provider failures so BM25 fallback works.
 */
export async function embedTexts(texts, { taskType = "RETRIEVAL_DOCUMENT" } = {}) {
  if (!isEmbeddingsConfigured() || !Array.isArray(texts) || texts.length === 0) {
    return null;
  }

  const apiKey = getConfiguredEnv("OPENAI_API_KEY");
  const capped = texts.slice(0, MAX_CHUNKS_TO_EMBED);
  const vectors = [];

  try {
    for (let start = 0; start < capped.length; start += MAX_BATCH_SIZE) {
      const batch = capped.slice(start, start + MAX_BATCH_SIZE);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);

      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${EMBEDDING_MODEL}:batchEmbedContents?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            signal: controller.signal,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              requests: batch.map((text) => ({
                model: `models/${EMBEDDING_MODEL}`,
                content: { parts: [{ text: String(text || "").slice(0, 6000) }] },
                taskType,
                outputDimensionality: EMBEDDING_DIMS
              }))
            })
          }
        );

        if (!res.ok) {
          const errText = await res.text().catch(() => "");
          logEvent("warn", "gemini_embeddings_failed", {
            status: res.status,
            detail: errText.slice(0, 160)
          });
          return null;
        }

        const data = await res.json();
        const batchVectors = (data?.embeddings || []).map((e) => e?.values || null);
        if (batchVectors.length !== batch.length || batchVectors.some((v) => !Array.isArray(v))) {
          logEvent("warn", "gemini_embeddings_incomplete", { expected: batch.length, got: batchVectors.length });
          return null;
        }

        vectors.push(...batchVectors);
      } finally {
        clearTimeout(timer);
      }
    }

    return vectors;
  } catch (err) {
    logEvent("warn", "gemini_embeddings_error", { detail: err.message });
    return null;
  }
}

export async function embedQuery(queryText) {
  const res = await embedTexts([queryText], { taskType: "RETRIEVAL_QUERY" });
  return res?.[0] || null;
}
