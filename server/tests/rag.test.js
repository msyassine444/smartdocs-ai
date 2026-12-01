import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTokens, splitIntoChunks, selectRelevantContext } from "../src/utils/rag.js";

test("normalizeTokens normalizes Arabic letters and strips diacritics and stop words", () => {
  const tokens = normalizeTokens("الإدارةُ الذَّكيَّةُ للمُستنداتِ في الشَّرِكَة!");
  assert.ok(tokens.includes("الاداره"));
  assert.ok(tokens.includes("الذكيه"));
  assert.ok(tokens.includes("للمستندات"));
  assert.ok(tokens.includes("الشركه"));
  assert.ok(!tokens.includes("في"));
});

test("splitIntoChunks creates overlapping chunks for long documents", () => {
  const paragraph = "هذا نص تجريبي لاختبار تقسيم المستندات الطويلة إلى مقاطع متداخلة. ";
  const longText = paragraph.repeat(80);
  const chunks = splitIntoChunks(longText, 1000, 150);

  assert.ok(chunks.length >= 4);
  for (const chunk of chunks) {
    assert.ok(chunk.text.length <= 1050);
    assert.ok(chunk.text.length > 0);
  }
});

test("selectRelevantContext returns 100% coverage when document fits within budget", () => {
  const shortText = "تقرير المبيعات للربع الأول بلغ مليون ريال مع نمو مستمر.";
  const result = selectRelevantContext(shortText, "كم بلغت المبيعات؟", "ask", 5000);

  assert.equal(result.coverage, 100);
  assert.equal(result.truncated, false);
  assert.equal(result.context, shortText);
});

test("selectRelevantContext retrieves relevant later section for long documents", () => {
  const filler = "مقدمة عامة حول السياسات الإدارية والتنظيمية في المؤسسة. ".repeat(120);
  const target = "ميزانية قسم الذكاء الاصطناعي لعام 2026 تبلغ 450 ألف دولار لتطوير النماذج.";
  const ending = "خاتمة وتوصيات عامة للمراجعة السنوية. ".repeat(120);
  const longText = `${filler}\n\n${target}\n\n${ending}`;

  const result = selectRelevantContext(
    longText,
    "كم تبلغ ميزانية قسم الذكاء الاصطناعي لعام 2026؟",
    "ask",
    3000
  );

  assert.equal(result.truncated, true);
  assert.ok(result.coverage >= 1 && result.coverage < 100);
  assert.ok(result.context.includes("450 ألف دولار"));
});

test("selectRelevantContext samples beginning and end in summarize mode", () => {
  const start = "بداية المستند: الأهداف الاستراتيجية لعام 2026. ";
  const middle = "تفاصيل تشغيلية متكررة حول الإجراءات اليومية. ".repeat(250);
  const end = "نهاية المستند: الخلاصة النهائية والتوصيات الختامية.";
  const longText = `${start}\n\n${middle}\n\n${end}`;

  const result = selectRelevantContext(longText, "لخص المستند", "summarize", 4500);

  assert.equal(result.truncated, true);
  assert.ok(result.coverage >= 1 && result.coverage < 100);
  assert.ok(result.context.includes("الأهداف الاستراتيجية"));
  assert.ok(result.context.includes("التوصيات الختامية"));
});
