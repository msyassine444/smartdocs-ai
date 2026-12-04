import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { createApp } from "../src/index.js";
import { isConfiguredValue, getReasoningEffort } from "../src/utils/env.js";
import { detectValidatedFileType, decodeFilename } from "../src/utils/fileTypes.js";
import { batchExtractPdf } from "../src/utils/batchOcr.js";
import { verifyBlokbayWebhookSignature } from "../src/utils/blokbay.js";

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

test("isConfiguredValue rejects placeholder strings and accepts real values", () => {
  assert.equal(isConfiguredValue(""), false);
  assert.equal(isConfiguredValue("your_openai_api_key_here"), false);
  assert.equal(isConfiguredValue("smtp.example.com"), false);
  assert.equal(isConfiguredValue("sk_test_XXXXXXXXXXXXXXXX"), false);
  assert.equal(isConfiguredValue("replace_this_secret"), false);
  assert.equal(isConfiguredValue("sk-live-real-key-123456"), true);
});

test("getReasoningEffort ignores invalid auto value and accepts valid efforts", () => {
  const prev = process.env.AI_REASONING_EFFORT;
  process.env.AI_REASONING_EFFORT = "auto";
  assert.equal(getReasoningEffort(), undefined);

  process.env.AI_REASONING_EFFORT = "low";
  assert.equal(getReasoningEffort(), "low");

  if (prev === undefined) delete process.env.AI_REASONING_EFFORT;
  else process.env.AI_REASONING_EFFORT = prev;
});

test("detectValidatedFileType validates magic bytes and rejects spoofed extensions", () => {
  const pdfBuf = Buffer.from("%PDF-1.7\nhello");
  assert.deepEqual(detectValidatedFileType("contract.pdf", pdfBuf), {
    fileType: "pdf",
    mimeType: "application/pdf"
  });
  assert.equal(detectValidatedFileType("fake.pdf", Buffer.from("not a pdf")), null);
  assert.equal(detectValidatedFileType("binary.txt", Buffer.from([0x41, 0x00, 0x42])), null);
  assert.equal(decodeFilename("sample.pdf"), "sample.pdf");
});

test("batchExtractPdf extracts multi-page PDF locally and enforces OCR config when forced", async () => {
  const prevKey = process.env.OPENAI_API_KEY;
  const prevBase = process.env.OPENAI_BASE_URL;
  delete process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_BASE_URL;

  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 3; i += 1) {
    const page = pdfDoc.addPage([400, 200]);
    page.drawText(`SmartDocs test page ${i} sample content for extraction`, {
      x: 20,
      y: 100,
      size: 12,
      font
    });
  }
  const pdfBuffer = Buffer.from(await pdfDoc.save());

  const localResult = await batchExtractPdf(pdfBuffer, { chunkSize: 2, forceOcr: false });
  assert.equal(localResult.pageCount, 3);
  assert.equal(localResult.extractionMethod, "pdf-text");
  assert.ok(localResult.combinedText.includes("SmartDocs test page 1"));
  assert.ok(localResult.combinedText.includes("SmartDocs test page 3"));

  await assert.rejects(
    () => batchExtractPdf(pdfBuffer, { chunkSize: 2, forceOcr: true }),
    (err) => err.status === 503 && err.expose === true
  );

  if (prevKey !== undefined) process.env.OPENAI_API_KEY = prevKey;
  if (prevBase !== undefined) process.env.OPENAI_BASE_URL = prevBase;
});

