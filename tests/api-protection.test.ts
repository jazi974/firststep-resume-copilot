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

test("rate limiter allows the configured number of attempts and returns retry time", () => {
  let now = 10_000;
  const limiter = new InMemoryRateLimiter(2, 60_000, () => now);
  assert.equal(limiter.consume("198.51.100.1").allowed, true);
  assert.equal(limiter.consume("198.51.100.1").allowed, true);
  assert.deepEqual(limiter.consume("198.51.100.1"), { allowed: false, retryAfterSeconds: 60 });
  now += 60_001;
  assert.equal(limiter.consume("198.51.100.1").allowed, true);
});

test("only trusts a validated Render forwarded address and ignores it locally", () => {
  const request = new Request("https://firststep.test/api/analyze", {
    headers: { "x-forwarded-for": "198.51.100.9, 10.0.0.1" },
  });
  assert.equal(getClientRateLimitKey(request, true), "198.51.100.9");
  assert.equal(getClientRateLimitKey(request, false), "local-development");
  const malformed = new Request("https://firststep.test/api/analyze", { headers: { "x-forwarded-for": "spoofed" } });
  assert.equal(getClientRateLimitKey(malformed, true), null);
});

test("declared body size is checked and malformed lengths are rejected", () => {
  assert.equal(checkContentLength("1024", 2048), "ok");
  assert.equal(checkContentLength("2049", 2048), "too-large");
  assert.equal(checkContentLength("nope", 2048), "invalid");
  assert.equal(checkContentLength(null, 2048), "ok");
});

test("bounded streaming reader rejects a body over the cap even when its declared size is small", async () => {
  const request = new Request("https://firststep.test/api/analyze", {
    method: "POST",
    headers: { "content-length": "1" },
    body: new Uint8Array([1, 2, 3, 4, 5]),
  });
  await assert.rejects(() => readBoundedRequestBody(request, 4), /body-too-large/);
});

test("input character caps reject rather than truncate", () => {
  assert.equal(validateAnalysisTextLimits("a".repeat(8_001), "", 8_000, 4_000), "resume-too-large");
  assert.equal(validateAnalysisTextLimits("short resume", "j".repeat(4_001), 8_000, 4_000), "job-description-too-large");
  assert.equal(validateAnalysisTextLimits("valid resume", "valid job description", 8_000, 4_000), null);
});
