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
};

const SAFE_FINISH_REASONS = new Set(["length", "max_tokens", "max_completion_tokens", "stop", "content_filter", "tool_calls", "function_call"]);

/** Return only explicitly allowlisted, non-content metadata for server logs. */
export function createSafeAnalysisDiagnostic(category: AnalysisDiagnosticCategory, metadata: DiagnosticMetadata = {}) {
  const safe: Record<string, string | number> = { category };
  if (Number.isInteger(metadata.status) && metadata.status! >= 100 && metadata.status! <= 599) safe.status = metadata.status!;
  if (Number.isInteger(metadata.responseLength) && metadata.responseLength! >= 0) safe.responseLength = metadata.responseLength!;
  if (metadata.model && /^[A-Za-z0-9._-]{1,50}\/[A-Za-z0-9._-]{1,50}$/.test(metadata.model)) safe.model = metadata.model;
  if (metadata.finishReason) {
    const reason = metadata.finishReason.toLowerCase();
    safe.finishReason = SAFE_FINISH_REASONS.has(reason) ? reason : "other";
  }
  return safe;
}

export function logAnalysisDiagnostic(category: AnalysisDiagnosticCategory, metadata: DiagnosticMetadata = {}) {
  console.error("[analysis-diagnostic]", JSON.stringify(createSafeAnalysisDiagnostic(category, metadata)));
}