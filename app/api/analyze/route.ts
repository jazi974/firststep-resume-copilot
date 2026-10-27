import { requestAnalysisWithSchemaRetry } from "../../../lib/analysis-schema-retry";
import { analyzeAndRankRecommendations } from "../../../lib/analysis-recommendations";
import { GROQ_MAX_COMPLETION_TOKENS, inspectGroqCompletion } from "../../../lib/groq-completion";
import { buildAnalysisMessages } from "../../../lib/analysis-prompt";
import { getOptionalTextFields } from "../../../lib/analysis-request";
import { extractResumeText } from "../../../lib/extract-resume";
import {
  ANALYZE_RATE_LIMIT_WINDOW_MS,
  analysisRateLimiter,
  checkContentLength,
  configuredCharacterLimit,
  getClientRateLimitKey,
  isSameOriginRequest,
  readBoundedRequestBody,
  validateAnalysisTextLimits,
} from "../../../lib/api-protection";
import { mapGroqProviderError } from "../../../lib/groq-errors";
import { logAnalysisDiagnostic, summarizeSchemaIssues, summarizeUnexpectedRecommendationKeys } from "../../../lib/analysis-diagnostics";
import { isResumeFileTooLarge, MAX_ANALYSIS_REQUEST_BYTES, MAX_RESUME_FILE_BYTES } from "../../../lib/upload-limits";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_RESUME_CHARS = configuredCharacterLimit(process.env.ANALYZE_MAX_RESUME_CHARS, 8_000, 12_000);
const MAX_JOB_CHARS = configuredCharacterLimit(process.env.ANALYZE_MAX_JOB_DESCRIPTION_CHARS, 4_000, 6_000);
const DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b";
const GROQ_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions";

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

