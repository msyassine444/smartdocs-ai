import test from "node:test";
import assert from "node:assert/strict";
import { todayUtc, getQuotaConfig, getUserDailyUsed, getEffectivePlan } from "../src/utils/quota.js";

test("todayUtc returns YYYY-MM-DD UTC date string", () => {
  const today = todayUtc();
  assert.match(today, /^\d{4}-\d{2}-\d{2}$/);
});

test("getQuotaConfig falls back to safe positive defaults", () => {
  const prevDocs = process.env.MAX_DOCS_PER_USER;
  const prevAi = process.env.DAILY_AI_LIMIT_PER_USER;
  delete process.env.MAX_DOCS_PER_USER;
  delete process.env.DAILY_AI_LIMIT_PER_USER;

  const cfg = getQuotaConfig();
  assert.equal(cfg.maxDocsPerUser, 25);
  assert.equal(cfg.dailyAiLimit, 50);

  if (prevDocs !== undefined) process.env.MAX_DOCS_PER_USER = prevDocs;
  if (prevAi !== undefined) process.env.DAILY_AI_LIMIT_PER_USER = prevAi;
});

test("getUserDailyUsed returns count only for current UTC date", () => {
  const today = todayUtc();
  assert.equal(getUserDailyUsed({ aiUsage: { date: today, count: 7 } }), 7);
  assert.equal(getUserDailyUsed({ aiUsage: { date: "2020-01-01", count: 40 } }), 0);
  assert.equal(getUserDailyUsed({}), 0);
});

test("getEffectivePlan respects pro expiration date", () => {
  assert.equal(getEffectivePlan({ plan: "free" }), "free");
  assert.equal(getEffectivePlan({ plan: "pro", proExpiresAt: null }), "pro");
  assert.equal(
    getEffectivePlan({ plan: "pro", proExpiresAt: new Date(Date.now() + 60_000) }),
    "pro"
  );
  assert.equal(
    getEffectivePlan({ plan: "pro", proExpiresAt: new Date(Date.now() - 60_000) }),
    "free"
  );
});
