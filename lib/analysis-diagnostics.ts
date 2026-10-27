export const ANALYSIS_DIAGNOSTIC_CATEGORIES = [
  "configuration_missing_api_key",
  "provider_http_error",
  "provider_timeout",
  "provider_network_error",
  "provider_unreadable_response",
  "provider_truncated_output",
  "provider_empty_output",
  "provider_invalid_json",
  "provider_schema_invalid",
  "provider_ungrounded_recommendations",
  "unexpected_error",
] as const;

export type AnalysisDiagnosticCategory = typeof ANALYSIS_DIAGNOSTIC_CATEGORIES[number];
type DiagnosticMetadata = {
  status?: number;
  model?: string;
  responseLength?: number;
  finishReason?: string;
  schemaIssues?: readonly unknown[];
  groundingReason?: "no_exact_source_evidence" | "no_relevant_anchor" | "mixed_rejections";
  candidateCount?: number;
  rejectedNoEvidence?: number;
  rejectedNoAnchor?: number;
  resumeQuoteMismatchCount?: number;
  jobDescriptionQuoteMismatchCount?: number;
  recommendationUnexpectedKeys?: readonly unknown[];
  groundingCandidates?: readonly unknown[];
};

const SAFE_FINISH_REASONS = new Set(["length", "max_tokens", "max_completion_tokens", "stop", "content_filter", "tool_calls", "function_call"]);
const SAFE_SCHEMA_FIELDS = new Set([
  "resumeQualityScore", "jobMatchScore", "summary", "matchedSkills", "missingSkills", "strengths", "weaknesses",
  "claimChecks", "category", "claim", "status", "resumeSupport", "reason", "helpfulContext", "recommendations",
  "priority", "jobRelevance", "gapImportance", "resumeEvidence", "jobDescriptionEvidence", "title", "details",
  "whyItMatters", "steps", "draftWording", "completionChecklist", "effortEstimate", "actionType",
]);
const SAFE_SCHEMA_CODES = new Set([
  "invalid_type", "too_small", "too_big", "invalid_format", "unrecognized_keys", "invalid_union", "invalid_value", "custom",
]);

/** Summarize schema paths and Zod issue codes without recording invalid values. */
export function summarizeSchemaIssues(issues: readonly unknown[]) {
  const summaries = new Set<string>();
  const visit = (items: readonly unknown[]) => {
    for (const candidate of items) {
      if (!candidate || typeof candidate !== "object") continue;
      const issue = candidate as { path?: unknown; code?: unknown; errors?: unknown };
      const path = Array.isArray(issue.path) ? issue.path.map((part) =>
        typeof part === "number" && Number.isInteger(part) ? "[]" :
          typeof part === "string" && SAFE_SCHEMA_FIELDS.has(part) ? part : "unknown").join(".") : "";
      const code = typeof issue.code === "string" && SAFE_SCHEMA_CODES.has(issue.code) ? issue.code : "other";
      summaries.add(`${path || "<root>"}:${code}`);
      if (Array.isArray(issue.errors)) for (const nested of issue.errors) if (Array.isArray(nested)) visit(nested);
    }
  };
  visit(issues);
  return Array.from(summaries).slice(0, 8);
}

const CANONICAL_RECOMMENDATION_KEYS = new Set([
  "priority", "jobRelevance", "gapImportance", "resumeEvidence", "jobDescriptionEvidence", "title", "details",
  "whyItMatters", "steps", "draftWording", "completionChecklist", "effortEstimate", "actionType",
]);
const KNOWN_RECOMMENDATION_ALIASES = new Set([
  "completionChecks", "actionSteps", "suggestedWording", "estimatedEffort", "evidence", "rationale", "gap", "skillGap", "impact", "nextSteps",
]);

