// utils/batchOcr.js
// Split large PDFs into page chunks to avoid request size/timeout limits.

import { PDFDocument } from "pdf-lib";
import { extractDocumentContent, isGeminiNativeConfigured } from "./pdfExtractor.js";
import { logEvent } from "./logger.js";

/**
 * Split a PDF buffer into chunks of `chunkSize` pages, extract text on each chunk,
 * and concatenate the extracted text and page mappings with accurate global page numbers.
 *
 * @param {Uint8Array|Buffer} buffer Original PDF buffer.
 * @param {object} opts Options
 * @param {number} [opts.chunkSize=6] Number of pages per chunk.
 * @param {boolean} [opts.forceOcr=false] Require Gemini OCR extraction.
 * @returns {Promise<{combinedText:string, pageCount:number, extractionMethod:string, pages:Array<{pageNumber:number, text:string}>}>}
 */
export async function batchExtractPdf(buffer, { chunkSize = 6, forceOcr = false } = {}) {
  if (forceOcr && !isGeminiNativeConfigured()) {
    const err = new Error("القراءة البصرية الدقيقة (OCR) تتطلب تفعيل Gemini API في إعدادات الخادم.");
    err.status = 503;
    err.expose = true;
    throw err;
  }

  const srcPdf = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const totalPages = srcPdf.getPageCount();
  const maxChunks = 15;
  const limitPages = Math.min(totalPages, chunkSize * maxChunks);
  const parts = [];
  const allPages = [];
  let usedOcr = false;

  for (let start = 0; start < limitPages; start += chunkSize) {
    const end = Math.min(start + chunkSize, limitPages);
    const chunkPdf = await PDFDocument.create();
    const indices = Array.from({ length: end - start }, (_, i) => start + i);
    const copied = await chunkPdf.copyPages(srcPdf, indices);
    copied.forEach((p) => chunkPdf.addPage(p));
    const chunkBytes = await chunkPdf.save();

    try {
      const result = await extractDocumentContent(Buffer.from(chunkBytes), {
        fileType: "pdf",
        mimeType: "application/pdf",
        forceOcr
      });
      if (result.extractionMethod === "gemini-ocr") {
        usedOcr = true;
      }
      if (result.text) {
        parts.push(result.text.trim());
      }
      if (Array.isArray(result.pages) && result.pages.length) {
        for (const p of result.pages) {
          if (p?.text) {
            allPages.push({
              pageNumber: start + Number(p.pageNumber || 1),
              text: p.text
            });
          }
        }
      }
    } catch (e) {
      if (e?.expose) throw e;
      logEvent("error", "batch_ocr_chunk_failed", { error: e.message, start, end });
    }
  }

  return {
    combinedText: parts.join("\n\n").trim(),
    pageCount: Math.max(1, totalPages),
    extractionMethod: usedOcr ? "gemini-ocr" : "pdf-text",
    pages: allPages
  };
}
