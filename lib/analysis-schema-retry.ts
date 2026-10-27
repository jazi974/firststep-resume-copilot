import { analysisSchema } from "./analysis-schema.ts";
import { summarizeSchemaIssues } from "./analysis-diagnostics.ts";

export type AnalysisMessage = { role: "system" | "user"; content: string };
export type AnalysisCompletionAttempt =
  | { kind: "complete"; decoded: unknown; raw: string; finishReason?: string }
  | { kind: "error"; response: Response };
export type SchemaRetryResult =
  | { kind: "valid"; analysis: typeof analysisSchema._output; raw: string; finishReason?: string }
  | { kind: "invalid"; decoded: unknown; raw: string; finishReason?: string; issues: readonly unknown[] }
  | { kind: "error"; response: Response };

const FIELD_CONSTRAINTS: Record<string, string> = {
  "<root>": "return exactly the documented root report fields and no extra keys",
  resumeQualityScore: "integer from 0 to 100",
  jobMatchScore: "integer from 0 to 100, or null",
  summary: "nonempty summary string, at most 500 characters",
  matchedSkills: "array of at most 20 nonempty strings, each at most 80 characters",
  missingSkills: "array of at most 20 nonempty strings, each at most 80 characters",
  strengths: "array of at most 8 nonempty strings, each at most 350 characters",
  weaknesses: "array of at most 8 nonempty strings, each at most 350 characters",
  claimChecks: "array of at most 8 claim-check objects",
  "claimChecks.[]": "exact claim-check fields only; strings must be nonempty and within the prompt limits",
  "claimChecks.[].category": "exactly Metric, Achievement, Leadership, Certification, or Technical claim",
  "claimChecks.[].claim": "nonempty string, at most 220 characters",
  "claimChecks.[].status": "exactly Needs verification or Insufficient supporting detail",
  "claimChecks.[].resumeSupport": "nonempty string, at most 350 characters",
  "claimChecks.[].reason": "nonempty string, at most 300 characters",
  "claimChecks.[].helpfulContext": "one nonempty string, at most 350 characters",
  recommendations: "array of 1 to 5 recommendation objects",
  "recommendations.[]": "exact recommendation fields only; use the canonical names from the original output contract",
  "recommendations.[].priority": "exactly High, Medium, or Low",
  "recommendations.[].jobRelevance": "exactly high, medium, low, or general",
  "recommendations.[].gapImportance": "exactly high, medium, or low",
  "recommendations.[].resumeEvidence": "exact short resume quotation or null",
  "recommendations.[].jobDescriptionEvidence": "exact short job-description quotation or null",
  "recommendations.[].title": "nonempty string, at most 120 characters",
  "recommendations.[].details": "nonempty string, at most 450 characters",
  "recommendations.[].whyItMatters": "nonempty string, at most 350 characters",
  "recommendations.[].steps": "2–5 concise, meaningful, nonempty strings, each at most 300 characters; prefer 3 steps",
  "recommendations.[].draftWording": "one nonempty plain JSON string, at most 500 characters; preserve verified evidence or placeholders",
  "recommendations.[].completionChecklist": "2–5 nonempty strings, each at most 180 characters",
  "recommendations.[].effortEstimate": "exactly 15–30 minutes, 30–60 minutes, 1–2 hours, or 2+ hours",
  "recommendations.[].actionType": "exactly add-evidence or develop-skill",
};

/** Build a correction containing only sanitized failing paths and known constraints. */
export function buildSchemaCorrection(issues: readonly unknown[]) {
  const constraints = summarizeSchemaIssues(issues).map((summary) => {
    const separator = summary.lastIndexOf(":");
    const path = separator >= 0 ? summary.slice(0, separator) : "<root>";
    const code = separator >= 0 ? summary.slice(separator + 1) : "other";
    return `${path} (${code}): ${FIELD_CONSTRAINTS[path] ?? "follow the field's documented type and limits from the original output contract"}`;
  });
  return `Regenerate the complete JSON report. Correct the following schema failures while keeping every factual statement grounded in the supplied materials. Do not add unsupported claims.\n${constraints.join("\n")}`;
}

/** Retry exactly once, and only after a parsed provider response fails the strict report schema. */
export async function requestAnalysisWithSchemaRetry(
  messages: readonly AnalysisMessage[],
  request: (messages: readonly AnalysisMessage[]) => Promise<AnalysisCompletionAttempt>,
): Promise<SchemaRetryResult> {
  const first = await request(messages);
  if (first.kind === "error") return first;
  const firstParsed = analysisSchema.safeParse(first.decoded);
  if (firstParsed.success) return { kind: "valid", analysis: firstParsed.data, raw: first.raw, finishReason: first.finishReason };

  const correctedMessages: AnalysisMessage[] = [
    ...messages,
    { role: "user", content: buildSchemaCorrection(firstParsed.error.issues) },
  ];
  const retry = await request(correctedMessages);
  if (retry.kind === "error") return retry;
  const retryParsed = analysisSchema.safeParse(retry.decoded);
  if (retryParsed.success) return { kind: "valid", analysis: retryParsed.data, raw: retry.raw, finishReason: retry.finishReason };
  return { kind: "invalid", decoded: retry.decoded, raw: retry.raw, finishReason: retry.finishReason, issues: retryParsed.error.issues };
}