test("HTTP API reports health, plans, CORS, and unconfigured billing cleanly", async () => {
  const saved = {
    JWT_SECRET: process.env.JWT_SECRET,
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
    STRIPE_PRO_PRICE_ID: process.env.STRIPE_PRO_PRICE_ID,
    PAYPAL_CLIENT_ID: process.env.PAYPAL_CLIENT_ID,
    PAYPAL_CLIENT_SECRET: process.env.PAYPAL_CLIENT_SECRET,
    BLOKBAY_SECRET_KEY: process.env.BLOKBAY_SECRET_KEY,
    SMTP_HOST: process.env.SMTP_HOST,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    BREVO_API_KEY: process.env.BREVO_API_KEY
  };

  process.env.JWT_SECRET = "test_secret_key_that_is_at_least_32_characters_long";
  process.env.STRIPE_SECRET_KEY = "sk_test_XXXXXXXXXXXXXXXX";
  process.env.STRIPE_PRO_PRICE_ID = "price_XXXXXXXXXXXXXXXX";
  process.env.SMTP_HOST = "smtp.example.com";
  delete process.env.PAYPAL_CLIENT_ID;
  delete process.env.PAYPAL_CLIENT_SECRET;
  delete process.env.BLOKBAY_SECRET_KEY;
  delete process.env.RESEND_API_KEY;
  delete process.env.BREVO_API_KEY;

  try {
    await withServer(async (baseUrl) => {
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 503); // DB is not connected in unit test server
      const health = await healthRes.json();
      assert.equal(health.emailConfigured, false);
      assert.equal(health.billingConfigured, false);

      const plansRes = await fetch(`${baseUrl}/api/billing/plans`);
      assert.equal(plansRes.status, 200);
      const plansData = await plansRes.json();
      assert.equal(plansData.billingConfigured, false);
      assert.equal(plansData.gateways.blokbay, false);
      assert.ok(plansData.gateways.blokbayAssets.some((a) => a.coin === "USDT"));
      assert.ok(plansData.gateways.blokbayAssets.some((a) => a.coin === "BTC"));
      assert.equal(plansData.gateways.paypal, false);
      assert.equal(plansData.gateways.stripe, false);
      assert.equal(plansData.plans.length, 3);

      const token = jwt.sign({ userId: "507f1f77bcf86cd799439011" }, process.env.JWT_SECRET, {
        algorithm: "HS256"
      });
      const checkoutRes = await fetch(`${baseUrl}/api/billing/checkout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "X-Client-Type": "native" }
      });
      assert.equal(checkoutRes.status, 503);

      const blokbayCreateRes = await fetch(`${baseUrl}/api/billing/blokbay/create-payment`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "X-Client-Type": "native" }
      });
      assert.equal(blokbayCreateRes.status, 503);

      const blokbayCreateUnauthRes = await fetch(`${baseUrl}/api/billing/blokbay/create-payment`, {
        method: "POST"
      });
      assert.equal(blokbayCreateUnauthRes.status, 401);

      const paypalCreateRes = await fetch(`${baseUrl}/api/billing/paypal/create-order`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "X-Client-Type": "native" }
      });
      assert.equal(paypalCreateRes.status, 503);

      const paypalCaptureUnauthRes = await fetch(`${baseUrl}/api/billing/paypal/capture-order`, {
        method: "POST"
      });
      assert.equal(paypalCaptureUnauthRes.status, 401);

      const badOriginRes = await fetch(`${baseUrl}/api/billing/plans`, {
        headers: { Origin: "https://evil.example.net" }
      });
      assert.equal(badOriginRes.status, 403);
    });
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("verifyBlokbayWebhookSignature enforces HMAC-SHA256 and timestamp tolerance", () => {
  const secret = "whsec_test_secret_value_for_hmac";
  const rawBody = JSON.stringify({ id: "evt_123", type: "payment.paid", data: { status: "paid" } });
  const now = 1755320000;
  const sig = crypto.createHmac("sha256", secret).update(`${now}.${rawBody}`).digest("hex");

  assert.equal(
    verifyBlokbayWebhookSignature({
      rawBody,
      signatureHeader: `t=${now},v1=${sig}`,
      secret,
      nowSeconds: now + 30
    }).valid,
    true
  );

  assert.equal(
    verifyBlokbayWebhookSignature({
      rawBody: rawBody.replace("paid", "expired"),
      signatureHeader: `t=${now},v1=${sig}`,
      secret,
      nowSeconds: now + 30
    }).reason,
    "signature_mismatch"
  );

  assert.equal(
    verifyBlokbayWebhookSignature({
      rawBody,
      signatureHeader: `t=${now},v1=${sig}`,
      secret,
      nowSeconds: now + 600
    }).reason,
    "timestamp_out_of_tolerance"
  );
});

test("Blokbay webhook endpoint verifies HMAC-SHA256 signature and responds to ping", async () => {
  const prevSecret = process.env.BLOKBAY_WEBHOOK_SECRET;
  const prevJwt = process.env.JWT_SECRET;
  const secret = "whsec_unit_test_secret_123456";
  process.env.BLOKBAY_WEBHOOK_SECRET = secret;
  process.env.JWT_SECRET = "test_secret_key_that_is_at_least_32_characters_long";

  try {
    await withServer(async (baseUrl) => {
      const payload = JSON.stringify({ id: "evt_ping_1", type: "ping" });
      const ts = Math.floor(Date.now() / 1000);
      const v1 = crypto.createHmac("sha256", secret).update(`${ts}.${payload}`).digest("hex");

      const okRes = await fetch(`${baseUrl}/api/billing/blokbay/webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Blokbay-Event-Id": "evt_ping_1",
          "Blokbay-Event-Type": "ping",
          "Blokbay-Signature": `t=${ts},v1=${v1}`
        },
        body: payload
      });
      assert.equal(okRes.status, 200);
      assert.deepEqual(await okRes.json(), { ok: true, pong: true });

      const badRes = await fetch(`${baseUrl}/api/billing/blokbay/webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Blokbay-Event-Type": "ping",
          "Blokbay-Signature": `t=${ts},v1=${"0".repeat(64)}`
        },
        body: payload
      });
      assert.equal(badRes.status, 401);
    });
  } finally {
    if (prevSecret === undefined) delete process.env.BLOKBAY_WEBHOOK_SECRET;
    else process.env.BLOKBAY_WEBHOOK_SECRET = prevSecret;
    if (prevJwt === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwt;
  }
});

test("production redirects external HTTP requests to the configured HTTPS origin", async () => {
  const previous = {
    NODE_ENV: process.env.NODE_ENV,
    TRUST_PROXY: process.env.TRUST_PROXY,
    APP_URL: process.env.APP_URL,
    RENDER_EXTERNAL_URL: process.env.RENDER_EXTERNAL_URL
  };
  process.env.NODE_ENV = "production";
  process.env.TRUST_PROXY = "1";
  process.env.APP_URL = "https://smartdocs.example";
  delete process.env.RENDER_EXTERNAL_URL;

  try {
    await withServer(async (baseUrl) => {
      const redirectRes = await fetch(`${baseUrl}/api/billing/plans?source=http`, {
        redirect: "manual",
        headers: {
          "X-Forwarded-Proto": "http",
          "X-Forwarded-For": "203.0.113.10"
        }
      });
      assert.equal(redirectRes.status, 308);
      assert.equal(
        redirectRes.headers.get("location"),
        "https://smartdocs.example/api/billing/plans?source=http"
      );

      const secureRes = await fetch(`${baseUrl}/api/billing/plans`, {
        headers: {
          "X-Forwarded-Proto": "https",
          "X-Forwarded-For": "203.0.113.10"
        }
      });
      assert.equal(secureRes.status, 200);

      const localHealthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(localHealthRes.status, 503);
    });
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

