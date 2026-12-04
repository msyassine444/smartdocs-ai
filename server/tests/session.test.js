import test from "node:test";
import assert from "node:assert/strict";
import { requireAuth } from "../src/middleware/auth.js";
import {
  clearSessionCookies,
  issueSessionCookies,
  readCookie
} from "../src/utils/session.js";

test("session cookies are HttpOnly, Secure in production, SameSite Lax, and expire in 12 hours", () => {
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  const written = [];
  const response = {
    cookie(name, value, options) {
      written.push({ name, value, options });
    }
  };

  try {
    issueSessionCookies(response, "signed-session-token");
    assert.equal(written.length, 2);

    const session = written.find((item) => item.name === "sd_session");
    const csrf = written.find((item) => item.name === "sd_csrf");

    assert.ok(session);
    assert.ok(csrf);
    assert.equal(session.value, "signed-session-token");
    assert.equal(session.options.httpOnly, true);
    assert.equal(session.options.secure, true);
    assert.equal(session.options.sameSite, "lax");
    assert.equal(session.options.maxAge, 12 * 60 * 60 * 1000);
    assert.equal(csrf.options.httpOnly, false);
    assert.equal(csrf.options.secure, true);
    assert.equal(csrf.options.sameSite, "lax");
    assert.equal(csrf.options.maxAge, 12 * 60 * 60 * 1000);
    assert.match(csrf.value, /^[A-Za-z0-9_-]{43}$/);
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});

test("readCookie safely reads and decodes a named cookie", () => {
  const req = {
    headers: {
      cookie: "theme=dark; sd_session=token%2Evalue; sd_csrf=abc123"
    }
  };

  assert.equal(readCookie(req, "sd_session"), "token.value");
  assert.equal(readCookie(req, "sd_csrf"), "abc123");
  assert.equal(readCookie(req, "missing"), "");
});

test("logout clears both session and CSRF cookies", () => {
  const cleared = [];
  const response = {
    clearCookie(name, options) {
      cleared.push({ name, options });
    }
  };

  clearSessionCookies(response);
  assert.deepEqual(cleared.map((item) => item.name).sort(), ["sd_csrf", "sd_session"]);
  for (const item of cleared) {
    assert.equal(item.options.path, "/");
    assert.equal(item.options.sameSite, "lax");
  }
});

test("cookie-authenticated writes require a matching CSRF header", async () => {
  const req = {
    method: "POST",
    headers: { cookie: "sd_session=not-a-valid-jwt" },
    get(name) {
      return this.headers[name.toLowerCase()] || "";
    }
  };
  let status = 0;
  let nextCalled = false;
  const res = {
    status(code) {
      status = code;
      return this;
    },
    json() {
      return this;
    }
  };

  await requireAuth(req, res, () => {
    nextCalled = true;
  });

  assert.equal(status, 403);
  assert.equal(nextCalled, false);
});
