import assert from "node:assert/strict";
import test from "node:test";
import { mapGroqProviderError } from "../lib/groq-errors.ts";

test("provider authentication errors remain distinct", () => {
  const result = mapGroqProviderError(401, "", "", "bad key");
  assert.equal(result.status, 401);
  assert.match(result.message, /GROQ_API_KEY/);
  assert.doesNotMatch(result.message, /bad key/i);
});

test("provider quota and rate limits have clear separate messages", () => {
  assert.match(mapGroqProviderError(429, "rate_limit_exceeded", "", "tokens per day").message, /quota or usage limit/i);
  assert.match(mapGroqProviderError(429, "rate_limit_exceeded", "", "too many requests").message, /wait a moment/i);
});

test("provider model errors do not return provider details", () => {
  const result = mapGroqProviderError(404, "model_not_found", "", "private provider detail");
  assert.equal(result.status, 400);
  assert.match(result.message, /GROQ_MODEL/);
  assert.doesNotMatch(result.message, /private provider detail/);
});
