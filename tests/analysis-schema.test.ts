import assert from "node:assert/strict";
import test from "node:test";
import { analysisSchema, recommendationSchema } from "../lib/analysis-schema.ts";
import { ANALYSIS_SYSTEM_PROMPT, buildAnalysisMessages } from "../lib/analysis-prompt.ts";
import { analyzeAndRankRecommendations, groundAndRankRecommendations, sortRecommendations } from "../lib/analysis-recommendations.ts";
import { GROQ_MAX_COMPLETION_TOKENS, inspectGroqCompletion } from "../lib/groq-completion.ts";
import { summarizeSchemaIssues } from "../lib/analysis-diagnostics.ts";
import { requestAnalysisWithSchemaRetry } from "../lib/analysis-schema-retry.ts";

const evidenceRecommendation = {
  priority: "High",
  jobRelevance: "high",
  gapImportance: "high",
  resumeEvidence: "weekly Excel dashboard",
  jobDescriptionEvidence: "data-backed process improvement",
  title: "Show the reporting work behind your process improvement",
  details: "The resume names an improvement but does not explain the baseline or how it was measured.",
  whyItMatters: "The target operations role asks for data-backed process improvement.",
  steps: ["Check your project notes for the original processing time.", "Add the comparison period and how you measured the change."],
  draftWording: "Reviewed [workflow] using [tool actually used] and reduced processing time from [verified baseline] to [verified result] over [period].",
  completionChecklist: ["Includes a comparable baseline and period.", "Names only tools and actions you actually used."],
  effortEstimate: "30–60 minutes",
  actionType: "add-evidence",
} as const;
const validReport = {
  resumeQualityScore: 74,
  jobMatchScore: 81,
  summary: "The resume clearly describes project work and relevant tools.",
  matchedSkills: ["Figma", "User research"],
  missingSkills: ["Accessibility"],
  strengths: ["The project section names tools and responsibilities."],
  weaknesses: ["Several bullets do not explain outcomes."],
  claimChecks: [],
  recommendations: [evidenceRecommendation],
};

const rahulResume = "Rahul Verma — Growth Analyst. Increased revenue 950% in 3 weeks. Saved $4.8M. Led a global team of 200. AWS Certified Architect. Designed a platform serving 500 million users. No baseline, calculation method, team responsibilities, certification issuer/date, or architecture scope is included.";
const explainedResume = "Maya Rao — Operations Analyst. Built a weekly Excel dashboard using the existing sales export. Over six months, the team reduced average order-processing time from 5 days to 4 days; I documented the baseline and compared the same workflow before and after rollout.";

