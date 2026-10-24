import assert from "node:assert/strict";
import test from "node:test";
import { createSafeAnalysisDiagnostic, logAnalysisDiagnostic, summarizeSchemaIssues } from "../lib/analysis-diagnostics.ts";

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
test("schema diagnostics identify safe field paths and validation rules without values", () => {
  const safe = summarizeSchemaIssues([
    { code: "invalid_value", path: ["recommendations", 0, "effortEstimate"], values: ["15–30 minutes", "30–60 minutes"] },
    { code: "unrecognized_keys", path: [], keys: ["a candidate private field"] },
    { code: "invalid_type", path: ["personal private text"], expected: "string", input: "private resume detail" },
  ]);
  assert.deepEqual(safe, [
    "recommendations.[].effortEstimate:invalid_value",
    "<root>:unrecognized_keys",
    "unknown:invalid_type",
  ]);
  assert.doesNotMatch(JSON.stringify(safe), /candidate private|private resume detail/);
  const diagnostic = createSafeAnalysisDiagnostic("provider_schema_invalid", { schemaIssues: safe });
  assert.match(String(diagnostic.schemaIssues), /recommendations/);
  assert.doesNotMatch(JSON.stringify(diagnostic), /candidate private|private resume detail/);
});