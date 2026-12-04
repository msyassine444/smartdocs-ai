import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { createApp } from "../src/index.js";
import { errorHandler } from "../src/middleware/error.js";
import { getSafeRequestPath } from "../src/utils/logger.js";
import { sanitizeObject, sanitizeInputs } from "../src/middleware/sanitize.js";
import { requireAuth, requireAdmin, syncEnvAdminRole, isProtectedOwner } from "../src/middleware/auth.js";
import { detectValidatedFileType, computeFileHash } from "../src/utils/fileTypes.js";
import { getEffectivePlan, getQuotaConfig } from "../src/utils/quota.js";
import { verifyBlokbayWebhookSignature } from "../src/utils/blokbay.js";
import { estimateAiCostUsd } from "../src/utils/citations.js";

async function withServer(fn) {
  const { app } = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("sanitizeObject and sanitizeInputs strip MongoDB operator injection keys", () => {
  const dirty = {
    email: { $gt: "" },
    nested: { "user.role": "admin", safe: "ok", arr: [{ $where: "1==1", ok: true }] }
  };
  const polluted = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}');
  const cleanedPolluted = sanitizeObject(polluted);
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(Object.hasOwn(cleanedPolluted, "__proto__"), false);
  assert.equal(Object.hasOwn(cleanedPolluted, "constructor"), false);

  const cleaned = sanitizeObject(dirty);
  assert.deepEqual(cleaned, {
    email: {},
    nested: { safe: "ok", arr: [{ ok: true }] }
  });

  const req = { body: { $ne: 1, name: "Ali" }, query: { "a.b": "x", page: "1" }, params: {} };
  let nextCalled = false;
  sanitizeInputs(req, {}, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
  assert.deepEqual(req.body, { name: "Ali" });
  assert.deepEqual(req.query, { page: "1" });
});

test("detectValidatedFileType enforces OOXML ZIP structure for .docx and computeFileHash hashes deterministically", () => {
  const fakeZipNoXml = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
  assert.equal(detectValidatedFileType("malicious.docx", fakeZipNoXml), null);

  const validDocxPrefix = Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    Buffer.from("...[Content_Types].xml...")
  ]);
  assert.deepEqual(detectValidatedFileType("valid.docx", validDocxPrefix), {
    fileType: "docx",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  });

  const h1 = computeFileHash(Buffer.from("hello smartdocs"));
  const h2 = computeFileHash(Buffer.from("hello smartdocs"));
  assert.equal(h1.length, 64);
  assert.equal(h1, h2);
});

test("syncEnvAdminRole only promotes verified ADMIN_EMAIL and never grants unverified admin", async () => {
  const prevAdmin = process.env.ADMIN_EMAIL;
  process.env.ADMIN_EMAIL = "owner@smartdocs.test";

  let savedCount = 0;
  const unverifiedUser = {
    email: "owner@smartdocs.test",
    emailVerified: false,
    role: "user",
    save: async () => {
      savedCount += 1;
    }
  };
  await syncEnvAdminRole(unverifiedUser);
  assert.equal(unverifiedUser.role, "user");
  assert.equal(savedCount, 0);

  const verifiedUser = {
    email: "Owner@smartdocs.test",
    emailVerified: true,
    role: "user",
    save: async () => {
      savedCount += 1;
    }
  };
  await syncEnvAdminRole(verifiedUser);
  assert.equal(verifiedUser.role, "owner");
  assert.equal(savedCount, 1);

  const existingOwner = {
    role: "admin",
    status: "suspended",
    email: "owner@smartdocs.test",
    emailVerified: true,
    save: async () => {
      savedCount += 1;
    }
  };
  await syncEnvAdminRole(existingOwner);
  assert.equal(existingOwner.role, "owner");
  assert.equal(existingOwner.status, "active");
  assert.equal(isProtectedOwner(existingOwner), true);
  assert.equal(isProtectedOwner({ role: "admin" }), false);
  assert.equal(
    isProtectedOwner({
      role: "admin",
      email: "OWNER@smartdocs.test",
      emailVerified: true
    }),
    true
  );
  assert.equal(
    isProtectedOwner({
      role: "admin",
      email: "owner@smartdocs.test",
      emailVerified: false
    }),
    false
  );
  assert.equal(
    isProtectedOwner({
      role: "admin",
      email: "other@smartdocs.test",
      emailVerified: true
    }),
    false
  );

  if (prevAdmin === undefined) delete process.env.ADMIN_EMAIL;
  else process.env.ADMIN_EMAIL = prevAdmin;
});

