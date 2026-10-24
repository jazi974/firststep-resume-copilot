import assert from "node:assert/strict";
import test from "node:test";
import { createSafeAnalysisDiagnostic, logAnalysisDiagnostic } from "../lib/analysis-diagnostics.ts";

test("diagnostics keep only allowlisted non-sensitive metadata", () => {
  const metadata = {
    model: "openai/gpt-oss-20b",
    status: 502,
    responseLength: 1540,
    finishReason: "length",
    apiKey: "not-for-logs",
    resumeText: "private resume data",
    jobDescription: "private job description",
  } as unknown as Parameters<typeof createSafeAnalysisDiagnostic>[1];
  const diagnostic = createSafeAnalysisDiagnostic("provider_truncated_output", metadata);
  assert.deepEqual(diagnostic, {
    category: "provider_truncated_output",
    status: 502,
    responseLength: 1540,
    model: "openai/gpt-oss-20b",
    finishReason: "length",
  });
  assert.doesNotMatch(JSON.stringify(diagnostic), /not-for-logs|private resume|private job description/);
});

test("diagnostics reject untrusted model strings and invalid metadata values", () => {
  const diagnostic = createSafeAnalysisDiagnostic("provider_http_error", {
    model: "sk-secret-key",
    status: 700,
    responseLength: -1,
    finishReason: "private provider message",
  });
  assert.deepEqual(diagnostic, { category: "provider_http_error", finishReason: "other" });
});

test("server logger writes the redacted diagnostic record", () => {
  const original = console.error;
  const calls: unknown[][] = [];
  console.error = (...args: unknown[]) => { calls.push(args); };
  try {
    logAnalysisDiagnostic("provider_http_error", { status: 429, model: "openai/gpt-oss-20b" });
  } finally {
    console.error = original;
  }
  assert.deepEqual(calls, [["[analysis-diagnostic]", JSON.stringify({ category: "provider_http_error", status: 429, model: "openai/gpt-oss-20b" })]]);
});