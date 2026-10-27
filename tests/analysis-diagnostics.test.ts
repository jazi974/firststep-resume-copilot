import assert from "node:assert/strict";
import test from "node:test";
import { createSafeAnalysisDiagnostic, logAnalysisDiagnostic, summarizeSchemaIssues, summarizeUnexpectedRecommendationKeys } from "../lib/analysis-diagnostics.ts";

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
test("grounding diagnostics expose only bounded reason codes and aggregate counts", () => {
  const metadata = {
    model: "openai/gpt-oss-20b",
    responseLength: 8632,
    groundingReason: "no_exact_source_evidence",
    candidateCount: 3,
    groundedCount: 0,
    rejectedNoEvidence: 2,
    rejectedNoAnchor: 1,
    resumeQuoteMismatchCount: 2,
    jobDescriptionQuoteMismatchCount: 1,
    resumeText: "private resume content",
    jobDescription: "private job posting",
    apiKey: "secret",
  } as unknown as Parameters<typeof createSafeAnalysisDiagnostic>[1];
  const diagnostic = createSafeAnalysisDiagnostic("provider_ungrounded_recommendations", metadata);
  assert.deepEqual(diagnostic, {
    category: "provider_ungrounded_recommendations",
    responseLength: 8632,
    model: "openai/gpt-oss-20b",
    groundingReason: "no_exact_source_evidence",
    candidateCount: 3,
    rejectedNoEvidence: 2,
    rejectedNoAnchor: 1,
    resumeQuoteMismatchCount: 2,
    jobDescriptionQuoteMismatchCount: 1,
  });
  assert.doesNotMatch(JSON.stringify(diagnostic), /private resume|private job|secret/);
  const rejectedCount = createSafeAnalysisDiagnostic("provider_ungrounded_recommendations", {
    candidateCount: 6,
    rejectedNoEvidence: -1,
    groundingReason: "private provider message" as never,
  });
  assert.deepEqual(rejectedCount, { category: "provider_ungrounded_recommendations" });
});
test("grounding candidate logs retain only indexes, codes, booleans, fixed fields, and overlap counts", () => {
  const metadata = {
    groundingCandidates: [
      {
        index: 0,
        rejectionReason: "no_valid_source_evidence",
        resumeQuotePresent: true,
        resumeQuoteMatched: false,
        jobDescriptionQuotePresent: false,
        jobDescriptionQuoteChecked: true,
        jobDescriptionQuoteMatched: false,
        validSourceEvidence: false,
        anchorOverlapCount: 0,
        anchorFieldsChecked: [],
        anchorFieldsMatched: [],
        resumeText: "private resume phrase",
        quotation: "private source quote",
      },
      {
        index: 1,
        rejectionReason: "no_meaningful_anchor_overlap",
        resumeQuotePresent: true,
        resumeQuoteMatched: true,
        jobDescriptionQuotePresent: false,
        jobDescriptionQuoteChecked: true,
        jobDescriptionQuoteMatched: false,
        validSourceEvidence: true,
        anchorOverlapCount: 0,
        anchorFieldsChecked: ["title", "details", "whyItMatters", "steps"],
        anchorFieldsMatched: ["private field", "steps"],
        recommendationText: "private recommendation",
      },
    ],
    jobDescription: "private job text",
    apiKey: "secret",
  } as unknown as Parameters<typeof createSafeAnalysisDiagnostic>[1];
  const diagnostic = createSafeAnalysisDiagnostic("provider_ungrounded_recommendations", metadata);
  assert.deepEqual(diagnostic.groundingCandidates, [
    {
      index: 0,
      rejectionReason: "no_valid_source_evidence",
      resumeQuotePresent: true,
      resumeQuoteMatched: false,
      jobDescriptionQuotePresent: false,
      jobDescriptionQuoteChecked: true,
      jobDescriptionQuoteMatched: false,
      validSourceEvidence: false,
      anchorOverlapCount: 0,
    },
    {
      index: 1,
      rejectionReason: "no_meaningful_anchor_overlap",
      resumeQuotePresent: true,
      resumeQuoteMatched: true,
      jobDescriptionQuotePresent: false,
      jobDescriptionQuoteChecked: true,
      jobDescriptionQuoteMatched: false,
      validSourceEvidence: true,
      anchorOverlapCount: 0,
      anchorFieldsChecked: ["title", "details", "whyItMatters", "steps"],
      anchorFieldsMatched: ["steps"],
    },
  ]);
  assert.doesNotMatch(JSON.stringify(diagnostic), /private|secret/);
});
test("reports known unexpected recommendation aliases without logging arbitrary keys or values", () => {
  const synthetic = {
    title: { text: "private root value" },
    recommendations: [{
      completionChecks: ["private resume wording", "private job wording"],
      confidentialCandidateField: "private personal data",
    }],
  };
  const unexpected = summarizeUnexpectedRecommendationKeys(synthetic);
  assert.deepEqual(unexpected, ["completionChecks"]);
  const diagnostic = createSafeAnalysisDiagnostic("provider_schema_invalid", {
    recommendationUnexpectedKeys: unexpected,
    resumeText: "private resume text",
    jobDescription: "private job description",
    apiKey: "secret",
  } as unknown as Parameters<typeof createSafeAnalysisDiagnostic>[1]);
  assert.deepEqual(diagnostic, {
    category: "provider_schema_invalid",
    recommendationUnexpectedKeys: "completionChecks",
  });
  assert.doesNotMatch(JSON.stringify(diagnostic), /private|secret|confidentialCandidateField/);
});