test("syncEnvAdminRole fails closed when protected owner changes cannot be saved", async () => {
  const prevAdmin = process.env.ADMIN_EMAIL;
  process.env.ADMIN_EMAIL = "owner@smartdocs.test";

  const owner = {
    email: "owner@smartdocs.test",
    emailVerified: true,
    role: "admin",
    status: "suspended",
    save: async () => {
      throw new Error("database write failed");
    }
  };

  try {
    await assert.rejects(syncEnvAdminRole(owner), /database write failed/);
    assert.equal(owner.role, "owner");
    assert.equal(owner.status, "active");
  } finally {
    if (prevAdmin === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = prevAdmin;
  }
});

test("requireAdmin blocks non-admin roles with 403 and allows admin role", () => {
  let statusCode = 0;
  let body = null;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    }
  };

  let passed = false;
  requireAdmin({ userRole: "user" }, res, () => {
    passed = true;
  });
  assert.equal(passed, false);
  assert.equal(statusCode, 403);
  assert.ok(body?.message);

  requireAdmin({ userRole: "admin" }, res, () => {
    passed = true;
  });
  assert.equal(passed, true);

  for (const userRole of ["user", "premium", "support", "moderator"]) {
    passed = false;
    statusCode = 0;
    requireAdmin({ userRole }, res, () => {
      passed = true;
    });
    assert.equal(passed, false, `${userRole} must not access admin-only routes`);
    assert.equal(statusCode, 403);
  }

  passed = false;
  requireAdmin({ userRole: "super_admin" }, res, () => {
    passed = true;
  });
  assert.equal(passed, true);

  passed = false;
  requireAdmin({ userRole: "owner" }, res, () => {
    passed = true;
  });
  assert.equal(passed, true);
});

test("getEffectivePlan and getQuotaConfig handle free, pro, business, cancelled & expired subscriptions", () => {
  const future = new Date(Date.now() + 86400_000).toISOString();
  const past = new Date(Date.now() - 86400_000).toISOString();

  assert.equal(getEffectivePlan({ plan: "free" }), "free");
  assert.equal(getEffectivePlan({ plan: "pro", subscriptionStatus: "active", proExpiresAt: future }), "pro");
  assert.equal(getEffectivePlan({ plan: "business", subscriptionStatus: "cancelled", proExpiresAt: future }), "business");
  assert.equal(getEffectivePlan({ plan: "pro", subscriptionStatus: "expired", proExpiresAt: future }), "free");
  assert.equal(getEffectivePlan({ plan: "business", subscriptionStatus: "active", proExpiresAt: past }), "free");

  const bizLimits = getQuotaConfig("business");
  assert.ok(bizLimits.maxDocsPerUser >= 1000);
  assert.ok(bizLimits.maxTeamMembers >= 5);
});

test("estimateAiCostUsd computes positive USD estimate and handles zero usage", () => {
  assert.equal(estimateAiCostUsd({ promptTokens: 0, completionTokens: 0 }), 0);
  const cost = estimateAiCostUsd({ promptTokens: 10000, completionTokens: 2000 });
  assert.ok(cost > 0 && cost < 1);
});