async function readProviderError(response: Response) {
  try {
    const body = await response.json() as { error?: { code?: unknown; type?: unknown; message?: unknown } };
    return {
      code: String(body.error?.code ?? ""),
      type: String(body.error?.type ?? ""),
      message: String(body.error?.message ?? ""),
    };
  } catch {
    return { code: "", type: "", message: "" };
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return jsonError("This analysis request could not be verified. Reload FirstStep and try again.", 403);
  }

  const clientKey = getClientRateLimitKey(request);
  if (!clientKey) {
    return jsonError("We could not verify the request source. Please try again later.", 503);
  }
  const rateLimit = analysisRateLimiter.consume(clientKey);
  if (!rateLimit.allowed) {
    return Response.json(
      { error: "You have reached the analysis limit for now. Please wait and try again later." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    logAnalysisDiagnostic("configuration_missing_api_key");
    return jsonError("Resume analysis is not configured. Add GROQ_API_KEY to the server environment and restart the app.", 503);
  }

  const declaredLength = checkContentLength(request.headers.get("content-length"), MAX_ANALYSIS_REQUEST_BYTES);
  if (declaredLength === "too-large") {
    return jsonError("This request is too large. Keep the resume at 4 MiB or smaller and shorten any extra form text.", 413);
  }
  if (declaredLength === "invalid") return jsonError("We could not read that upload. Please try choosing your file again.", 400);

  let form: FormData;
  try {
    const body = await readBoundedRequestBody(request, MAX_ANALYSIS_REQUEST_BYTES);
    const headers = new Headers(request.headers);
    headers.delete("content-length");
    form = await new Request(request.url, { method: "POST", headers, body }).formData();
  } catch (error) {
    if (error instanceof Error && error.message === "body-too-large") {
      return jsonError("This request is too large. Keep the resume at 4 MiB or smaller and shorten any extra form text.", 413);
    }
    return jsonError("We could not read that upload. Please choose a PDF or DOCX file and try again.", 400);
  }

  const candidate = form.get("resume");
  if (!(candidate instanceof File) || candidate.size === 0) {
    return jsonError("Choose a PDF or DOCX resume before starting the analysis.", 400);
  }
  if (isResumeFileTooLarge(candidate.size)) {
    return jsonError("Your resume must be 4 MiB or smaller.", 413);
  }

  const filename = candidate.name.toLowerCase();
  if (!filename.endsWith(".pdf") && !filename.endsWith(".docx")) {
    return jsonError("Only PDF and DOCX resumes are supported.", 415);
  }

  const textFields = getOptionalTextFields(form, ["jobTitle", "company", "jobDescription"]);
  if (!textFields) {
    return jsonError("Job title, company, and job description must be text fields.", 400);
  }
  const [jobTitle, company, jobDescription] = textFields;
  if (jobTitle.length > 160 || company.length > 160) {
    return jsonError("Keep the job title and company name under 160 characters each.", 400);
  }
  if (validateAnalysisTextLimits("", jobDescription, MAX_RESUME_CHARS, MAX_JOB_CHARS) === "job-description-too-large") {
    return jsonError(`The job description is too long. Please keep it under ${MAX_JOB_CHARS.toLocaleString()} characters.`, 413);
  }
  if (jobDescription && jobDescription.length < 40) {
    return jsonError("Add at least 40 characters to the job description, or leave it blank for a general resume review.", 400);
  }

  let resumeText: string;
  try {
    const bytes = Buffer.from(await candidate.arrayBuffer());
    resumeText = await extractResumeText(candidate.name, bytes);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return jsonError(
      message.includes("valid PDF") || message.includes("valid DOCX") || message.includes("safe processing limit")
        ? message
        : "We could not extract text from this file. Try another PDF or DOCX, or check that the PDF is not password-protected.",
      422,
    );
  }

  if (resumeText.replace(/\s/g, "").length < 80) {
    return jsonError("We found very little selectable text. If this is a scanned image PDF, save an OCR-readable copy and try again.", 422);
  }
  if (validateAnalysisTextLimits(resumeText, "", MAX_RESUME_CHARS, MAX_JOB_CHARS) === "resume-too-large") {
    return jsonError(`The extracted resume text is too long for one analysis. Please keep it under ${MAX_RESUME_CHARS.toLocaleString()} characters.`, 413);
  }

  const model = process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;
  const messages = buildAnalysisMessages({ resumeText, jobTitle, company, jobDescription });
  const providerDeadline = Date.now() + 55_000;

  const requestCompletion = async (requestMessages: readonly { role: "system" | "user"; content: string }[]) => {
    let response: Response;
    try {
      response = await fetch(GROQ_CHAT_COMPLETIONS_URL, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + apiKey,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(Math.max(1, providerDeadline - Date.now())),
        body: JSON.stringify({
          model,
          max_completion_tokens: GROQ_MAX_COMPLETION_TOKENS,
          response_format: { type: "json_object" },
          messages: requestMessages,
        }),
      });
    } catch (error) {
      const timedOut = error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name);
      logAnalysisDiagnostic(timedOut ? "provider_timeout" : "provider_network_error", { model });
      return { kind: "error" as const, response: jsonError("We could not reach Groq to complete the analysis. Please try again in a moment.", 502) };
    }

    if (!response.ok) {
      logAnalysisDiagnostic("provider_http_error", { status: response.status, model });
      const provider = await readProviderError(response);
      const mapped = mapGroqProviderError(response.status, provider.code, provider.type, provider.message);
      return { kind: "error" as const, response: jsonError(mapped.message, mapped.status) };
    }

    let completion: { choices?: { finish_reason?: unknown; message?: { content?: unknown } }[] };
    try {
      completion = await response.json() as { choices?: { finish_reason?: unknown; message?: { content?: unknown } }[] };
    } catch {
      logAnalysisDiagnostic("provider_unreadable_response", { status: response.status, model });
      return { kind: "error" as const, response: jsonError("Groq returned an unreadable response. Please try again.", 502) };
    }
    const choice = completion.choices?.[0];
    const inspected = inspectGroqCompletion(choice?.finish_reason, choice?.message?.content);
    if (inspected.kind === "token-limit") {
      logAnalysisDiagnostic("provider_truncated_output", { model, responseLength: typeof choice?.message?.content === "string" ? choice.message.content.length : 0, finishReason: typeof choice?.finish_reason === "string" ? choice.finish_reason : undefined });
      return { kind: "error" as const, response: jsonError("Groq stopped before finishing the report because it reached the output limit. Please retry; if this continues, shorten the resume or job description.", 502) };
    }
    if (inspected.kind === "empty") {
      logAnalysisDiagnostic("provider_empty_output", { model, responseLength: 0, finishReason: typeof choice?.finish_reason === "string" ? choice.finish_reason : undefined });
      return { kind: "error" as const, response: jsonError("The analysis response was empty or incomplete. Please try again.", 502) };
    }

    const raw = inspected.content;
    let decoded: unknown;
    try {
      decoded = JSON.parse(raw);
    } catch {
      logAnalysisDiagnostic("provider_invalid_json", { model, responseLength: raw.length, finishReason: typeof choice?.finish_reason === "string" ? choice.finish_reason : undefined });
      return { kind: "error" as const, response: jsonError("The analysis response was incomplete or unreadable. Shorten the resume or job description and try again.", 502) };
    }
    return {
      kind: "complete" as const,
      decoded,
      raw,
      finishReason: typeof choice?.finish_reason === "string" ? choice.finish_reason : undefined,
    };
  };

  try {
    const validated = await requestAnalysisWithSchemaRetry(messages, requestCompletion);
    if (validated.kind === "error") return validated.response;
    if (validated.kind === "invalid") {
      const schemaIssues = summarizeSchemaIssues(validated.issues);
      logAnalysisDiagnostic("provider_schema_invalid", { model, responseLength: validated.raw.length, finishReason: validated.finishReason, schemaIssues, recommendationUnexpectedKeys: summarizeUnexpectedRecommendationKeys(validated.decoded) });
      return jsonError("The analysis response did not contain a complete readable report. Shorten the resume or job description and try again.", 502);
    }

    const parsed = { data: validated.analysis };
    const raw = validated.raw;
    if (!jobDescription && (parsed.data.jobMatchScore !== null || parsed.data.missingSkills.length > 0)) {
      parsed.data.jobMatchScore = null;
      parsed.data.missingSkills = [];
    }
    const recommendationResult = analyzeAndRankRecommendations(parsed.data.recommendations, resumeText, jobDescription);
    parsed.data.recommendations = recommendationResult.recommendations;
    if (parsed.data.recommendations.length === 0) {
      const { diagnostics } = recommendationResult;
      logAnalysisDiagnostic("provider_ungrounded_recommendations", {
        model,
        responseLength: raw.length,
        groundingReason: diagnostics.rejectionReason ?? undefined,
        candidateCount: diagnostics.candidateCount,
        rejectedNoEvidence: diagnostics.rejectedNoEvidence,
        rejectedNoAnchor: diagnostics.rejectedNoAnchor,
        resumeQuoteMismatchCount: diagnostics.resumeQuoteMismatchCount,
        jobDescriptionQuoteMismatchCount: diagnostics.jobDescriptionQuoteMismatchCount,
        groundingCandidates: recommendationResult.candidateDiagnostics,
      });
      return jsonError("The analysis did not include recommendations tied to text in your resume or job description. Please try again with a text-based resume and a more specific job description.", 502);
    }

    return Response.json({
      analysis: parsed.data,
      filename: candidate.name.slice(0, 180),
      analyzedAt: new Date().toISOString(),
      truncated: false,
      mode: jobDescription ? "job-match" : "general-review",
    });
  } catch {
    logAnalysisDiagnostic("unexpected_error", { model });
    return jsonError("We could not reach Groq to complete the analysis. Please try again in a moment.", 502);
  }
}