test("retries one schema-invalid completion with only safe field constraints and accepts a valid correction", async () => {
  const messages = [
    { role: "system" as const, content: "Follow the canonical report contract." },
    { role: "user" as const, content: "SYNTHETIC_RESUME_AND_JOB_SOURCE" },
  ];
  const invalid = {
    ...validReport,
    recommendations: [{ ...evidenceRecommendation, steps: ["1", "2", "3", "4", "5", "6"] }],
  };
  const captured: { role: "system" | "user"; content: string }[][] = [];
  const outputs = [invalid, validReport];
  const result = await requestAnalysisWithSchemaRetry(messages, async (requestMessages) => {
    captured.push(requestMessages.map((message) => ({ ...message })));
    const decoded = outputs.shift();
    assert.ok(decoded);
    return { kind: "complete", decoded, raw: JSON.stringify(decoded), finishReason: "stop" };
  });

  assert.equal(result.kind, "valid");
  assert.equal(captured.length, 2);
  const correction = captured[1].at(-1)?.content ?? "";
  assert.match(correction, /recommendations\.\[\]\.steps \(too_big\)/);
  assert.match(correction, /2–5 concise, meaningful, nonempty strings, each at most 300 characters; prefer 3 steps/);
  assert.doesNotMatch(correction, /SYNTHETIC_RESUME_AND_JOB_SOURCE|weekly Excel dashboard|data-backed process improvement/);
  assert.doesNotMatch(correction, /\[\s*\{/);
});

test("keeps the safe schema error after the single correction is still invalid", async () => {
  const invalid = { ...validReport, recommendations: [{ ...evidenceRecommendation, steps: ["1", "2", "3", "4", "5", "6"] }] };
  let calls = 0;
  const result = await requestAnalysisWithSchemaRetry([], async () => {
    calls += 1;
    return { kind: "complete", decoded: invalid, raw: JSON.stringify(invalid), finishReason: "stop" };
  });
  assert.equal(calls, 2);
  assert.equal(result.kind, "invalid");
  if (result.kind === "invalid") assert.ok(summarizeSchemaIssues(result.issues).includes("recommendations.[].steps:too_big"));
});

test("does not retry provider or network failures", async () => {
  let calls = 0;
  const providerFailure = await requestAnalysisWithSchemaRetry([], async () => {
    calls += 1;
    return { kind: "error", response: Response.json({ error: "provider failure" }, { status: 502 }) };
  });
  assert.equal(providerFailure.kind, "error");
  assert.equal(calls, 1);

  calls = 0;
  await assert.rejects(requestAnalysisWithSchemaRetry([], async () => {
    calls += 1;
    throw new TypeError("network failure");
  }), /network failure/);
  assert.equal(calls, 1);
});

test("a schema-valid correction still fails when its recommendations are not grounded", async () => {
  const ungroundedReport = {
    ...validReport,
    recommendations: [{ ...evidenceRecommendation, resumeEvidence: "invented source quote", jobDescriptionEvidence: null }],
  };
  const invalidFirst = {
    ...validReport,
    recommendations: [{ ...evidenceRecommendation, steps: ["1", "2", "3", "4", "5", "6"] }],
  };
  const outputs = [invalidFirst, ungroundedReport];
  const result = await requestAnalysisWithSchemaRetry([], async () => {
    const decoded = outputs.shift();
    assert.ok(decoded);
    return {
      kind: "complete",
      decoded,
      raw: JSON.stringify(decoded),
      finishReason: "stop",
    };
  });
  assert.equal(result.kind, "valid");
  if (result.kind === "valid") {
    const grounded = analyzeAndRankRecommendations(result.analysis.recommendations, explainedResume, "");
    assert.deepEqual(grounded.recommendations, []);
    assert.equal(grounded.diagnostics.rejectionReason, "no_exact_source_evidence");
  }
});
test("accepts structured role-specific analysis while preserving existing fields and claim reviews", () => {
  assert.equal(analysisSchema.safeParse(validReport).success, true);
  assert.equal(analysisSchema.safeParse({ ...validReport, jobMatchScore: null, missingSkills: [] }).success, true);
  const withClaimReview = { ...validReport, claimChecks: [{ category: "Metric", claim: "Revenue increased 950%", status: "Needs verification", resumeSupport: "The resume states this metric.", reason: "No baseline is provided.", helpfulContext: "Add the source and baseline if accurate." }] };
  assert.equal(analysisSchema.safeParse(withClaimReview).success, true);
});

test("accepts summaries up to 700 characters and rejects longer summaries", () => {
  assert.equal(analysisSchema.safeParse({ ...validReport, summary: "S".repeat(700) }).success, true);
  assert.equal(analysisSchema.safeParse({ ...validReport, summary: "S".repeat(701) }).success, false);
});

test("rejects invalid scores, unknown output fields, and malformed action-plan fields", () => {
  assert.equal(analysisSchema.safeParse({ ...validReport, resumeQualityScore: 101 }).success, false);
  assert.equal(analysisSchema.safeParse({ ...validReport, fabricatedExperience: "leadership" }).success, false);
  assert.equal(analysisSchema.safeParse({ ...validReport, recommendations: [{ ...evidenceRecommendation, effortEstimate: "sometime" }] }).success, false);
  assert.equal(analysisSchema.safeParse({ ...validReport, recommendations: [{ ...evidenceRecommendation, steps: ["Only one step"] }] }).success, false);
  assert.equal(analysisSchema.safeParse({ ...validReport, recommendations: [{ ...evidenceRecommendation, priority: "Urgent" }] }).success, false);
  assert.equal(analysisSchema.safeParse({ ...validReport, recommendations: [{ ...evidenceRecommendation, completionChecks: ["Complete the edit"] }] }).success, false);
});

test("allows five recommendation steps and rejects six", () => {
  const fiveSteps = ["Step one", "Step two", "Step three", "Step four", "Step five"];
  const sixSteps = [...fiveSteps, "Step six"];

  assert.equal(analysisSchema.safeParse({
    ...validReport,
    recommendations: [{ ...evidenceRecommendation, steps: fiveSteps }],
  }).success, true);
  assert.equal(analysisSchema.safeParse({
    ...validReport,
    recommendations: [{ ...evidenceRecommendation, steps: sixSteps }],
  }).success, false);
});

test("rejects empty and whitespace-only recommendation steps and states the prompt constraint", () => {
  assert.equal(analysisSchema.safeParse({
    ...validReport,
    recommendations: [{ ...evidenceRecommendation, steps: ["Write a specific action", ""] }],
  }).success, false);
  assert.equal(analysisSchema.safeParse({
    ...validReport,
    recommendations: [{ ...evidenceRecommendation, steps: ["Write a specific action", "   "] }],
  }).success, false);
  assert.match(ANALYSIS_SYSTEM_PROMPT, /2–5 concise, meaningful action strings/);
  assert.match(ANALYSIS_SYSTEM_PROMPT, /prefer exactly 3 concise steps/);
  assert.match(ANALYSIS_SYSTEM_PROMPT, /Never include an empty string, a whitespace-only string, or an empty array item/);
});

test("requires draftWording to be one nonempty string, including placeholder drafts", () => {
  const groundedDraft = "Built a weekly Excel dashboard.";
  const placeholderDraft = "[Add your verified contribution and outcome here.]";

  assert.equal(analysisSchema.safeParse({
    ...validReport,
    recommendations: [{ ...evidenceRecommendation, draftWording: groundedDraft }],
  }).success, true);
  assert.equal(analysisSchema.safeParse({
    ...validReport,
    recommendations: [{ ...evidenceRecommendation, draftWording: placeholderDraft }],
  }).success, true);

  for (const malformedDraft of [null, [placeholderDraft], { text: placeholderDraft }]) {
    assert.equal(analysisSchema.safeParse({
      ...validReport,
      recommendations: [{ ...evidenceRecommendation, draftWording: malformedDraft }],
    }).success, false);
  }
});

test("rejects incomplete legacy recommendation objects instead of manufacturing report data", () => {
  const legacy = { ...validReport, recommendations: [{ priority: "Medium", title: "Clarify project scope", details: "The project scope is not stated." }] };
  assert.equal(analysisSchema.safeParse(legacy).success, false);
});

test("sorts recommendations from High to Medium to Low while preserving ties", () => {
  const items: Array<{ priority: "High" | "Medium" | "Low"; title: string }> = [
    { ...evidenceRecommendation, priority: "Low", title: "Low" },
    { ...evidenceRecommendation, priority: "High", title: "High one" },
    { ...evidenceRecommendation, priority: "High", title: "High two" },
    { ...evidenceRecommendation, priority: "Medium", title: "Medium" },
  ];
  assert.deepEqual(sortRecommendations(items).map((item) => item.title), ["High one", "High two", "Medium", "Low"]);
});

test("Rahul Verma's unsupported claims are reviewed neutrally without forcing the job-match score down", () => {
  const rahulReport = {
    ...validReport,
    jobMatchScore: 81,
    claimChecks: [
      { category: "Metric", claim: "Increased revenue 950% in 3 weeks", status: "Needs verification", resumeSupport: "The resume states a 950% revenue increase over three weeks.", reason: "No baseline, source, denominator, or attribution is provided.", helpfulContext: "If accurate, add the baseline, measurement source, period, and your specific contribution." },
      { category: "Leadership", claim: "Led a global team of 200", status: "Insufficient supporting detail", resumeSupport: "The resume states a global team size of 200.", reason: "Team scope, responsibilities, and the candidate's role are not described.", helpfulContext: "If accurate, clarify reporting or project scope, responsibilities, and timeframe." },
      { category: "Certification", claim: "AWS Certified Architect", status: "Needs verification", resumeSupport: "The resume names an AWS architect certification.", reason: "The exact credential and current status are not specified.", helpfulContext: "If accurate, give the official credential name, issuer, and current status or date." },
      { category: "Technical claim", claim: "Designed a platform serving 500 million users", status: "Insufficient supporting detail", resumeSupport: "The resume states the platform's reported user scale.", reason: "The technical scope, measurement period, and candidate's design contribution are not described.", helpfulContext: "If accurate, clarify the architecture components you owned, scale measurement, and relevant tools or constraints." },
    ],
  };
  assert.equal(analysisSchema.safeParse(rahulReport).success, true);
  assert.equal(rahulReport.jobMatchScore, 81);
  assert.match(ANALYSIS_SYSTEM_PROMPT, /Never describe a candidate as lying, dishonest, or fabricating/);
  assert.match(ANALYSIS_SYSTEM_PROMPT, /do not lower jobMatchScore solely because a claim needs verification/i);
  const messages = buildAnalysisMessages({ resumeText: rahulResume, jobTitle: "Growth Analyst", company: "Example Co", jobDescription: "A role requiring growth analytics and reporting experience." });
  assert.match(messages[1].content, /Rahul Verma/);
  assert.match(messages[1].content, /950% in 3 weeks/);
});

test("reasonable explained achievements allow evidence-focused and skill-building actions with safe placeholders", () => {
  const skillDevelopment = {
    ...evidenceRecommendation,
    priority: "Medium",
    title: "Build practical accessibility testing experience",
    details: "Accessibility testing is not evidenced in the resume.",
    whyItMatters: "The supplied role calls for accessible product design.",
    steps: ["If you have used accessibility testing, add the project and methods.", "If not, complete a small audit using a public sample site and document findings."],
    draftWording: "After completing [accessibility learning/project], I applied [specific method actually used] to [project you completed].",
    actionType: "develop-skill",
    effortEstimate: "2+ hours",
  };
  const report = { ...validReport, resumeQualityScore: 84, jobMatchScore: 79, strengths: ["The achievement includes a baseline, timeframe, and described contribution."], recommendations: [evidenceRecommendation, skillDevelopment] };
  assert.equal(analysisSchema.safeParse(report).success, true);
  const messages = buildAnalysisMessages({ resumeText: explainedResume, jobTitle: "Operations Analyst", company: "Example Co", jobDescription: "An operations role focused on process improvement and reporting." });
  assert.match(messages[1].content, /from 5 days to 4 days/);
  assert.match(ANALYSIS_SYSTEM_PROMPT, /Not evident in the resume does not mean the candidate lacks a skill/);
  assert.match(ANALYSIS_SYSTEM_PROMPT, /explicit placeholders/);
  assert.match(ANALYSIS_SYSTEM_PROMPT, /Never add unsupported outcomes, percentages, financial results/);
  assert.equal(report.claimChecks.length, 0);
});

test("replaces unsupported draft claims with wording grounded in an exact resume quote", () => {
  const resume = "Built a weekly Excel dashboard using the sales export.";
  const malicious = {
    ...evidenceRecommendation,
    title: "Clarify the Excel dashboard result",
    details: "The Excel dashboard description lacks a verified outcome.",
    resumeEvidence: "Built a weekly Excel dashboard",
    jobDescriptionEvidence: null,
    draftWording: "Saved 45% in two weeks by leading a team of 12.",
  };
  const [grounded] = groundAndRankRecommendations([malicious], resume, "");
  assert.equal(grounded.draftWording, "Built a weekly Excel dashboard [Add only verified context requested by this action, such as your contribution or method.]");
  assert.doesNotMatch(grounded.draftWording, /45%|two weeks|team of 12/);
  assert.equal(grounded.resumeEvidence, "Built a weekly Excel dashboard");
});

test("drops generic recommendations that cannot be anchored to either supplied document", () => {
  const generic = {
    ...evidenceRecommendation,
    title: "Improve your resume",
    details: "Add more detail and use action verbs.",
    resumeEvidence: "Built a weekly Excel dashboard",
    jobDescriptionEvidence: null,
  };
  assert.deepEqual(groundAndRankRecommendations([generic], explainedResume, "An analyst role requiring reporting."), []);
});

test("ranks recommendations deterministically by role relevance, gap importance, and exact evidence", () => {
  const job = "The role requires data-backed process improvement, stakeholder communication, and SQL reporting.";
  const highGap = {
    ...evidenceRecommendation,
    title: "Address process improvement evidence",
    jobRelevance: "high" as const,
    gapImportance: "high" as const,
    resumeEvidence: null,
    jobDescriptionEvidence: "data-backed process improvement",
  };
  const lowerGap = {
    ...evidenceRecommendation,
    title: "Clarify dashboard details",
    jobRelevance: "medium" as const,
    gapImportance: "medium" as const,
    resumeEvidence: "Built a weekly Excel dashboard",
    jobDescriptionEvidence: "SQL reporting",
  };
  const input = [lowerGap, highGap];
  const sorted = groundAndRankRecommendations(input, explainedResume, job);
  assert.deepEqual(sorted.map((item) => item.title), ["Address process improvement evidence", "Clarify dashboard details"]);
  assert.deepEqual(groundAndRankRecommendations(input, explainedResume, job).map((item) => item.title), sorted.map((item) => item.title));
  assert.equal(sorted[0].priority, "High");
  assert.match(sorted[0].draftWording, /\[Add a specific example/);
});

test("uses a completion budget above the previous truncating cap and within the model limit", () => {
  assert.equal(GROQ_MAX_COMPLETION_TOKENS, 16_384);
  assert.ok(GROQ_MAX_COMPLETION_TOKENS > 2_400);
  assert.ok(GROQ_MAX_COMPLETION_TOKENS < 65_536);
});

test("detects truncated, empty, and complete Groq response states without accepting partial JSON", () => {
  assert.deepEqual(inspectGroqCompletion("length", '{"resumeQualityScore": 70'), { kind: "token-limit" });
  assert.deepEqual(inspectGroqCompletion("stop", "  "), { kind: "empty" });
  const complete = inspectGroqCompletion("stop", JSON.stringify(validReport));
  assert.equal(complete.kind, "content");
  if (complete.kind === "content") {
    assert.equal(analysisSchema.safeParse(JSON.parse(complete.content)).success, true);
  }
});

test("accepts only the five exact claim-check category labels", () => {
  const allowedCategories = ["Metric", "Achievement", "Leadership", "Certification", "Technical claim"];
  const claim = {
    claim: "Example claim",
    status: "Needs verification",
    resumeSupport: "The resume states the claim.",
    reason: "Supporting context is limited.",
    helpfulContext: "Add relevant detail if accurate.",
  };

  for (const category of allowedCategories) {
    assert.equal(analysisSchema.safeParse({
      ...validReport,
      claimChecks: [{ ...claim, category }],
    }).success, true, `${category} should be accepted`);
  }
  assert.equal(analysisSchema.safeParse({
    ...validReport,
    claimChecks: [{ ...claim, category: "Performance" }],
  }).success, false);
  assert.match(ANALYSIS_SYSTEM_PROMPT, /exactly match one of these case-sensitive strings/);
  assert.match(ANALYSIS_SYSTEM_PROMPT, /Do not use synonyms, alternate labels, or invented categories/);
});

test("rejects claim-review labels outside the approved neutral statuses", () => {
  const invalid = { ...validReport, claimChecks: [{ category: "Metric", claim: "Raised revenue", status: "Fabricated", resumeSupport: "Not stated", reason: "Unclear", helpfulContext: "Add details" }] };
  assert.equal(analysisSchema.safeParse(invalid).success, false);
});



test("identifies ASCII-hyphen effort estimates as a likely strict-schema failure", () => {
  const modelStyleHyphen = { ...validReport, recommendations: [{ ...evidenceRecommendation, effortEstimate: "15-30 minutes" }] };
  const result = analysisSchema.safeParse(modelStyleHyphen);
  assert.equal(result.success, false);
  const direct = recommendationSchema.safeParse(modelStyleHyphen.recommendations[0]);
  assert.equal(direct.success, false);
  if (!direct.success) {
    const summary = summarizeSchemaIssues(direct.error.issues);
    assert.ok(summary.some((issue) => issue.includes("effortEstimate:invalid_value")), summary.join(","));
  }
  const canonical = { ...validReport, recommendations: [{ ...evidenceRecommendation, effortEstimate: "15–30 minutes" }] };
  assert.equal(analysisSchema.safeParse(canonical).success, true);
});

test("reproduces mismatched title and helpfulContext shapes and accepts the canonical report", () => {
  const validClaim = { category: "Metric", claim: "Revenue grew", status: "Needs verification", resumeSupport: "The resume states revenue grew.", reason: "No baseline is stated.", helpfulContext: "If accurate, add the baseline, timeframe, and measurement source." };
  const malformed = {
    ...validReport,
    title: { text: "Unexpected root title object" },
    claimChecks: [{ ...validClaim, helpfulContext: ["Add the baseline", "Add the source"] }],
    recommendations: [{ ...evidenceRecommendation, title: { text: "Clarify the result" }, extraRecommendationField: "not allowed" }],
  };
  const result = analysisSchema.safeParse(malformed);
  assert.equal(result.success, false);
  if (!result.success) {
    const paths = summarizeSchemaIssues(result.error.issues);
    assert.ok(paths.includes("claimChecks.[].helpfulContext:invalid_type"), paths.join(","));
    assert.ok(paths.includes("recommendations.[].title:invalid_type"), paths.join(","));
    assert.ok(paths.includes("recommendations.[]:unrecognized_keys"), paths.join(","));
    assert.ok(paths.includes("<root>:unrecognized_keys"), paths.join(","));
  }
  assert.equal(analysisSchema.safeParse(validReport).success, true);
  assert.match(ANALYSIS_SYSTEM_PROMPT, /Do not add a root-level title/);
  assert.match(ANALYSIS_SYSTEM_PROMPT, /helpfulContext \(one string, not an array or object\)/);
  assert.match(ANALYSIS_SYSTEM_PROMPT, /title is a plain string, never an object/);
  assert.match(ANALYSIS_SYSTEM_PROMPT, /completionChecklist \(not completionChecks\)/);
});
test("normalizes case and whitespace for exact evidence quotes but rejects paraphrases", () => {
  const resume = "Built a weekly sales dashboard for regional operations.";
  const normalized = analyzeAndRankRecommendations([{
    ...evidenceRecommendation,
    resumeEvidence: " BUILT\t a weekly\nsales dashboard for regional operations. ",
    jobDescriptionEvidence: null,
    title: "Clarify dashboard details",
    details: "Add appropriate measurement context.",
  }], resume, "");
  assert.equal(normalized.recommendations.length, 1);
  assert.equal(normalized.diagnostics.resumeQuoteMismatchCount, 0);

  const paraphrase = analyzeAndRankRecommendations([{
    ...evidenceRecommendation,
    resumeEvidence: "Created a weekly sales dashboard for regional operations.",
    jobDescriptionEvidence: null,
  }], resume, "");
  assert.deepEqual(paraphrase.recommendations, []);
  assert.equal(paraphrase.diagnostics.rejectedNoEvidence, 1);
  assert.equal(paraphrase.diagnostics.resumeQuoteMismatchCount, 1);
  assert.doesNotMatch(JSON.stringify(paraphrase.diagnostics), /Built|Created|weekly sales dashboard/);
});

test("checks valid resume and job-description quotations independently", () => {
  const resume = "Built a weekly sales dashboard for regional operations.";
  const job = "The role needs weekly sales reporting and dashboard review.";
  const resumeEvidenceResult = analyzeAndRankRecommendations([{
    ...evidenceRecommendation,
    resumeEvidence: "BUILT a weekly sales dashboard",
    jobDescriptionEvidence: "A made-up job requirement",
    title: "Clarify dashboard details",
    details: "Add appropriate measurement context.",
  }], resume, job);
  assert.equal(resumeEvidenceResult.recommendations.length, 1);
  assert.equal(resumeEvidenceResult.diagnostics.resumeQuoteMismatchCount, 0);
  assert.equal(resumeEvidenceResult.diagnostics.jobDescriptionQuoteMismatchCount, 1);
  assert.equal(resumeEvidenceResult.candidateDiagnostics[0].resumeQuoteMatched, true);
  assert.equal(resumeEvidenceResult.candidateDiagnostics[0].jobDescriptionQuotePresent, true);
  assert.equal(resumeEvidenceResult.candidateDiagnostics[0].jobDescriptionQuoteChecked, true);
  assert.equal(resumeEvidenceResult.candidateDiagnostics[0].jobDescriptionQuoteMatched, false);

  const jobEvidenceResult = analyzeAndRankRecommendations([{
    ...evidenceRecommendation,
    resumeEvidence: "A made-up resume statement",
    jobDescriptionEvidence: "weekly sales reporting",
    title: "Clarify project context",
    details: "Add scope and measurement information.",
    whyItMatters: "Explain how the role requirement applies.",
    steps: ["Add context for weekly sales reporting.", "Describe the relevant workflow."],
  }], resume, job);
  assert.equal(jobEvidenceResult.recommendations.length, 1);
  assert.equal(jobEvidenceResult.diagnostics.resumeQuoteMismatchCount, 1);
  assert.equal(jobEvidenceResult.diagnostics.jobDescriptionQuoteMismatchCount, 0);
  assert.equal(jobEvidenceResult.candidateDiagnostics[0].resumeQuoteMatched, false);
  assert.equal(jobEvidenceResult.candidateDiagnostics[0].jobDescriptionQuoteMatched, true);
  assert.deepEqual(jobEvidenceResult.candidateDiagnostics[0].anchorFieldsMatched, ["steps"]);
});

test("uses whyItMatters and steps as anchors but rejects unrelated wording", () => {
  const resume = "Built a weekly sales dashboard for regional operations.";
  const base = {
    ...evidenceRecommendation,
    resumeEvidence: "weekly sales dashboard",
    jobDescriptionEvidence: null,
    title: "Clarify project context",
    details: "State the scope and how progress was tracked.",
    whyItMatters: "Clear context makes the recommendation easier to evaluate.",
    steps: ["Review available project notes.", "Add information only if accurate."],
  };
  const whyAnchor = analyzeAndRankRecommendations([{
    ...base,
    whyItMatters: "The weekly sales dashboard work supports this action.",
  }], resume, "");
  assert.equal(whyAnchor.recommendations.length, 1);
  assert.deepEqual(whyAnchor.candidateDiagnostics[0].anchorFieldsMatched, ["whyItMatters"]);
  assert.ok(whyAnchor.candidateDiagnostics[0].anchorOverlapCount > 0);

  const stepAnchor = analyzeAndRankRecommendations([{
    ...base,
    steps: ["Add detail about the weekly sales dashboard.", "Keep the description factual."],
  }], resume, "");
  assert.equal(stepAnchor.recommendations.length, 1);
  assert.deepEqual(stepAnchor.candidateDiagnostics[0].anchorFieldsMatched, ["steps"]);

  const noAnchor = analyzeAndRankRecommendations([base], resume, "");
  assert.deepEqual(noAnchor.recommendations, []);
  assert.deepEqual([noAnchor.diagnostics.rejectedNoEvidence, noAnchor.diagnostics.rejectedNoAnchor, noAnchor.diagnostics.groundedCount], [0, 1, 0]);
  assert.doesNotMatch(JSON.stringify(noAnchor.diagnostics), /weekly|sales|dashboard/);
});

test("rejects recommendations without a valid source quotation", () => {
  const result = analyzeAndRankRecommendations([{
    ...evidenceRecommendation,
    resumeEvidence: null,
    jobDescriptionEvidence: "A fabricated job quote",
  }], "A source without the supplied quotation.", "A job description without that quote.");
  assert.deepEqual(result.recommendations, []);
  assert.deepEqual([result.diagnostics.rejectedNoEvidence, result.diagnostics.rejectedNoAnchor, result.diagnostics.groundedCount], [1, 0, 0]);
  assert.doesNotMatch(JSON.stringify(result.diagnostics), /fabricated|source without/);
});

test("accepts a legitimate resume and job-description grounded recommendation with clean diagnostics", () => {
  const job = "The role needs data-backed process improvement and reporting.";
  const result = analyzeAndRankRecommendations([evidenceRecommendation], explainedResume, job);
  assert.equal(result.recommendations.length, 1);
  assert.deepEqual(result.diagnostics, {
    candidateCount: 1,
    groundedCount: 1,
    rejectedNoEvidence: 0,
    rejectedNoAnchor: 0,
    resumeQuoteMismatchCount: 0,
    jobDescriptionQuoteMismatchCount: 0,
    rejectionReason: null,
  });
});

test("distinguishes missing exact quotes from an exact quote without a matching action anchor", () => {
  const falseQuote = {
    ...evidenceRecommendation,
    resumeEvidence: "Invented quotation absent from resume",
    jobDescriptionEvidence: null,
  };
  const noQuoteMatch = analyzeAndRankRecommendations([falseQuote], explainedResume, "");
  assert.deepEqual(noQuoteMatch.recommendations, []);
  assert.equal(noQuoteMatch.diagnostics.rejectionReason, "no_exact_source_evidence");
  assert.equal(noQuoteMatch.diagnostics.resumeQuoteMismatchCount, 1);
  assert.equal(noQuoteMatch.diagnostics.rejectedNoEvidence, 1);

  const unrelatedAction = {
    ...evidenceRecommendation,
    title: "Improve your resume",
    details: "Add more detail and use action verbs.",
    resumeEvidence: "Built a weekly Excel dashboard",
    jobDescriptionEvidence: null,
  };
  const noAnchor = analyzeAndRankRecommendations([unrelatedAction], explainedResume, "");
  assert.deepEqual(noAnchor.recommendations, []);
  assert.equal(noAnchor.diagnostics.rejectionReason, "no_relevant_anchor");
  assert.equal(noAnchor.diagnostics.rejectedNoAnchor, 1);
  assert.equal(noAnchor.diagnostics.resumeQuoteMismatchCount, 0);
});

test("classifies candidate quote presence, quote matches, anchor overlap, and anchor fields without changing rejection decisions", () => {
  const resume = "Built a weekly sales dashboard for regional operations.";
  const job = "The role needs weekly sales reporting and dashboard review.";
  const candidates = [
    {
      ...evidenceRecommendation,
      resumeEvidence: null,
      jobDescriptionEvidence: null,
      title: "Improve your resume",
      details: "Add more information.",
      whyItMatters: "This improves your application.",
      steps: ["Review the bullets.", "Use accurate details."],
    },
    {
      ...evidenceRecommendation,
      resumeEvidence: "A paraphrased sales chart",
      jobDescriptionEvidence: "A made-up job requirement",
      title: "Improve your resume",
      details: "Add more information.",
      whyItMatters: "This improves your application.",
      steps: ["Review the bullets.", "Use accurate details."],
    },
    {
      ...evidenceRecommendation,
      resumeEvidence: "weekly sales dashboard",
      jobDescriptionEvidence: null,
      title: "Improve your resume",
      details: "Add more information.",
      whyItMatters: "This improves your application.",
      steps: ["Review the bullets.", "Use accurate details."],
    },
  ];
  const result = analyzeAndRankRecommendations(candidates, resume, job);
  assert.deepEqual(result.candidateDiagnostics, [
    {
      index: 0,
      rejectionReason: "no_valid_source_evidence",
      resumeQuotePresent: false,
      resumeQuoteMatched: false,
      jobDescriptionQuotePresent: false,
      jobDescriptionQuoteChecked: true,
      jobDescriptionQuoteMatched: false,
      validSourceEvidence: false,
      anchorOverlapCount: 0,
      anchorFieldsChecked: [],
      anchorFieldsMatched: [],
    },
    {
      index: 1,
      rejectionReason: "no_valid_source_evidence",
      resumeQuotePresent: true,
      resumeQuoteMatched: false,
      jobDescriptionQuotePresent: true,
      jobDescriptionQuoteChecked: true,
      jobDescriptionQuoteMatched: false,
      validSourceEvidence: false,
      anchorOverlapCount: 0,
      anchorFieldsChecked: [],
      anchorFieldsMatched: [],
    },
    {
      index: 2,
      rejectionReason: "no_meaningful_anchor_overlap",
      resumeQuotePresent: true,
      resumeQuoteMatched: true,
      jobDescriptionQuotePresent: false,
      jobDescriptionQuoteChecked: true,
      jobDescriptionQuoteMatched: false,
      validSourceEvidence: true,
      anchorOverlapCount: 0,
      anchorFieldsChecked: ["title", "details", "whyItMatters", "steps"],
      anchorFieldsMatched: [],
    },
  ]);
  assert.deepEqual(result.recommendations, []);
  assert.doesNotMatch(JSON.stringify(result.candidateDiagnostics), /weekly sales dashboard|paraphrased|made-up job requirement/);
});
test("classifies a batch containing both evidence-quote and anchor failures as mixed", () => {
  const wrongQuote = { ...evidenceRecommendation, resumeEvidence: "Not in the source", jobDescriptionEvidence: null };
  const noAnchor = {
    ...evidenceRecommendation,
    title: "Improve your resume",
    details: "Add more detail and use action verbs.",
    resumeEvidence: "Built a weekly Excel dashboard",
    jobDescriptionEvidence: null,
  };
  const result = analyzeAndRankRecommendations([wrongQuote, noAnchor], explainedResume, "");
  assert.deepEqual(result.recommendations, []);
  assert.equal(result.diagnostics.rejectionReason, "mixed_rejections");
  assert.equal(result.diagnostics.rejectedNoEvidence, 1);
  assert.equal(result.diagnostics.rejectedNoAnchor, 1);
});