test("HTTP security & admin/billing authorization guards reject unauthenticated and forged requests", async () => {
  const prevSecret = process.env.JWT_SECRET;
  const prevWebhook = process.env.BLOKBAY_WEBHOOK_SECRET;
  process.env.JWT_SECRET = "test-jwt-secret-that-is-over-32-chars-long";
  process.env.BLOKBAY_WEBHOOK_SECRET = "whsec_test_secret_12345";

  await withServer(async (baseUrl) => {
    const adminRes = await fetch(`${baseUrl}/api/admin/overview`);
    assert.equal(adminRes.status, 401);

    const orgRes = await fetch(`${baseUrl}/api/org`);
    assert.equal(orgRes.status, 401);

    const billingCreateRes = await fetch(`${baseUrl}/api/billing/blokbay/create-payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: "business" })
    });
    assert.equal(billingCreateRes.status, 401);

    // Expired webhook timestamp should fail HMAC verification before DB lookup
    const oldTs = String(Math.floor(Date.now() / 1000) - 600);
    const payloadStr = JSON.stringify({ event: "payment.paid", data: { id: "pay_1" } });
    const sig = crypto
      .createHmac("sha256", process.env.BLOKBAY_WEBHOOK_SECRET)
      .update(`${oldTs}.${payloadStr}`)
      .digest("hex");

    const sigCheck = verifyBlokbayWebhookSignature({
      rawBody: payloadStr,
      signatureHeader: `t=${oldTs},v1=${sig}`
    });
    assert.equal(sigCheck.valid, false);
    assert.equal(sigCheck.reason, "timestamp_out_of_tolerance");

    const hookRes = await fetch(`${baseUrl}/api/billing/blokbay/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-blokbay-signature": `t=${oldTs},v1=${sig}`
      },
      body: payloadStr
    });
    assert.equal(hookRes.status, 401);

    // Verify JWT signed with wrong secret fails requireAuth immediately with 401
    const badToken = jwt.sign({ userId: "507f1f77bcf86cd799439011", tv: 0 }, "wrong-secret");
    const badAuthRes = await fetch(`${baseUrl}/api/documents`, {
      headers: { Authorization: `Bearer ${badToken}`, "X-Client-Type": "native" }
    });
    assert.equal(badAuthRes.status, 401);

    // requireAuth unit behavior when DB is disconnected returns 503 with valid JWT
    const validToken = jwt.sign({ userId: "507f1f77bcf86cd799439011", tv: 0 }, process.env.JWT_SECRET);
    let authStatus = 0;
    await requireAuth(
      { headers: { authorization: `Bearer ${validToken}`, "x-client-type": "native" } },
      {
        status(c) {
          authStatus = c;
          return this;
        },
        json() {
          return this;
        }
      },
      () => {}
    );
    assert.equal(authStatus, 503);
  });

  if (prevSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = prevSecret;
  if (prevWebhook === undefined) delete process.env.BLOKBAY_WEBHOOK_SECRET;
  else process.env.BLOKBAY_WEBHOOK_SECRET = prevWebhook;
});

test("production does not issue app-level HTTPS redirects behind Back4App TLS termination", async () => {
  const prevEnv = process.env.NODE_ENV;
  const prevTrustProxy = process.env.TRUST_PROXY;
  process.env.NODE_ENV = "production";
  delete process.env.TRUST_PROXY;

  try {
    const { app } = createApp();
    assert.equal(app.get("trust proxy"), 1);
    const server = await new Promise((resolve) => {
      const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    });
    try {
      const { port } = server.address();
      const res = await fetch(`http://127.0.0.1:${port}/api/health`, { redirect: "manual" });
      assert.notEqual(res.status, 301);
      assert.notEqual(res.status, 302);
      assert.notEqual(res.status, 307);
      assert.notEqual(res.status, 308);
      assert.equal(res.headers.get("location"), null);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
    if (prevTrustProxy === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = prevTrustProxy;
  }
});

test("Production mode enables HSTS, Content-Security-Policy, and disables X-Powered-By", async () => {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";

  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.headers.get("x-powered-by"), null);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("x-frame-options"), "SAMEORIGIN");
    assert.ok((res.headers.get("strict-transport-security") || "").includes("max-age="));
    assert.ok((res.headers.get("content-security-policy") || "").includes("default-src 'self'"));
  });

  if (prevEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = prevEnv;
});

test("error handler never exposes internal server error details", () => {
  let statusCode = 0;
  let payload = null;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      payload = body;
      return this;
    }
  };

  errorHandler(
    Object.assign(new Error("mongodb://private-host/credentials"), { status: 500, expose: true }),
    { requestId: "test-request", method: "GET", originalUrl: "/api/private" },
    res,
    () => {}
  );

  assert.equal(statusCode, 500);
  assert.equal(payload.message, "حدث خطأ غير متوقع. حاول مرة أخرى.");
  assert.equal(payload.message.includes("private-host"), false);
});

test("request log paths never include query-string tokens", () => {
  assert.equal(
    getSafeRequestPath({ originalUrl: "/auth/reset?token=secret-value&email=user@example.com" }),
    "/auth/reset"
  );
  assert.equal(getSafeRequestPath({ path: "/api/documents" }), "/api/documents");
});