/** Report only known recommendation-key aliases; ignore arbitrary keys and every field value. */
export function summarizeUnexpectedRecommendationKeys(decoded: unknown) {
  if (!decoded || typeof decoded !== "object" || !("recommendations" in decoded)) return [] as string[];
  const recommendations = (decoded as { recommendations?: unknown }).recommendations;
  if (!Array.isArray(recommendations)) return [] as string[];
  const found = new Set<string>();
  for (const recommendation of recommendations) {
    if (!recommendation || typeof recommendation !== "object" || Array.isArray(recommendation)) continue;
    for (const key of Object.keys(recommendation)) {
      if (!CANONICAL_RECOMMENDATION_KEYS.has(key) && KNOWN_RECOMMENDATION_ALIASES.has(key)) found.add(key);
    }
  }
  return Array.from(found).slice(0, 8);
}
/** Return only explicitly allowlisted, non-content metadata for server logs. */
export function createSafeAnalysisDiagnostic(category: AnalysisDiagnosticCategory, metadata: DiagnosticMetadata = {}) {
  const safe: Record<string, unknown> = { category };
  if (Number.isInteger(metadata.status) && metadata.status! >= 100 && metadata.status! <= 599) safe.status = metadata.status!;
  if (Number.isInteger(metadata.responseLength) && metadata.responseLength! >= 0) safe.responseLength = metadata.responseLength!;
  if (metadata.model && /^[A-Za-z0-9._-]{1,50}\/[A-Za-z0-9._-]{1,50}$/.test(metadata.model)) safe.model = metadata.model;
  if (metadata.finishReason) {
    const reason = metadata.finishReason.toLowerCase();
    safe.finishReason = SAFE_FINISH_REASONS.has(reason) ? reason : "other";
  }
  if (metadata.schemaIssues?.length) {
    const issues = metadata.schemaIssues.filter((issue): issue is string => typeof issue === "string")
      .filter((issue) => /^[A-Za-z.[\]<>]+:(invalid_type|too_small|too_big|invalid_format|unrecognized_keys|invalid_union|invalid_value|custom|other)$/.test(issue))
      .slice(0, 8);
    if (issues.length) safe.schemaIssues = issues.join(",");
  }
  if (metadata.groundingReason && ["no_exact_source_evidence", "no_relevant_anchor", "mixed_rejections"].includes(metadata.groundingReason)) {
    safe.groundingReason = metadata.groundingReason;
  }
  for (const key of ["candidateCount", "rejectedNoEvidence", "rejectedNoAnchor", "resumeQuoteMismatchCount", "jobDescriptionQuoteMismatchCount"] as const) {
    const count = metadata[key];
    if (Number.isInteger(count) && count! >= 0 && count! <= 5) safe[key] = count!;
  }
  if (metadata.recommendationUnexpectedKeys?.length) {
    const keys = metadata.recommendationUnexpectedKeys
      .filter((key): key is string => typeof key === "string" && KNOWN_RECOMMENDATION_ALIASES.has(key))
      .slice(0, 8);
    if (keys.length) safe.recommendationUnexpectedKeys = keys.join(",");
  }
  if (metadata.groundingCandidates?.length) {
    const allowedAnchorFields = new Set(["title", "details", "whyItMatters", "steps"]);
    const allowedRejections = new Set(["no_valid_source_evidence", "no_meaningful_anchor_overlap"]);
    const candidates = metadata.groundingCandidates.slice(0, 5).flatMap((candidate) => {
      if (!candidate || typeof candidate !== "object") return [];
      const source = candidate as Record<string, unknown>;
      if (!Number.isInteger(source.index) || (source.index as number) < 0 || (source.index as number) > 4) return [];
      const result: Record<string, unknown> = { index: source.index };
      if (source.rejectionReason === null || (typeof source.rejectionReason === "string" && allowedRejections.has(source.rejectionReason))) {
        result.rejectionReason = source.rejectionReason;
      }
      for (const key of ["resumeQuotePresent", "resumeQuoteMatched", "jobDescriptionQuotePresent", "jobDescriptionQuoteChecked", "jobDescriptionQuoteMatched", "validSourceEvidence"] as const) {
        if (typeof source[key] === "boolean") result[key] = source[key];
      }
      if (Number.isInteger(source.anchorOverlapCount) && (source.anchorOverlapCount as number) >= 0 && (source.anchorOverlapCount as number) <= 100) {
        result.anchorOverlapCount = source.anchorOverlapCount;
      }
      for (const key of ["anchorFieldsChecked", "anchorFieldsMatched"] as const) {
        if (!Array.isArray(source[key])) continue;
        const fields = source[key].filter((field): field is string => typeof field === "string" && allowedAnchorFields.has(field)).slice(0, 4);
        if (fields.length) result[key] = fields;
      }
      return [result];
    });
    if (candidates.length) safe.groundingCandidates = candidates;
  }
  return safe;
}

export function logAnalysisDiagnostic(category: AnalysisDiagnosticCategory, metadata: DiagnosticMetadata = {}) {
  console.error("[analysis-diagnostic]", JSON.stringify(createSafeAnalysisDiagnostic(category, metadata)));
}
