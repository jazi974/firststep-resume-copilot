import assert from "node:assert/strict";
import test from "node:test";
import {
  checkContentLength,
  getClientRateLimitKey,
  InMemoryRateLimiter,
  isSameOriginRequest,
  readBoundedRequestBody,
  validateAnalysisTextLimits,
} from "../lib/api-protection.ts";
import { MAX_ANALYSIS_REQUEST_BYTES, MAX_RESUME_FILE_BYTES } from "../lib/upload-limits.ts";

test("same-origin check rejects missing, malformed, and cross-origin Origin values", () => {
  assert.equal(isSameOriginRequest(new Request("https://firststep.test/api/analyze", { headers: { host: "firststep.test" } }), true), false);
  assert.equal(isSameOriginRequest(new Request("https://firststep.test/api/analyze", { headers: { host: "firststep.test", origin: "not an origin" } }), true), false);
  assert.equal(isSameOriginRequest(new Request("https://firststep.test/api/analyze", { headers: { host: "firststep.test", origin: "https://attacker.test" } }), true), false);
});

test("same-origin check accepts the matching public HTTPS origin", () => {
  const request = new Request("http://firststep.test/api/analyze", {
    method: "POST",
    headers: { host: "firststep.test", origin: "https://firststep.test" },
  });
  assert.equal(isSameOriginRequest(request, true), true);
});

test("same-origin check accepts matching HTTPS Vercel preview and production hosts", () => {
  for (const host of ["firststep-git-preview-team.vercel.app", "firststep.example"]) {
    const request = new Request(`http://${host}/api/analyze`, {
      method: "POST",
      headers: { host, origin: `https://${host}` },
    });
    assert.equal(isSameOriginRequest(request, true), true, host);
  }
});

test("production permits matching HTTP loopback origins for local production servers", () => {
  for (const hostname of ["localhost", "127.0.0.1", "[::1]"]) {
    const request = new Request(`http://${hostname}:3002/api/analyze`, {
      method: "POST",
      headers: { host: `${hostname}:3002`, origin: `http://${hostname}:3002` },
    });
    assert.equal(isSameOriginRequest(request, true), true, hostname);
  }
});

test("production still rejects matching HTTP origins for public hosts", () => {
  const request = new Request("http://firststep.example/api/analyze", {
    method: "POST",
    headers: { host: "firststep.example", origin: "http://firststep.example" },
  });
  assert.equal(isSameOriginRequest(request, true), false);
});

test("rate limiter allows the configured number of attempts and returns retry time", () => {
  let now = 10_000;
  const limiter = new InMemoryRateLimiter(2, 60_000, () => now);
  assert.equal(limiter.consume("198.51.100.1").allowed, true);
  assert.equal(limiter.consume("198.51.100.1").allowed, true);
  assert.deepEqual(limiter.consume("198.51.100.1"), { allowed: false, retryAfterSeconds: 60 });
  now += 60_001;
  assert.equal(limiter.consume("198.51.100.1").allowed, true);
});

test("uses Vercel's single documented client IP and fails closed for absent or invalid values", () => {
  const request = new Request("https://firststep.test/api/analyze", {
    headers: { "x-forwarded-for": "198.51.100.9" },
  });
  assert.equal(getClientRateLimitKey(request, "vercel"), "198.51.100.9");

  const missing = new Request("https://firststep.test/api/analyze");
  assert.equal(getClientRateLimitKey(missing, "vercel"), null);

  for (const value of ["spoofed", "198.51.100.9, 10.0.0.1", ""]) {
    const invalid = new Request("https://firststep.test/api/analyze", {
      headers: value ? { "x-forwarded-for": value } : {},
    });
    assert.equal(getClientRateLimitKey(invalid, "vercel"), null, value);
  }
});

test("detects Vercel's runtime marker and does not trust arbitrary IP headers locally", () => {
  const previous = process.env.VERCEL;
  process.env.VERCEL = "1";
  try {
    const request = new Request("https://firststep.test/api/analyze", {
      headers: { "x-forwarded-for": "198.51.100.12" },
    });
    assert.equal(getClientRateLimitKey(request), "198.51.100.12");
  } finally {
    if (previous === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previous;
  }

  const untrusted = new Request("https://firststep.test/api/analyze", {
    headers: { "x-forwarded-for": "198.51.100.9" },
  });
  assert.equal(getClientRateLimitKey(untrusted, "local"), "local-development");
});

test("preserves Render's validated first forwarded address and local fallback", () => {
  const request = new Request("https://firststep.test/api/analyze", {
    headers: { "x-forwarded-for": "198.51.100.9, 10.0.0.1" },
  });
  assert.equal(getClientRateLimitKey(request, "render"), "198.51.100.9");
  assert.equal(getClientRateLimitKey(request, "local"), "local-development");
  const malformed = new Request("https://firststep.test/api/analyze", { headers: { "x-forwarded-for": "spoofed" } });
  assert.equal(getClientRateLimitKey(malformed, "render"), null);
});

test("declared body size is checked and malformed lengths are rejected", () => {
  assert.equal(checkContentLength("1024", 2048), "ok");
  assert.equal(checkContentLength("2049", 2048), "too-large");
  assert.equal(checkContentLength("nope", 2048), "invalid");
  assert.equal(checkContentLength(null, 2048), "ok");
});

test("multipart request cap stays below Vercel's 4.5 MB function limit", () => {
  assert.equal(MAX_ANALYSIS_REQUEST_BYTES, MAX_RESUME_FILE_BYTES + 64 * 1024);
  assert.ok(MAX_ANALYSIS_REQUEST_BYTES < 4_500_000);
  assert.equal(checkContentLength(String(MAX_ANALYSIS_REQUEST_BYTES), MAX_ANALYSIS_REQUEST_BYTES), "ok");
  assert.equal(checkContentLength(String(MAX_ANALYSIS_REQUEST_BYTES + 1), MAX_ANALYSIS_REQUEST_BYTES), "too-large");
});

test("bounded streaming reader rejects a body over the cap even when its declared size is small", async () => {
  const request = new Request("https://firststep.test/api/analyze", {
    method: "POST",
    headers: { "content-length": "1" },
    body: new Uint8Array([1, 2, 3, 4, 5]),
  });
  await assert.rejects(() => readBoundedRequestBody(request, 4), /body-too-large/);
});

test("bounded reader rejects a multipart request that exceeds the application body cap", async () => {
  const form = new FormData();
  form.append("resume", new File([new Uint8Array(MAX_RESUME_FILE_BYTES)], "resume.pdf", { type: "application/pdf" }));
  form.append("jobDescription", "x".repeat(70 * 1024));
  const request = new Request("https://firststep.test/api/analyze", { method: "POST", body: form });
  await assert.rejects(
    () => readBoundedRequestBody(request, MAX_ANALYSIS_REQUEST_BYTES),
    /body-too-large/,
  );
});

test("input character caps reject rather than truncate", () => {
  assert.equal(validateAnalysisTextLimits("a".repeat(8_001), "", 8_000, 4_000), "resume-too-large");
  assert.equal(validateAnalysisTextLimits("short resume", "j".repeat(4_001), 8_000, 4_000), "job-description-too-large");
  assert.equal(validateAnalysisTextLimits("valid resume", "valid job description", 8_000, 4_000), null);
});
