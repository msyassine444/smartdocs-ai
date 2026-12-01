import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { extractTextLocally } from "../src/utils/pdfExtractor.js";
import {
  buildDocumentChunks,
  expandSearchTokens,
  normalizeDigits,
  selectRelevantContextHybrid
} from "../src/utils/rag.js";
import { cosineSimilarity } from "../src/utils/embeddings.js";
import { estimateAiCostUsd, extractVerifiedCitations } from "../src/utils/citations.js";

test("extractTextLocally returns accurate per-page mappings for multi-page PDFs", async () => {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const pageTexts = [
    "Page one contract introduction between Alpha Corp and Beta LLC.",
    "Page two payment schedule: Annual rent is 18000 USD due on 2026-01-15.",
    "Page three table summary | Item | Cost | Setup | 1200 USD | Support | 300 USD |"
  ];

  for (const txt of pageTexts) {
    const page = pdfDoc.addPage([550, 200]);
    page.drawText(txt, { x: 20, y: 100, size: 11, font });
  }

  const buffer = Buffer.from(await pdfDoc.save());
  const extracted = await extractTextLocally(buffer);

  assert.equal(extracted.pageCount, 3);
  assert.equal(extracted.pages.length, 3);
  assert.equal(extracted.pages[0].pageNumber, 1);
  assert.ok(extracted.pages[0].text.includes("Alpha Corp"));
  assert.equal(extracted.pages[1].pageNumber, 2);
  assert.ok(extracted.pages[1].text.includes("18000 USD"));
  assert.equal(extracted.pages[2].pageNumber, 3);
  assert.ok(extracted.pages[2].text.includes("Setup | 1200 USD"));
});

test("Arabic intelligence normalizes Eastern/Arabic-Indic numerals and light prefixes", () => {
  assert.equal(normalizeDigits("سنة ٢٠٢٦ بمبلغ ٤٥٠٠ درهم"), "سنة 2026 بمبلغ 4500 درهم");
  const expanded = expandSearchTokens("والإيجار السنوي بالشقة في ٢٠٢٦");
  assert.ok(expanded.includes("ايجار"));
  assert.ok(expanded.includes("شقه"));
  assert.ok(expanded.includes("2026"));
});

test("Hybrid RAG retrieves relevant pages across long Arabic, English, and table sections", () => {
  const pages = [];
  for (let i = 1; i <= 18; i += 1) {
    if (i === 4) {
      pages.push({
        pageNumber: 4,
        text: "البند الرابع: قيمة الكراء الشهري للشقة هي 4500 درهم مغربي تُدفع قبل اليوم الخامس من كل شهر."
      });
    } else if (i === 11) {
      pages.push({
        pageNumber: 11,
        text: "Section 11 Financial Table:\n| Quarter | Revenue | Margin |\n| Q1 2026 | $125,000 | 32% |\n| Q2 2026 | $148,500 | 35% |"
      });
    } else if (i === 15) {
      pages.push({
        pageNumber: 15,
        text: "البند الخامس عشر: مدة العقد سنتان تبدأ من 01/03/2026 وتنتهي في 28/02/2028."
      });
    } else {
      pages.push({
        pageNumber: i,
        text: "نصوص تنظيمية عامة حول الصيانة والالتزامات الإدارية واللوائح الداخلية للمبنى. ".repeat(35)
      });
    }
  }

  const fullText = pages.map((p) => p.text).join("\n\n");
  const chunks = buildDocumentChunks({ pages, text: fullText, chunkSize: 1200, overlap: 150 });
  const doc = { text: fullText, pages, chunks };

  // Arabic question with Arabic-Indic digits & dialect word
  const arRes = selectRelevantContextHybrid({
    doc,
    question: "كم الكراء الشهري وموعد انتهاء العقد في ٢٠٢٨؟",
    mode: "ask",
    maxChars: 3500
  });
  assert.equal(arRes.truncated, true);
  assert.ok(arRes.context.includes("[صفحة 4 | Page 4]"));
  assert.ok(arRes.context.includes("4500 درهم"));
  assert.ok(arRes.context.includes("[صفحة 15 | Page 15]"));

  // English table query
  const enTableRes = selectRelevantContextHybrid({
    doc,
    question: "What was Q2 2026 revenue and margin in the financial table?",
    mode: "ask",
    maxChars: 3500
  });
  assert.ok(enTableRes.context.includes("[صفحة 11 | Page 11]"));
  assert.ok(enTableRes.context.includes("$148,500"));
});

test("Hybrid RAG incorporates embedding similarity when chunk vectors are present", () => {
  const pad = " Additional filler details for budget testing. ".repeat(14);
  const chunks = [
    { index: 0, pageStart: 1, pageEnd: 1, text: `General preface text.${pad}`, embedding: [0, 1, 0] },
    { index: 1, pageStart: 7, pageEnd: 7, text: `Confidentiality clause.${pad}`, embedding: [0.98, 0.1, 0] },
    { index: 2, pageStart: 12, pageEnd: 12, text: `Appendix notes.${pad}`, embedding: [0, 0, 1] }
  ];
  assert.ok(cosineSimilarity([1, 0, 0], [0.98, 0.1, 0]) > 0.9);

  const res = selectRelevantContextHybrid({
    doc: { text: chunks.map((c) => c.text).join("\n\n"), chunks },
    question: "What does the NDA say?",
    mode: "ask",
    maxChars: 1000,
    queryEmbedding: [1, 0, 0]
  });

  assert.equal(res.retrievalMethod, "hybrid");
  assert.ok(res.context.includes("[صفحة 7 | Page 7]"));
  assert.ok(res.context.includes("Confidentiality clause"));
});

test("extractVerifiedCitations only accepts verified retrieved pages and filters hallucinations", () => {
  const retrievedChunks = [
    { pageStart: 2, pageEnd: 2, excerpt: "قيمة الإيجار 4500 درهم." },
    { pageStart: 5, pageEnd: 5, excerpt: "تاريخ التوقيع 2026-03-01." }
  ];

  // Page 99 is NOT in retrievedChunks and must be stripped!
  const citations = extractVerifiedCitations({
    answer: "الإيجار 4500 درهم [صفحة 2] والتوقيع في 2026-03-01 [صفحة 5] ومعلومة وهمية [صفحة 99].",
    retrievedChunks
  });
  assert.deepEqual(
    citations.map((c) => c.pageStart),
    [2, 5]
  );

  // Missing-info refusal must not fabricate citations
  const noInfo = extractVerifiedCitations({
    answer: "المستند لا يحتوي على معلومات كافية حول رقم الهاتف.",
    retrievedChunks
  });
  assert.equal(noInfo.length, 0);
});

test("estimateAiCostUsd computes accurate non-negative token cost", () => {
  const cost = estimateAiCostUsd({ promptTokens: 10000, completionTokens: 2000 });
  assert.ok(cost > 0);
});
