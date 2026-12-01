import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeExtractedText,
  reverseVisualArabicLine,
  isVisualOrderArabic,
  fixVisualOrderArabic,
  assessTextQuality
} from "../src/utils/pdfExtractor.js";

test("normalizeExtractedText converts Arabic Presentation Forms to standard Unicode", () => {
  // Presentation Forms for "محمد المعقر"
  const presentation = "\uFEE3\uFEA4\uFEE3\uFEA9 \uFE8D\uFEDF\uFEE3\uFECC\uFED8\uFEAE";
  const normalized = normalizeExtractedText(presentation);
  assert.equal(normalized, "محمد المعقر");
});

test("reverseVisualArabicLine restores visual-order Arabic while preserving numbers", () => {
  const visual = "2026 ماعل ءارك دقع";
  const fixed = reverseVisualArabicLine(visual);
  assert.equal(fixed, "عقد كراء لعام 2026");
});

test("fixVisualOrderArabic detects and fixes reversed Arabic documents", () => {
  const reversedDoc = [
    "لوألا فرطلا :ءارك دقع",
    "دقعلل 2026 ةنسلا يف يلعملا دمحم"
  ].join("\n");

  assert.equal(isVisualOrderArabic(reversedDoc), true);
  const fixed = fixVisualOrderArabic(reversedDoc);
  assert.ok(fixed.includes("عقد كراء"));
  assert.ok(fixed.includes("الطرف الأول"));
  assert.ok(fixed.includes("2026"));
});

test("fixVisualOrderArabic leaves normal logical Arabic documents untouched", () => {
  const normalDoc = "عقد كراء محلاً سكنياً بين الطرف الأول محمد والطرف الثاني علي في سنة 2026.";
  assert.equal(isVisualOrderArabic(normalDoc), false);
  assert.equal(fixVisualOrderArabic(normalDoc), normalDoc);
});

test("assessTextQuality flags garbled or reversed Arabic lines while passing clean Arabic", () => {
  const cleanContract =
    "عقد كراء بين الطرف الأول السيد محمد بن علي والطرف الثاني السيد أحمد في مدينة الرباط بتاريخ 2026.";
  assert.equal(assessTextQuality(cleanContract).isCorrupted, false);

  const mixedGarbled =
    "عقد كراء بين الطرف الأول:\n" +
    "لولأا فرطلا نم ةمكحملا رقعملا فلبي";
  assert.equal(assessTextQuality(mixedGarbled).isCorrupted, true);

  const brokenUnicode = "عقد كراء \uFFFD\uFFFD";
  assert.equal(assessTextQuality(brokenUnicode).isCorrupted, true);
});
